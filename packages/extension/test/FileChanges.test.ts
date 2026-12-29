import { beforeEach, expect, jest, test } from '@jest/globals'

const invoke = jest.fn<(method: string, ...args: readonly unknown[]) => Promise<unknown>>()
const getRunningInstance = jest.fn<() => Promise<{ readonly invoke: typeof invoke } | undefined>>()
const scheduleRefresh = jest.fn()
const includesEditedFile = jest.fn<(uris: readonly string[]) => boolean>()

jest.unstable_mockModule('../src/parts/FileRename/FileRename.ts', () => ({ includesEditedFile }))
jest.unstable_mockModule('../src/parts/TypeScriptWorker/TypeScriptWorker.ts', () => ({ getRunningInstance }))
jest.unstable_mockModule('../src/parts/WatchDiagnostics/WatchDiagnostics.ts', () => ({ scheduleRefresh }))

const { handleFileChanges } = await import('../src/parts/FileChanges/FileChanges.ts')

beforeEach(() => {
  jest.resetAllMocks()
  getRunningInstance.mockResolvedValue({ invoke })
  invoke.mockResolvedValue(true)
})

test('reports moved files to the worker before refreshing diagnostics', async () => {
  invoke.mockImplementation(async () => {
    expect(scheduleRefresh).not.toHaveBeenCalled()
    return true
  })
  const renamed = [['file:///a.ts', 'file:///lib/a.ts']] as const
  await handleFileChanges({ renamed })
  expect(invoke).toHaveBeenCalledWith('FileRename.handleFileChanges', { changed: [], deleted: [], renamed })
  expect(scheduleRefresh).toHaveBeenCalledTimes(1)
})

test('refreshes diagnostics for deleted folders and created sources', async () => {
  await handleFileChanges({ deleted: ['file:///lib'] })
  await handleFileChanges({ changed: ['file:///created.ts'] })
  expect(scheduleRefresh).toHaveBeenCalledTimes(2)
})

test('does not refresh diagnostics when an open document is saved', async () => {
  invoke.mockResolvedValue(false)
  await handleFileChanges({ changed: ['file:///open.ts', 'file:///readme.md'] })
  expect(invoke).toHaveBeenCalledWith('FileRename.handleFileChanges', { changed: ['file:///open.ts'], deleted: [], renamed: [] })
  expect(scheduleRefresh).not.toHaveBeenCalled()
})

test('refreshes diagnostics after the imports of a file were updated by a rename', async () => {
  invoke.mockResolvedValue(false)
  includesEditedFile.mockReturnValue(true)
  await handleFileChanges({ changed: ['file:///main.ts'] })
  expect(includesEditedFile).toHaveBeenCalledWith(['file:///main.ts'])
  expect(scheduleRefresh).toHaveBeenCalledTimes(1)
})

test('ignores files that are not sources', async () => {
  await handleFileChanges({ changed: ['file:///readme.md'] })
  await handleFileChanges({})
  expect(invoke).not.toHaveBeenCalled()
  expect(scheduleRefresh).not.toHaveBeenCalled()
})

test('does nothing before the worker was launched', async () => {
  getRunningInstance.mockResolvedValue(undefined)
  await handleFileChanges({ deleted: ['file:///a.ts'] })
  expect(scheduleRefresh).not.toHaveBeenCalled()
})
