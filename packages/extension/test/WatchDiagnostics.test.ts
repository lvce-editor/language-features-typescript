import { afterEach, expect, jest, test } from '@jest/globals'
import type { FileSystemWatchHandler } from '@lvce-editor/api'

const workspace = 'remote-ssh://simon@host/project'
const disposeWatcher = jest.fn(async () => {})
const createFileSystemWatcher = jest.fn(async (_options: unknown, _handle: FileSystemWatchHandler) => ({
  dispose: disposeWatcher,
}))
const executeCommand = jest.fn(async (_command: string) => {})

jest.unstable_mockModule('@lvce-editor/api', () => ({
  createFileSystemWatcher,
  executeCommand,
  getWorkspaceUri: async () => workspace,
}))

const WatchDiagnostics = await import('../src/parts/WatchDiagnostics/WatchDiagnostics.ts')

afterEach(async () => {
  await WatchDiagnostics.dispose()
  jest.clearAllMocks()
  jest.useRealTimers()
})

test('refreshes SSH diagnostics when imported source files appear', async () => {
  jest.useFakeTimers()
  const revision = WatchDiagnostics.getRevision()
  await WatchDiagnostics.ensure()

  expect(createFileSystemWatcher).toHaveBeenCalledWith(
    { exclude: ['.git', '.cache'], roots: [workspace] },
    expect.any(Function),
  )
  const [, handle] = createFileSystemWatcher.mock.calls[0]
  await handle({ eventName: 'create', uri: `${workspace}/packages/cli/notes.md` })
  await jest.runAllTimersAsync()
  expect(executeCommand).not.toHaveBeenCalled()

  await handle({ eventName: 'create', uri: `${workspace}/packages/cli/src/Cli.ts` })
  await handle({ eventName: 'create', uri: `${workspace}/packages/cli/src/StdoutWorker.ts` })
  await jest.runAllTimersAsync()
  expect(executeCommand).toHaveBeenCalledTimes(1)
  expect(executeCommand).toHaveBeenCalledWith('GetActiveEditor.updateAllDiagnostics')
  expect(WatchDiagnostics.getRevision()).toBe(revision + 1)
})
