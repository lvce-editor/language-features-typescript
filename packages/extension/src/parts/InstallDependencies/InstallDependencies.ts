import { getWorkspaceUri, runInTerminal, stat } from '@lvce-editor/api'

const exists = async (uri: string): Promise<boolean> => {
  try {
    await stat(uri)
    return true
  } catch {
    return false
  }
}

export const state = { exists, getWorkspaceUri, runInTerminal }

export const commandId = 'typescript.installDependencies'

// Cannot find module 'x' / Could not find a declaration file for module 'x'.
const missingModuleCodes = new Set([2307, 7016])
const moduleSpecifierRegex = /'([^']+)'/
const windowsPathRegex = /^[a-zA-Z]:\//
const maxDepth = 64

interface Diagnostic {
  readonly code?: unknown
  readonly message?: unknown
}

export interface InstallDependenciesAction {
  readonly args: readonly [string]
  readonly command: string
  readonly label: string
}

const isLocalUri = (uri: string): boolean => {
  return uri.startsWith('/') || uri.startsWith('file:///') || windowsPathRegex.test(uri)
}

const isPackageSpecifier = (specifier: string): boolean => {
  return !specifier.startsWith('.') && !specifier.startsWith('/') && !windowsPathRegex.test(specifier)
}

const isMissingPackageDiagnostic = (diagnostic: Diagnostic): boolean => {
  if (
    typeof diagnostic.code !== 'number' ||
    !missingModuleCodes.has(diagnostic.code) ||
    typeof diagnostic.message !== 'string'
  ) {
    return false
  }
  const match = moduleSpecifierRegex.exec(diagnostic.message)
  return Boolean(match && isPackageSpecifier(match[1]))
}

const getParentUri = (uri: string): string => {
  const slashIndex = uri.lastIndexOf('/')
  const parentUri = uri.slice(0, slashIndex)
  if (slashIndex <= 0 || parentUri.endsWith('/') || parentUri.endsWith(':')) {
    return ''
  }
  return parentUri
}

// npm ci needs a lockfile, so the nearest package-lock.json marks the project to install.
const getPackageRoot = async (uri: string): Promise<string> => {
  let dir = getParentUri(uri)
  for (let depth = 0; dir && depth < maxDepth; depth++) {
    if (await state.exists(`${dir}/package-lock.json`)) {
      return dir
    }
    dir = getParentUri(dir)
  }
  return ''
}

const getInstallDependenciesAction = async (uri: string): Promise<InstallDependenciesAction | undefined> => {
  if (!isLocalUri(uri)) {
    return undefined
  }
  const packageRoot = await getPackageRoot(uri)
  if (!packageRoot || (await state.exists(`${packageRoot}/node_modules`))) {
    return undefined
  }
  return {
    args: [packageRoot],
    command: commandId,
    label: 'Install Dependencies',
  }
}

export const addInstallDependenciesActions = async <T extends Diagnostic>(
  uri: string,
  diagnostics: readonly T[],
): Promise<readonly T[]> => {
  if (!Array.isArray(diagnostics) || !diagnostics.some(isMissingPackageDiagnostic)) {
    return diagnostics
  }
  const action = await getInstallDependenciesAction(uri)
  if (!action) {
    return diagnostics
  }
  return diagnostics.map((diagnostic) =>
    isMissingPackageDiagnostic(diagnostic) ? { ...diagnostic, actions: [action] } : diagnostic,
  )
}

const toPath = (uri: string): string => {
  if (!uri.startsWith('file://')) {
    return uri
  }
  const path = decodeURIComponent(uri.slice('file://'.length))
  // file:///C:/project -> C:/project
  return windowsPathRegex.test(path.slice(1)) ? path.slice(1) : path
}

// Problem actions pass the package directory; the command palette runs it for the workspace.
export const installDependencies = async (packageRoot?: unknown): Promise<void> => {
  const cwd = packageRoot === undefined ? await state.getWorkspaceUri() : packageRoot
  if (typeof cwd !== 'string' || !isLocalUri(cwd)) {
    throw new TypeError('Install Dependencies requires a local package directory')
  }
  const path = toPath(cwd)
  // The terminal spawns the command without a shell; Windows resolves npm through npm.cmd.
  const execution = windowsPathRegex.test(path)
    ? { args: ['/d', '/c', 'npm', 'ci'], command: 'cmd.exe', cwd: path }
    : { args: ['ci'], command: 'npm', cwd: path }
  await state.runInTerminal(execution)
}
