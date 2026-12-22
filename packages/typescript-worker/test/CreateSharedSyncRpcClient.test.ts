import { afterEach, beforeEach, expect, jest, test } from '@jest/globals'
import { createSharedSyncRpcClient } from '../src/parts/CreateSharedSyncRpcClient/CreateSharedSyncRpcClient.ts'

// cspell:ignore héllo -- non-ASCII text fixture

const state: { shared: SharedArrayBuffer } = { shared: new SharedArrayBuffer(8) }
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
const defaultTextAccessHandle = {
  flush: jest.fn(),
  getSize: () => 0,
  read: jest.fn(),
  truncate: jest.fn(),
  write: jest.fn(),
}
const defaultTextHandle = { createSyncAccessHandle: async () => defaultTextAccessHandle }
beforeEach(() => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { getDirectory: async () => ({ getFileHandle: async () => defaultTextHandle }) } },
  })
})
const configure = (respond: () => void) => {
  globalThis.rpc = {
    invoke: jest.fn(async (method: string, _id: number, buffer: SharedArrayBuffer) => {
      if (method === 'SyncApi.setupShared') {
        state.shared = buffer
      } else {
        respond()
      }
    }),
  }
}
const respond = (content: string, status = 2) => {
  const bytes = new TextEncoder().encode(content)
  new Uint8Array(state.shared, 8).set(bytes)
  const header = new Int32Array(state.shared, 0, 2)
  Atomics.store(header, 1, bytes.length)
  Atomics.store(header, 0, status)
}

afterEach(() => {
  jest.restoreAllMocks()
  if (originalNavigator) {
    Object.defineProperty(globalThis, 'navigator', originalNavigator)
  } else {
    delete (globalThis as { navigator?: unknown }).navigator
  }
})

test('reads large Unicode file text from OPFS without putting it in the shared response', async () => {
  let fileBytes = new Uint8Array()
  const textAccessHandle = {
    flush: jest.fn(),
    getSize: () => fileBytes.length,
    read: jest.fn((target: Uint8Array) => {
      target.set(fileBytes)
      return fileBytes.length
    }),
    truncate: (size: number) => {
      fileBytes = fileBytes.slice(0, size)
    },
    write: (source: Uint8Array) => {
      fileBytes = source.slice()
      return source.length
    },
  }
  const textHandle = { createSyncAccessHandle: async () => textAccessHandle }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { getDirectory: async () => ({ getFileHandle: async () => textHandle }) } },
  })
  globalThis.rpc = {
    invoke: jest.fn(async (method: string, _id: number, shared: SharedArrayBuffer) => {
      if (method === 'SyncApi.setupShared') {
        state.shared = shared
        return
      }
      fileBytes = new TextEncoder().encode(text)
      respond(JSON.stringify({ __textTransfer: 'opfs' }))
    }),
  }
  const text = 'const greeting = "héllo 😀"\n'.repeat(10_000)
  try {
    const client = await createSharedSyncRpcClient(7, 100)
    expect(client.invokeSync('SyncApi.readFileSync', '/large.ts')).toBe(text)
    expect(textAccessHandle.read).toHaveBeenCalled()
  } finally {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { storage: { getDirectory: async () => ({ getFileHandle: async () => defaultTextHandle }) } },
    })
  }
})

test('streams raw Unicode text through shared memory if synchronous OPFS access is unavailable', async () => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { getDirectory: async () => ({ getFileHandle: async () => ({}) }) } },
  })
  const text = 'const greeting = "héllo 😀"\n'.repeat(10_000)
  const encoded = new TextEncoder().encode(text)
  let offset = 0
  globalThis.rpc = {
    invoke: jest.fn(async (method: string, _id: number, shared: SharedArrayBuffer) => {
      if (method === 'SyncApi.setupShared') {
        state.shared = shared
        return
      }
      respond(JSON.stringify({ __textTransfer: 'shared' }), 1)
    }),
  }
  const { wait } = Atomics
  jest.spyOn(Atomics, 'wait').mockImplementation((array, index, value, timeout) => {
    if (Atomics.load(array, index) === value) {
      const bytes = new Uint8Array(state.shared, 8)
      const chunk = encoded.subarray(offset, offset + bytes.length)
      bytes.set(chunk)
      offset += chunk.length
      Atomics.store(new Int32Array(state.shared, 0, 2), 1, chunk.length)
      Atomics.store(new Int32Array(state.shared, 0, 2), 0, offset === encoded.length ? 2 : 1)
    }
    return wait(array, index, value, timeout)
  })

  const client = await createSharedSyncRpcClient(9, 100)
  expect(client.invokeSync('SyncApi.readFileSync', '/large.ts')).toBe(text)
})

