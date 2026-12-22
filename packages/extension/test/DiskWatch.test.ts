import type { FileSystemWatchEvent } from '@lvce-editor/api'
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals'

const state = { result: undefined as any, workspaceUri: 'file:///project/workspace' }
const handlers: ((event: FileSystemWatchEvent) => void)[] = []
const dispose = jest.fn(async () => {})
const create = jest.fn(async (_options: unknown, handler: (event: FileSystemWatchEvent) => void) => {
  handlers.push(handler)
  return { dispose }
})
jest.unstable_mockModule('@lvce-editor/api', () => ({
  createFileSystemWatcher: create,
  getWorkspaceUri: async () => state.workspaceUri,
}))
jest.unstable_mockModule('../src/parts/WriteResult/WriteResult.ts', () => ({
  writeResult: async (_id: number, generate: () => unknown) => {
    state.result = await generate()
  },
}))
const Watch = await import('../src/parts/DiskWatch/DiskWatch.ts')
const { getDiskWatchRoots } = await import('../src/parts/GetDiskWatchRoots/GetDiskWatchRoots.ts')

beforeEach(() => {
  state.workspaceUri = 'file:///project/workspace'
  handlers.length = 0
  create.mockClear()
  dispose.mockClear()
})
afterEach(async () => {
  await Watch.stopAll()
})

test('root planning uses recursive dependencies and shallow config parents on Unix and Windows', () => {
  const unix = getDiskWatchRoots('file:///project/workspace')
  expect(unix.roots).toStrictEqual(['file:///project/workspace/', 'file:///project/node_modules/', 'file:///node_modules/'])
  expect(unix.parents).toStrictEqual(['file:///project/', 'file:///'])
  expect(unix.files).toContain('file:///tsconfig.json')
  const windows = getDiskWatchRoots('file:///C:/project/workspace')
  expect(windows.parents).toStrictEqual(['file:///C:/project/', 'file:///C:/'])
  expect(windows.files).toContain('file:///C:/tsconfig.json')
  const unc = getDiskWatchRoots('file://server/share/project')
  expect(unc.roots).toStrictEqual(['file://server/share/project/', 'file://server/share/node_modules/'])
  expect(unc.parents).toStrictEqual(['file://server/share/'])
  expect(unc.files).toContain('file://server/share/tsconfig.json')
})

test('disk watches include dependencies and filter unrelated shallow-parent events', async () => {
  const descriptor = await Watch.startWatching()
  expect(descriptor?.active).toBe(true)
  expect(create.mock.calls[1][0]).toMatchObject({
    childNames: ['tsconfig.json', 'jsconfig.json', 'package.json'],
    recursive: false,
  })
  handlers[1]({ eventName: 'add', uri: 'file:///project/unrelated.txt' })
  await Watch.getWatchState(1, descriptor.id)
  expect(state.result).toStrictEqual({
    active: true,
    eventCount: 1,
    lastEvent: { eventName: 'add', uri: 'file:///project/unrelated.txt' },
    revision: 0,
  })
  handlers[1]({ eventName: 'add', uri: 'file:///project/tsconfig.json' })
  handlers[0]({ eventName: 'change', uri: 'file:///project/node_modules/example/index.d.ts' })
  await Watch.getWatchState(1, descriptor.id)
  expect(state.result).toStrictEqual({
    active: true,
    eventCount: 3,
    lastEvent: { eventName: 'change', uri: 'file:///project/node_modules/example/index.d.ts' },
    revision: 2,
  })
  await Watch.stopWatching(descriptor.id)
  expect(dispose).toHaveBeenCalledTimes(2)
})

test('runtime watcher failures invalidate trust and workspace switches close watches', async () => {
  const descriptor = await Watch.startWatching()
  handlers[0]({ error: { message: 'ENOSPC', name: 'Error' }, eventName: 'error', uri: '' })
  await Watch.getWatchState(1, descriptor.id)
  expect(state.result.active).toBe(false)
  state.workspaceUri = 'file:///different'
  await Watch.getWatchState(1, descriptor.id)
  expect(state.result.active).toBe(false)
  expect(dispose).toHaveBeenCalledTimes(2)
})

test('registration failure closes earlier watches and leaves validation enabled', async () => {
  create.mockRejectedValueOnce(new Error('unavailable'))
  const descriptor = await Watch.startWatching()
  expect(descriptor?.active).toBe(false)
  await Watch.stopAll()
  state.workspaceUri = 'memfs:///project'
  expect(await Watch.startWatching()).toBeNull()
})

test('stopping during pending setup closes registrations acquired afterward', async () => {
  const { promise, resolve } = Promise.withResolvers<{ dispose: typeof dispose }>()
  create.mockImplementationOnce(async (_options, handler) => {
    handlers.push(handler)
    return promise
  })
  const starting = Watch.startWatching()
  // Drain only the getWorkspaceUri microtask to expose the pending registration.
  await Promise.resolve()
  await Watch.stopAll()
  resolve({ dispose })
  const descriptor = await starting
  expect(descriptor?.active).toBe(false)
  expect(dispose).toHaveBeenCalled()
})

