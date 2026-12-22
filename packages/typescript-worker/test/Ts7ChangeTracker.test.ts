import { expect, jest, test } from '@jest/globals'
import { createChangeTracker } from '../src/parts/Ts7ChangeTracker/Ts7ChangeTracker.ts'

const descriptor = (id: number) => ({
  active: true,
  files: ['file:///C:/tsconfig.json'],
  id,
  revision: 2,
  roots: ['file:///C:/project/', 'file:///C:/node_modules/'],
})

test('tracked changes reset once, then report URIs from the watch journal', async () => {
  const invokeSync = jest.fn((_method: string, ..._params: readonly unknown[]): unknown => ({
    active: true,
    revision: 4,
    uris: ['file:///C:/project/a.ts'],
  }))
  const stop = jest.fn(async (_id: number) => {})
  const tracker = createChangeTracker(invokeSync, async () => descriptor(7), stop)
  expect(tracker.readChanges()).toBeUndefined()
  await tracker.start()
  expect(tracker.isTracked('file:///c%3A/project/src/main.ts')).toBe(true)
  expect(tracker.isTracked('file:///c:/tsconfig.json')).toBe(true)
  expect(tracker.isTracked('file:///C:/projects/main.ts')).toBe(false)
  expect(tracker.isTracked('file:///C:/package.json')).toBe(false)
  expect(tracker.readChanges()).toStrictEqual({})
  expect(invokeSync).toHaveBeenLastCalledWith('FileCache.getChanges', 7, 2)
  expect(tracker.readChanges()).toStrictEqual({ uris: ['file:///C:/project/a.ts'] })
  expect(invokeSync).toHaveBeenLastCalledWith('FileCache.getChanges', 7, 4)
  invokeSync.mockReturnValueOnce({ active: true, revision: 9 })
  expect(tracker.readChanges()).toStrictEqual({})
  await tracker.dispose()
  expect(stop).toHaveBeenCalledWith(7)
  expect(tracker.readChanges()).toBeUndefined()
})

test('inactive watches stop tracking and restart after a delay', async () => {
  let time = 0
  let id = 1
  const start = jest.fn(async () => descriptor(id++))
  const stop = jest.fn(async (_id: number) => {})
  const invokeSync = jest.fn((_method: string, ..._params: readonly unknown[]): unknown => ({
    active: false,
    revision: 2,
  }))
  const tracker = createChangeTracker(invokeSync, start, stop, () => time)
  await tracker.start()
  expect(tracker.readChanges()).toBeUndefined()
  expect(stop).toHaveBeenCalledWith(1)
  expect(tracker.isTracked('file:///C:/project/a.ts')).toBe(false)
  expect(start).toHaveBeenCalledTimes(1)
  time = 30_000
  expect(tracker.readChanges()).toBeUndefined()
  await Promise.resolve()
  await Promise.resolve()
  expect(start).toHaveBeenCalledTimes(2)
  invokeSync.mockImplementation(() => {
    throw new Error('timeout')
  })
  expect(tracker.readChanges()).toBeUndefined()
  expect(stop).toHaveBeenCalledWith(2)
})

test('unavailable watches leave changes untracked', async () => {
  const tracker = createChangeTracker(
    jest.fn(),
    async () => null,
    jest.fn(async (_id: number) => {}),
  )
  await tracker.start()
  expect(tracker.readChanges()).toBeUndefined()
  expect(tracker.isTracked('file:///project/a.ts')).toBe(false)
})

