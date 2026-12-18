import { afterEach, describe, expect, it, jest } from '@jest/globals'
import { initialize, read, type TypeScriptLibManifest } from '../src/parts/TypeScriptLibCache/TypeScriptLibCache.ts'

const textEncoder = new TextEncoder()

const getManifest = async (hash: string, content: string): Promise<TypeScriptLibManifest> => {
  const bytes = textEncoder.encode(content)
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice().buffer)
  const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return {
    files: [{ byteLength: bytes.byteLength, fileName: 'lib.d.ts', sha256 }],
    hash,
    totalByteLength: bytes.byteLength,
  }
}

const createStorage = (
  behaviors: {
    readLength?: (name: string, at: number, byteLength: number) => number
    writeLength?: (name: string, at: number, byteLength: number) => number
  } = {},
) => {
  const close = jest.fn()
  const files = new Map<string, Uint8Array>()
  const locks = new Map<string, Promise<unknown>>()
  const directory = {
    async getFileHandle(name: string, options?: { create?: boolean }) {
      if (!files.has(name) && !options?.create) {
        throw new Error('File does not exist')
      }
      if (!files.has(name)) {
        files.set(name, new Uint8Array())
      }
      return {
        async createSyncAccessHandle({ mode }: { mode: 'read-only' | 'readwrite-unsafe' }) {
          return {
            close,
            flush() {},
            getSize() {
              return files.get(name)!.byteLength
            },
            read(buffer: Uint8Array, { at = 0 }: { at?: number } = {}) {
              const file = files.get(name)!
              const available = Math.max(0, Math.min(buffer.byteLength, file.byteLength - at))
              const length = behaviors.readLength?.(name, at, available) ?? available
              buffer.set(file.subarray(at, at + length))
              return length
            },
            truncate(size: number) {
              if (mode === 'read-only') {
                throw new Error('File is read only')
              }
              const current = files.get(name)!
              const truncated = new Uint8Array(size)
              truncated.set(current.subarray(0, size))
              files.set(name, truncated)
            },
            write(buffer: Uint8Array, { at = 0 }: { at?: number } = {}) {
              if (mode === 'read-only') {
                throw new Error('File is read only')
              }
              const current = files.get(name)!
              const requiredLength = at + buffer.byteLength
              if (current.byteLength < requiredLength) {
                const expanded = new Uint8Array(requiredLength)
                expanded.set(current)
                files.set(name, expanded)
              }
              files.get(name)!.set(buffer, at)
              return behaviors.writeLength?.(name, at, buffer.byteLength) ?? buffer.byteLength
            },
          }
        },
      }
    },
  }
  const root = {
    async getDirectoryHandle() {
      return directory
    },
  }
  const navigatorMock = {
    locks: {
      request(name: string, callback: () => Promise<unknown>) {
        const previous = locks.get(name) || Promise.resolve()
        const next = (async () => {
          await Promise.allSettled([previous])
          return callback()
        })()
        locks.set(name, next)
        return next
      },
    },
    storage: {
      async getDirectory() {
        return root
      },
    },
  }
  return { close, files, navigatorMock }
}