test('failed watcher trust is reported without waiting for disconnected-backend cleanup', async () => {
  const descriptor = await Watch.startWatching()
  const { promise, resolve } = Promise.withResolvers<void>()
  dispose.mockImplementationOnce(async () => promise)
  handlers[0]({ eventName: 'error', uri: '' })
  try {
    const result = await Promise.race([
      (async () => {
        await Watch.getWatchState(1, descriptor.id)
        return 'reported'
      })(),
      // eslint-disable-next-line unit-test/no-real-timers -- a zero-delay timer marks the next task: the state must be reported before it runs
      new Promise<string>((complete) => setTimeout(complete, 0, 'waiting for disposal')),
    ])
    expect(result).toBe('reported')
    expect(state.result.active).toBe(false)
  } finally {
    resolve()
    await Watch.stopAll()
  }
})

test('Windows and UNC metadata events use filesystem casing semantics', async () => {
  state.workspaceUri = 'file:///C:/Project/Workspace'
  const descriptor = await Watch.startWatching()
  handlers[1]({ eventName: 'change', uri: 'file:///c:/PROJECT/TSCONFIG.JSON' })
  handlers[0]({ eventName: 'change', uri: 'file:///c:/PROJECT/WORKSPACE/main.ts' })
  await Watch.getWatchState(1, descriptor.id)
  expect(state.result).toStrictEqual({
    active: true,
    eventCount: 2,
    lastEvent: { eventName: 'change', uri: 'file:///c:/PROJECT/WORKSPACE/main.ts' },
    revision: 2,
  })
})

test('escaped unreserved event paths match Windows short-name roots and parent metadata', async () => {
  state.workspaceUri = 'file:///C:/Users/RUNNER~1/project'
  const descriptor = await Watch.startWatching()
  handlers[0]({ eventName: 'add', uri: 'file:///C:/Users/RUNNER%7E1/project/value.ts' })
  handlers[1]({ eventName: 'add', uri: 'file:///C:/Users/RUNNER%7E1/tsconfig.json' })
  await Watch.getWatchState(1, descriptor.id)
  expect(state.result).toStrictEqual({
    active: true,
    eventCount: 2,
    lastEvent: { eventName: 'add', uri: 'file:///C:/Users/RUNNER%7E1/tsconfig.json' },
    revision: 2,
  })
  // A literal percent-escape in a filename is a distinct directory.
  handlers[0]({ eventName: 'add', uri: 'file:///C:/Users/RUNNER%257E1/project/value.ts' })
  await Watch.getWatchState(1, descriptor.id)
  expect(state.result.revision).toBe(2)
})

test('disk watches report changed URIs once and mark overflowed journals as unknown', async () => {
  const descriptor = await Watch.startWatching()
  handlers[0]({ eventName: 'change', uri: 'file:///project/workspace/a.ts' })
  handlers[0]({ eventName: 'change', uri: 'file:///project/workspace/a.ts' })
  handlers[1]({ eventName: 'add', uri: 'file:///project/tsconfig.json' })
  handlers[1]({ eventName: 'add', uri: 'file:///project/unrelated.txt' })
  await Watch.getChanges(1, descriptor.id, descriptor.revision)
  expect(state.result).toStrictEqual({
    active: true,
    revision: 3,
    uris: ['file:///project/workspace/a.ts', 'file:///project/tsconfig.json'],
  })
  await Watch.getChanges(1, descriptor.id, 3)
  expect(state.result).toStrictEqual({ active: true, revision: 3, uris: [] })
  // A revision before the acknowledged journal cannot be answered precisely.
  await Watch.getChanges(1, descriptor.id, 1)
  expect(state.result).toStrictEqual({ active: true, revision: 3 })
  for (let index = 0; index < 10_001; index++) {
    handlers[0]({ eventName: 'change', uri: `file:///project/workspace/${index}.ts` })
  }
  await Watch.getChanges(1, descriptor.id, 3)
  expect(state.result).toStrictEqual({ active: true, revision: 10_004 })
  await Watch.getChanges(1, descriptor.id, 10_004)
  expect(state.result).toStrictEqual({ active: true, revision: 10_004, uris: [] })
  state.workspaceUri = 'file:///other'
  await Watch.getChanges(1, descriptor.id, 10_004)
  expect(state.result).toStrictEqual({ active: false, revision: 10_004 })
  await Watch.getChanges(1, 12_345, 0)
  expect(state.result).toStrictEqual({ active: false, revision: 0 })
})

test('disk watches can leave dependency folders to package manager state', async () => {
  const descriptor = await Watch.startWatching({ dependencies: false })
  expect(descriptor).toMatchObject({ active: true, roots: ['file:///project/workspace/'] })
  expect(create.mock.calls[0][0]).toStrictEqual({ exclude: ['.git', 'node_modules'], roots: ['file:///project/workspace/'] })
  expect(create.mock.calls[1][0]).toMatchObject({ recursive: false, roots: ['file:///project/', 'file:///'] })
  handlers[0]({ eventName: 'change', uri: 'file:///project/workspace/src/a.ts' })
  handlers[1]({ eventName: 'change', uri: 'file:///project/package.json' })
  await Watch.getChanges(1, descriptor.id, 0)
  expect(state.result).toStrictEqual({
    active: true,
    revision: 2,
    uris: ['file:///project/workspace/src/a.ts', 'file:///project/package.json'],
  })
})
