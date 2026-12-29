import {
  activate as activateExtensionApi,
  getPreference,
  getWorkspaceUri,
  registerCommand,
  registerFileChangeHandler,
  registerFileReferenceProvider,
  registerFileRenameProvider,
  registerLanguageServer,
} from '@lvce-editor/api'
import * as DiskWatch from '../DiskWatch/DiskWatch.ts'
import * as FileChanges from '../FileChanges/FileChanges.ts'
import * as FileRename from '../FileRename/FileRename.ts'
import * as InstallDependencies from '../InstallDependencies/InstallDependencies.ts'
import * as Providers from '../Providers/Providers.ts'
import * as RegisterProviders from '../RegisterProviders/RegisterProviders.ts'
import * as Rpc from '../Rpc/Rpc.ts'
import * as ShowPerformanceTrace from '../ShowPerformanceTrace/ShowPerformanceTrace.ts'
import * as TypeScriptWorker from '../TypeScriptWorker/TypeScriptWorker.ts'
import * as WatchDiagnostics from '../WatchDiagnostics/WatchDiagnostics.ts'

const state = {
  isActivated: false,
  native: false,
}
const activation = Promise.withResolvers<void>()

const requireWorkerBackend = async (): Promise<void> => {
  await activation.promise
  if (state.native) {
    throw new Error('This command requires the TypeScript web-worker backend')
  }
}

export const activate = async (): Promise<void> => {
  if (state.isActivated) {
    return activation.promise
  }
  state.isActivated = true
  // Observe rejection even when no host request is awaiting readiness yet.
  void activation.promise.catch(() => {})
  // Install dispatch before the API creates its initial RPC command map. The
  // preference round trip must not expose a partially registered extension.
  registerCommand({ execute: () => activation.promise, id: 'typescript.awaitActivation' })
  const workerCommands = [
    registerCommand({
      execute: async (...args: Parameters<typeof ShowPerformanceTrace.showPerformanceTrace>) => {
        await requireWorkerBackend()
        return ShowPerformanceTrace.showPerformanceTrace(...args)
      },
      id: 'typescript.showPerformanceTrace',
    }),
    registerCommand({
      execute: async (options?: { readonly waitForIdle?: boolean }) => {
        await requireWorkerBackend()
        return Rpc.invoke(options?.waitForIdle ? 'ProjectLifecycle.waitForIdle' : 'ProjectLifecycle.getStatistics')
      },
      id: 'typescript.getProjectCacheStatistics',
    }),
    // Offered by worker diagnostics for missing packages.
    registerCommand({ execute: InstallDependencies.installDependencies, id: InstallDependencies.commandId }),
  ]
  const workerProviders = RegisterProviders.registerProviders(Object.values(Providers), requireWorkerBackend)
  const languageIds = ['javascript', 'javascriptreact', 'typescript', 'typescriptreact']
  for (const languageId of languageIds) {
    registerFileReferenceProvider({
      id: `typescript.provideFileReferences.${languageId}`,
      languageId,
      async provideFileReferences(textDocument: { readonly uri: string; readonly text: string; readonly languageId: string }) {
        await activation.promise
        const worker = await TypeScriptWorker.getInstance()
        return worker.invoke('References.provideFileReferences', textDocument)
      },
    })
  }
  // The native language server has no file rename support, so both backends use the worker.
  registerFileRenameProvider({
    id: FileRename.id,
    async provideFileRenameEdits(files, textDocuments) {
      await activation.promise
      return FileRename.provideFileRenameEdits(files, textDocuments)
    },
  })
  const nativeServers = languageIds.map((languageId) =>
    registerLanguageServer({
      argv: ['--lsp', '--stdio'],
      id: `typescript.ts7.${languageId}`,
      languageId,
      uri: 'lvce-language-server:typescript',
    }),
  )
  try {
    await activateExtensionApi()
    if ((await getPreference('typescript.useTs7')) === true) {
      // The local native server cannot resolve imports from a remote filesystem.
      const workspace = await getWorkspaceUri()
      state.native = !workspace.startsWith('remote-ssh://') && !workspace.startsWith('remote-server://')
    }
    if (state.native) {
      for (const registration of [...workerCommands, ...workerProviders]) registration.dispose()
    } else {
      for (const server of nativeServers) server.dispose()
    }
    registerFileChangeHandler(FileChanges.handleFileChanges)
    activation.resolve()
  } catch (error) {
    activation.reject(error)
    throw error
  }
}

export const deactivate = async (): Promise<void> => {
  try {
    await WatchDiagnostics.dispose()
  } finally {
    await Promise.all([TypeScriptWorker.dispose(), DiskWatch.stopAll()])
  }
}