describe('TypeScriptLibCache', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const originalFetch = globalThis.fetch

  afterEach(() => {
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator)
    } else {
      delete (globalThis as { navigator?: unknown }).navigator
    }
    globalThis.fetch = originalFetch
  })

  it('populates once and serves warm reads synchronously without fetching libraries again', async () => {
    const storage = createStorage()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    globalThis.fetch = jest.fn(async (_url: string | URL | Request, options?: RequestInit) => {
      // Match the development server, which compiles declarations to JavaScript unless text is requested.
      const content = options?.headers && new Headers(options.headers).get('Accept') === 'text/plain' ? 'declare const value: string' : ' '.repeat(27)
      return new Response(content)
    })
    const manifest = await getManifest('first-hash', 'declare const value: string')

    const coldCache = await initialize(manifest)
    expect(read(coldCache, 'https://example.test/lib.d.ts')).toBe('declare const value: string')
    const warmCache = await initialize(manifest)
    expect(read(warmCache, 'https://example.test/lib.d.ts')).toBe('declare const value: string')
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('uses a different cache namespace when the TypeScript library hash changes', async () => {
    const storage = createStorage()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    globalThis.fetch = jest
      .fn(async () => new Response(''))
      .mockResolvedValueOnce(new Response('declare const oldValue: string'))
      .mockResolvedValueOnce(new Response('declare const newValue: string'))
    const oldManifest = await getManifest('old-hash', 'declare const oldValue: string')
    const newManifest = await getManifest('new-hash', 'declare const newValue: string')

    const oldCache = await initialize(oldManifest)
    const newCache = await initialize(newManifest)

    expect(read(oldCache, 'https://example.test/lib.d.ts')).toBe('declare const oldValue: string')
    expect(read(newCache, 'https://example.test/lib.d.ts')).toBe('declare const newValue: string')
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
  })

  it('serializes concurrent initialization so library contents are fetched only once', async () => {
    const storage = createStorage()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    globalThis.fetch = jest.fn(async () => new Response('declare const value: string'))
    const manifest = await getManifest('concurrent-hash', 'declare const value: string')

    const [cacheA, cacheB] = await Promise.all([initialize(manifest), initialize(manifest)])

    expect(read(cacheA, 'https://example.test/lib.d.ts')).toBe('declare const value: string')
    expect(read(cacheB, 'https://example.test/lib.d.ts')).toBe('declare const value: string')
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('rebuilds an incomplete cache before exposing its contents', async () => {
    const storage = createStorage()
    storage.files.set('interrupted-hash.bin', new Uint8Array(128 + 'declare const value: string'.length))
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    globalThis.fetch = jest.fn(async () => new Response('declare const value: string'))
    const manifest = await getManifest('interrupted-hash', 'declare const value: string')

    const cache = await initialize(manifest)

    expect(read(cache, 'https://example.test/lib.d.ts')).toBe('declare const value: string')
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('repairs cached content whose identity header is valid but body has changed', async () => {
    const storage = createStorage()
    const content = 'declare const value: string'
    const manifest = await getManifest('corrupt-hash', content)
    const file = new Uint8Array(128 + content.length)
    file.set(new TextEncoder().encode(`LVCE-TypeScript-Lib-Cache\n${manifest.hash}\n${manifest.totalByteLength}\n`))
    file.set(new TextEncoder().encode('declare const wrong: string'), 128)
    storage.files.set('corrupt-hash.bin', file)
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    globalThis.fetch = jest.fn(async () => new Response(content))

    const cache = await initialize(manifest)

    expect(read(cache, 'https://example.test/lib.d.ts')).toBe(content)
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })
  it('closes a failed population handle and permits a successful retry', async () => {
    const storage = createStorage()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    const content = 'declare const value: string'
    const manifest = await getManifest('retry-hash', content)
    globalThis.fetch = jest.fn(async () => new Response('', { status: 404 }))

    await expect(initialize(manifest)).rejects.toThrow('Failed to fetch TypeScript lib')
    expect(storage.close).toHaveBeenCalledTimes(1)

    globalThis.fetch = jest.fn(async () => new Response(content))
    const cache = await initialize(manifest)
    expect(read(cache, 'https://example.test/lib.d.ts')).toBe(content)
    cache.close()
    expect(storage.close).toHaveBeenCalledTimes(4)
  })

  it('repairs a cache file with an unexpected on-disk size', async () => {
    const storage = createStorage()
    storage.files.set('wrong-size.bin', new Uint8Array([1]))
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    globalThis.fetch = jest.fn(async () => new Response('declare const value: string'))
    const manifest = await getManifest('wrong-size', 'declare const value: string')

    const cache = await initialize(manifest)
    expect(read(cache, 'https://example.test/lib.d.ts')).toBe('declare const value: string')
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('rejects manifests whose cache header would exceed its fixed storage', async () => {
    const storage = createStorage()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    globalThis.fetch = jest.fn(async () => new Response('x'))
    const manifest = await getManifest('x'.repeat(120), 'x')

    await expect(initialize(manifest)).rejects.toThrow('header is too large')
    expect(storage.files.get(`${manifest.hash}.bin`)?.byteLength).toBe(0)
  })

  it('rejects fetched declaration text when the published size or digest differs', async () => {
    const storage = createStorage()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    const content = 'declare const value: string'
    const manifest = await getManifest('bad-content', content)
    globalThis.fetch = jest.fn(async () => new Response('different length'))

    await expect(initialize(manifest)).rejects.toThrow('size changed')
    globalThis.fetch = jest.fn(async () => new Response(content))
    manifest.files[0].sha256 = '0'.repeat(64)
    await expect(initialize(manifest)).rejects.toThrow('content changed')
  })

  it('rejects short reads and writes rather than exposing a partial cache', async () => {
    const shortHeaderRead = createStorage({
      readLength: (_name, at, byteLength) => (at === 0 ? byteLength - 1 : byteLength),
    })
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: shortHeaderRead.navigatorMock })
    globalThis.fetch = jest.fn(async () => new Response('declare const value: string'))
    const manifest = await getManifest('short-header-read', 'declare const value: string')
    await expect(initialize(manifest)).rejects.toThrow('content verification')

    const shortContentWrite = createStorage({
      writeLength: (_name, at, byteLength) => (at > 0 ? byteLength - 1 : byteLength),
    })
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: shortContentWrite.navigatorMock })
    await expect(initialize(manifest)).rejects.toThrow('complete TypeScript lib cache')

    const shortHeaderWrite = createStorage({
      writeLength: (_name, at, byteLength) => (at === 0 ? byteLength - 1 : byteLength),
    })
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: shortHeaderWrite.navigatorMock })
    await expect(initialize(manifest)).rejects.toThrow('publish TypeScript lib cache header')
  })

  it('rejects a manifest whose total length does not equal its file lengths', async () => {
    const storage = createStorage()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    globalThis.fetch = jest.fn(async () => new Response('declare const value: string'))
    const manifest = await getManifest('wrong-total', 'declare const value: string')
    manifest.totalByteLength++

    await expect(initialize(manifest)).rejects.toThrow('manifest size does not match')
  })

  it('returns undefined for unknown files and reads truncated cache entries safely', async () => {
    const storage = createStorage()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: storage.navigatorMock })
    globalThis.fetch = jest.fn(async () => new Response('declare const value: string'))
    const manifest = await getManifest('truncated-entry', 'declare const value: string')
    const cache = await initialize(manifest)

    expect(read(cache, 'https://example.test/other.d.ts')).toBeUndefined()
    storage.files.set(`${manifest.hash}.bin`, new Uint8Array())
    expect(read(cache, 'https://example.test/lib.d.ts')).toBeUndefined()
  })

  it('requires Web Locks before opening a cache', async () => {
    const storage = createStorage()
    const { locks: _locks, ...navigatorMock } = storage.navigatorMock
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigatorMock })
    const manifest = await getManifest('no-locks', 'declare const value: string')

    await expect(initialize(manifest)).rejects.toThrow('Web Locks are unavailable')
  })
})
