import { afterEach, expect, jest, test } from '@jest/globals'

// cspell:ignore héllo -- non-ASCII text fixture

const state: { bufferResult: Uint8Array | undefined; errorSize: number; resultType: number } = {
  bufferResult: new Uint8Array(4),
  errorSize: 0,
  resultType: 0,
}
const result = { value: 42 }
const parsedError = { message: 'remote error' }
const readJsonFromHandle = jest.fn((_handle: unknown, _size: number) => result as unknown)
const invoke = jest.fn(async (..._args: unknown[]) => undefined)
const waitForSyncRpcResult = jest.fn((_handle: unknown, _maxDelay: number, _buffer: Uint8Array | undefined) => state.resultType)

const supportsConcurrentFileHandles = jest.fn(async () => true)

jest.unstable_mockModule('../src/parts/SupportsConcurrentFileHandles/SupportsConcurrentFileHandles.ts', () => ({
  supportsConcurrentFileHandles,
}))

jest.unstable_mockModule('../src/parts/CreateBuffer/CreateBuffer.ts', () => ({
  createBuffer: jest.fn(() => state.bufferResult),
}))
jest.unstable_mockModule('../src/parts/ReadJsonFromHandle/ReadJsonFromHandle.ts', () => ({ readJsonFromHandle }))
jest.unstable_mockModule('../src/parts/Rpc/Rpc.ts', () => ({ invoke }))
jest.unstable_mockModule('../src/parts/WaitForSyncRpcResult/WaitForSyncRpcResult.ts', () => ({ waitForSyncRpcResult }))

const { createSyncRpcClient } = await import('../src/parts/CreateSyncRpcClient/CreateSyncRpcClient.ts')

const createHandle = (size = 0) => {
  let contents: Uint8Array<ArrayBufferLike> = new Uint8Array(size)
  const close = jest.fn()
  return {
    close,
    createSyncAccessHandle: jest.fn(async (_options: { mode: string }) => ({
      close,
      flush: jest.fn(),
      getSize: jest.fn(() => contents.length),
      read: jest.fn((target: Uint8Array, options: { at: number }) => {
        target.set(contents.subarray(options.at, options.at + target.length))
        return Math.min(target.length, contents.length - options.at)
      }),
      truncate: jest.fn((length: number) => {
        contents = contents.slice(0, length)
      }),
      write: jest.fn((source: Uint8Array, options: { at: number }) => {
        if (options.at + source.length > contents.length) {
          const expanded = new Uint8Array(options.at + source.length)
          expanded.set(contents)
          contents = expanded
        }
        contents.set(source, options.at)
        return source.length
      }),
    })),
    setContents: (value: Uint8Array) => {
      contents = value
    },
  }
}

const setupClient = async () => {
  const removeEntry = jest.fn(async (_name: string) => {})
  const draft = createHandle()
  const resultFile = createHandle(5)
  const errorFile = createHandle(state.errorSize)
  const textFile = createHandle()
  const handles: Record<string, ReturnType<typeof createHandle>> = {
    'draft.txt': draft,
    'error.txt': errorFile,
    'file-content-7.txt': textFile,
    'result.txt': resultFile,
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      storage: {
        getDirectory: async () => ({
          getFileHandle: async (name: string) => handles[name.endsWith('-text.txt') ? 'file-content-7.txt' : name.slice(name.lastIndexOf('-') + 1)],
          removeEntry,
        }),
      },
    },
  })
  const client = await createSyncRpcClient({ crossOriginIsolated: false, maxDelay: 20, syncId: 7 })
  return { client, draft, errorFile, removeEntry, resultFile, textFile }
}

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
afterEach(() => {
  if (originalNavigator) {
    Object.defineProperty(globalThis, 'navigator', originalNavigator)
  } else {
    delete (globalThis as { navigator?: unknown }).navigator
  }
  state.bufferResult = new Uint8Array(4)
  state.resultType = 0
  state.errorSize = 0
  jest.clearAllMocks()
})