test('returns a response published before the synchronous wait begins', async () => {
  configure(() => respond(JSON.stringify({ result: ['file.ts'] })))
  const client = await createSharedSyncRpcClient(7, 100)
  expect(client.invokeSync('SyncApi.readDirSync', '/workspace')).toStrictEqual(['file.ts'])
})

test('decodes successive response chunks', async () => {
  configure(() => respond('{"result":', 1))
  const client = await createSharedSyncRpcClient(7, 100)
  const { wait } = Atomics
  let calls = 0
  jest.spyOn(Atomics, 'wait').mockImplementation((...args) => {
    if (calls++ === 1) {
      respond('42}')
    }
    return wait(...args)
  })
  expect(client.invokeSync('SyncApi.readFileSync')).toBe(42)
})

test('propagates a remote failure and permits the next request', async () => {
  configure(() => respond(JSON.stringify({ error: { message: 'file missing' } })))
  const client = await createSharedSyncRpcClient(7, 100)
  expect(() => client.invokeSync('SyncApi.readFileSync')).toThrow('file missing')
  expect(() => client.invokeSync('SyncApi.readFileSync')).toThrow('file missing')
})

test.each([0, 5])('cancels timed out requests with a %sms deadline', async (maxDelay) => {
  configure(() => {})
  const client = await createSharedSyncRpcClient(7, maxDelay)
  expect(() => client.invokeSync('SyncApi.readFileSync')).toThrow(`timeout of ${maxDelay}ms exceeded`)
  expect(Atomics.load(new Int32Array(state.shared), 0)).toBe(3)
  expect(() => client.invokeSync('SyncApi.readFileSync')).toThrow('unavailable after a timeout')
})

test('disposal releases both OPFS endpoints and removes its unique transfer file', async () => {
  const close = jest.fn()
  const removeEntry = jest.fn(async (_name: string) => {})
  const getFileHandle = jest.fn(async (_name: string) => ({ createSyncAccessHandle: async () => ({ close }) }))
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { getDirectory: async () => ({ getFileHandle, removeEntry }) } },
  })
  configure(() => {})
  const client = await createSharedSyncRpcClient(7, 100)
  await client.dispose?.()
  expect(globalThis.rpc.invoke).toHaveBeenCalledWith('SyncApi.dispose', 7)
  expect(close).toHaveBeenCalledTimes(1)
  expect(removeEntry).toHaveBeenCalledWith(getFileHandle.mock.calls[0][0])
  expect(() => client.invokeSync('test.read')).toThrow('unavailable')
})

test('disposal works when OPFS is unavailable', async () => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      storage: {
        getDirectory: async () => {
          throw new Error('OPFS unavailable')
        },
      },
    },
  })
  configure(() => {})
  const client = await createSharedSyncRpcClient(7, 100)
  await client.dispose?.()
  expect(globalThis.rpc.invoke).toHaveBeenCalledWith('SyncApi.dispose', 7)
})

test('disposal removes a transfer file even if synchronous handles were unavailable', async () => {
  const removeEntry = jest.fn(async (_name: string) => {})
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { getDirectory: async () => ({ getFileHandle: async () => ({}), removeEntry }) } },
  })
  configure(() => {})
  const client = await createSharedSyncRpcClient(7, 100)
  await client.dispose?.()
  expect(removeEntry).toHaveBeenCalledTimes(1)
})