test('dependency folders are tracked by package manager state from their outermost root', async () => {
  const lock = { hash: 'a'.repeat(64) as string | null, nestedExists: false }
  const calls: string[] = []
  const invokeSync = jest.fn((method: string, ...params: readonly any[]): unknown => {
    calls.push(method)
    if (method === 'FileCache.getChanges') return { active: true, revision: 2, uris: [] }
    if (method === 'FileCache.getHashes') {
      return params[0].map((uri: string) => (uri === 'file:///C:/project/node_modules/.package-lock.json' ? lock.hash : null))
    }
    if (method === 'FileCache.getValidation') {
      return {
        available: params[1].map(
          (uri: string) => uri === 'file:///C:/project/node_modules' || (uri === 'file:///C:/plain/node_modules' && lock.nestedExists),
        ),
        entries: [],
      }
    }
    throw new Error(`unexpected ${method}`)
  })
  const tracker = createChangeTracker(
    invokeSync,
    async () => descriptor(1),
    jest.fn(async (_id: number) => {}),
  )
  await tracker.start()
  expect(tracker.readChanges()).toStrictEqual({})
  expect(tracker.isTracked('file:///C:/project/node_modules/a/node_modules/b/index.d.ts')).toBe(true)
  expect(tracker.isTracked('file:///C:/project/node_modules/@types')).toBe(true)
  expect(tracker.isTracked('file:///C:/project/node_modules')).toBe(true)
  // A missing dependency folder stays tracked until it appears.
  expect(tracker.isTracked('file:///C:/plain/node_modules/x/package.json')).toBe(true)
  expect(calls.filter((method) => method === 'FileCache.getHashes')).toHaveLength(2)
  expect(tracker.readChanges()).toStrictEqual({ uris: [] })
  lock.nestedExists = true
  expect(tracker.readChanges()).toStrictEqual({})
  // Existing dependency folders without package manager state are untracked.
  expect(tracker.isTracked('file:///C:/plain/node_modules/x/package.json')).toBe(false)
  expect(tracker.isTracked('file:///C:/project/node_modules/a/index.d.ts')).toBe(true)
  expect(tracker.readChanges()).toStrictEqual({ uris: [] })
  lock.hash = 'b'.repeat(64)
  expect(tracker.readChanges()).toStrictEqual({})
  expect(tracker.isTracked('file:///C:/project/node_modules/a/index.d.ts')).toBe(true)
  invokeSync.mockImplementation((method: string): unknown => {
    if (method === 'FileCache.getChanges') return { active: true, revision: 2, uris: [] }
    throw new Error('unavailable')
  })
  expect(tracker.readChanges()).toStrictEqual({})
  expect(tracker.isTracked('file:///C:/project/node_modules/a/index.d.ts')).toBe(false)
})

test('dependency files are compared with the disk by content hash', async () => {
  const hash = async (content: string) => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  }
  const file = 'file:///C:/project/node_modules/pkg/index.d.ts'
  const disk = new Map<string, string | null>([[file, await hash('export declare const a: 1')]])
  const invokeSync = jest.fn((method: string, ...params: readonly any[]): unknown => {
    if (method === 'FileCache.getChanges') return { active: true, revision: 2, uris: [] }
    if (method === 'FileCache.getHashes') return params[0].map((uri: string) => disk.get(uri) ?? null)
    if (method === 'FileCache.getValidation') return { available: params[1].map(() => false), entries: [] }
    throw new Error(`unexpected ${method}`)
  })
  const tracker = createChangeTracker(
    invokeSync,
    async () => descriptor(1),
    jest.fn(async (_id: number) => {}),
  )
  await tracker.start()
  expect(tracker.readChanges()).toStrictEqual({})
  expect(tracker.isTracked(file)).toBe(true)
  tracker.recordFile(file, 'export declare const a: 1')
  tracker.recordFile('file:///C:/project/src/main.ts', 'ignored')
  // Contents that are not hashed yet cannot be compared.
  expect(tracker.readChanges()).toStrictEqual({})
  tracker.recordFile(file, 'export declare const a: 1')
  await tracker.flush()
  expect(tracker.readChanges()).toStrictEqual({ uris: [] })
  expect(invokeSync).toHaveBeenCalledWith('FileCache.getHashes', [file])
  disk.set(file, await hash('export declare const a: 2'))
  expect(tracker.readChanges()).toStrictEqual({ uris: [file] })
  expect(tracker.readChanges()).toStrictEqual({ uris: [] })
  disk.set(file, null)
  expect(tracker.readChanges()).toStrictEqual({ uris: [file] })
  expect(tracker.readChanges()).toStrictEqual({ uris: [] })
})