test('sets up the shared handles and returns parsed synchronous results', async () => {
  const { client, draft } = await setupClient()

  expect(await client.invokeSync('SyncApi.exists', '/file.ts')).toStrictEqual(result)
  expect(invoke).toHaveBeenCalledWith(
    'SyncApi.setup',
    7,
    state.bufferResult,
    expect.stringMatching(/-draft\.txt$/),
    expect.stringMatching(/-result\.txt$/),
    expect.stringMatching(/-error\.txt$/),
    expect.any(Object),
    expect.any(Object),
    expect.any(Object),
    expect.any(Object),
  )
  expect(waitForSyncRpcResult).toHaveBeenCalledWith(expect.any(Object), 20, state.bufferResult)
  expect(draft.createSyncAccessHandle).toHaveBeenCalledWith({ mode: 'readwrite-unsafe' })
  expect(readJsonFromHandle).toHaveBeenCalledWith(expect.any(Object), 0)
})

test.each([
  [2, 'timeout of 20ms exceeded'],
  [1, 'Buffer did not change'],
  [3, 'Unexpected buffer error'],
])('throws a descriptive error when the synchronous result type is %s', async (nextType, message) => {
  state.resultType = nextType
  const { client } = await setupClient()

  expect(() => client.invokeSync('SyncApi.exists')).toThrow(`Rpc error: ${message}`)
})

test('throws the remote error message when the error file has content', async () => {
  state.errorSize = 4
  readJsonFromHandle.mockReturnValueOnce(parsedError)
  const { client, errorFile } = await setupClient()
  invoke.mockImplementationOnce(async () => {
    errorFile.setContents(new Uint8Array([1, 2, 3, 4]))
  })

  expect(() => client.invokeSync('SyncApi.readFileSync')).toThrow('remote error')
  expect(errorFile).toBeDefined()
  expect(readJsonFromHandle).toHaveBeenCalledWith(expect.any(Object), 4)
})

test('reads Unicode file text from OPFS when shared buffers are unavailable', async () => {
  const { client, textFile } = await setupClient()
  const text = 'const greeting = "héllo 😀"\n'.repeat(100)
  waitForSyncRpcResult.mockImplementationOnce(() => {
    textFile.setContents(new TextEncoder().encode(text))
    state.bufferResult![0] = 125
    return state.resultType
  })

  expect(client.invokeSync('SyncApi.readFileSync', '/large.ts')).toBe(text)
})

test('supports browsers where shared atomic buffers are unavailable', async () => {
  state.bufferResult = undefined
  const { client } = await setupClient()

  expect(await client.invokeSync('SyncApi.readDirSync')).toStrictEqual(result)
  expect(waitForSyncRpcResult).toHaveBeenCalledWith(expect.any(Object), 20, undefined)
})

test('uses asynchronous filesystem requests when concurrent OPFS handles are unavailable', async () => {
  supportsConcurrentFileHandles.mockResolvedValueOnce(false)
  const client = await createSyncRpcClient({ crossOriginIsolated: false, maxDelay: 20, syncId: 7 })
  expect(client.runRequest).toStrictEqual(expect.any(Function))
  await client.runRequest!(
    async () => client.invokeSync('SyncApi.readFileSync', '/file.ts'),
    () => {},
  )
  expect(invoke).toHaveBeenCalledWith('FileSystem.readFile', '/file.ts')
  expect(invoke).not.toHaveBeenCalledWith('SyncApi.setup', expect.anything())
})

test("disposal closes both endpoints, removes only this client's files, and is idempotent", async () => {
  const first = await setupClient()
  const firstNames = invoke.mock.calls[0].slice(3, 6) as string[]
  const second = await setupClient()
  const secondNames = invoke.mock.calls[1].slice(3, 6) as string[]
  expect(firstNames.every((name) => !secondNames.includes(name))).toBe(true)
  await first.client.dispose?.()
  expect(invoke).toHaveBeenCalledWith('SyncApi.dispose', 7)
  expect(first.removeEntry).toHaveBeenCalledTimes(4)
  expect(second.removeEntry).not.toHaveBeenCalled()
  for (const file of [first.draft, first.errorFile, first.resultFile, first.textFile]) {
    expect(file.close).toHaveBeenCalledTimes(1)
  }
  await first.client.dispose?.()
  expect(first.removeEntry).toHaveBeenCalledTimes(4)
  expect(() => first.client.invokeSync('SyncApi.exists')).toThrow('disposed')
})

test('local resources are closed even when remote disposal fails', async () => {
  const { client, draft, removeEntry } = await setupClient()
  invoke.mockRejectedValueOnce(new Error('worker disconnected'))
  await expect(client.dispose?.()).rejects.toThrow('worker disconnected')
  expect(draft.close).toHaveBeenCalledTimes(1)
  expect(removeEntry).toHaveBeenCalledTimes(4)
})
