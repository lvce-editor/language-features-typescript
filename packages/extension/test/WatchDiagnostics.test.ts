import type { FileSystemWatchHandler } from '@lvce-editor/api'
import { afterEach, expect, jest, test } from '@jest/globals'

const workspace = 'remote-ssh://simon@host/project'
const getWorkspaceUri = jest.fn(async () => workspace)
const disposeWatcher = jest.fn(async () => {})
const createFileSystemWatcher = jest.fn(async (_options: unknown, _handle: FileSystemWatchHandler) => ({
  dispose: disposeWatcher,
}))
const executeCommand = jest.fn(async (_command: string) => {})

jest.unstable_mockModule('@lvce-editor/api', () => ({
  createFileSystemWatcher,
  executeCommand,
  getWorkspaceUri,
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

  expect(createFileSystemWatcher).toHaveBeenCalledWith({ exclude: ['.git', '.cache'], roots: [workspace] }, expect.any(Function))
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

test('refreshes local diagnostics when sources or folders are moved, but not when they are edited', async () => {
  jest.useFakeTimers()
  getWorkspaceUri.mockResolvedValueOnce('file:///project')
  await WatchDiagnostics.ensure()
  const [, handle] = createFileSystemWatcher.mock.calls[0]
  const isRefreshed = async (eventName: string, path: string): Promise<boolean> => {
    executeCommand.mockClear()
    await handle({ eventName, uri: `file:///project/${path}` })
    await jest.runAllTimersAsync()
    return executeCommand.mock.calls.length > 0
  }

  expect(await isRefreshed('change', 'src/main.ts')).toBe(false)
  expect(await isRefreshed('add', 'notes.md')).toBe(false)
  expect(await isRefreshed('add', 'src/main.ts')).toBe(true)
  expect(await isRefreshed('unlink', 'src/main.ts')).toBe(true)
  expect(await isRefreshed('addDir', 'src/parts')).toBe(true)
  expect(await isRefreshed('unlinkDir', 'src/parts')).toBe(true)
  expect(await isRefreshed('change', 'node_modules/a/index.d.ts')).toBe(true)
})

test('scheduled refreshes are combined and need a watched workspace', async () => {
  jest.useFakeTimers()
  WatchDiagnostics.scheduleRefresh()
  await jest.runAllTimersAsync()
  expect(executeCommand).not.toHaveBeenCalled()

  await WatchDiagnostics.ensure()
  WatchDiagnostics.scheduleRefresh()
  WatchDiagnostics.scheduleRefresh()
  await jest.runAllTimersAsync()
  expect(executeCommand).toHaveBeenCalledTimes(1)
})
