import type { HostChanges } from '../Ts7Session/Ts7Session.ts'

export interface WatchDescriptor {
  readonly active: boolean
  readonly files: readonly string[]
  readonly id: number
  readonly revision: number
  readonly roots: readonly string[]
}

interface WatchChanges {
  readonly active: boolean
  readonly revision: number
  readonly uris?: readonly string[]
}

interface Watch {
  readonly files: ReadonlySet<string>
  readonly id: number
  // The snapshot predates this watch and must be rebuilt once.
  reset: boolean
  revision: number
  readonly roots: readonly string[]
}

interface DependencyRoot {
  readonly identity: string
  readonly lockFiles: readonly string[]
  readonly nodeModules: string
  readonly trusted: boolean
}

const retryDelayMs = 30_000

// Package managers rewrite one of these whenever they change installed dependencies.
const lockFileNames = ['.package-lock.json', '.modules.yaml', '.yarn-state.yml', '.yarn-integrity']

// The compiler encodes Windows drive colons, unlike the extension's watch roots.
const normalize = (uri: string): string => {
  try {
    const url = new URL(uri)
    const pathname = decodeURIComponent(url.pathname)
    const path = `${url.protocol}//${url.host}${pathname}`
    return url.hostname || /^\/[a-z]:\//i.test(pathname) ? path.toLowerCase() : path
  } catch {
    return uri
  }
}

// Nested packages share the identity of the outermost dependency folder.
const getDependencyRoot = (uri: string): string | undefined => {
  const index = uri.indexOf('/node_modules/')
  if (index !== -1) return uri.slice(0, index)
  if (uri.endsWith('/node_modules')) return uri.slice(0, -'/node_modules'.length)
  return undefined
}

const toHex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')

/**
Reports changes for TS7 snapshot reuse. Workspace sources come from an
extension watch session that excludes dependency folders. Dependency files that
were read are compared with the disk by content hash, which also covers linked
workspace packages and manual declaration edits. Missing dependency paths and
listings follow package manager state, as with the TypeScript 6 file cache.
Without an active watch every request rebuilds its snapshot.
*/
export const createChangeTracker = (
  invokeSync: (method: string, ...params: readonly unknown[]) => unknown,
  startWatching: () => Promise<WatchDescriptor | null>,
  stopWatching: (id: number) => Promise<void>,
  now: () => number = () => performance.now(),
) => {
  let disposed = false
  let watch: Watch | undefined
  let starting = false
  let retryAt = 0
  const dependencyRoots = new Map<string, DependencyRoot>()
  // Content hashes of dependency files served to the retained snapshot.
  const dependencyFiles = new Map<string, string>()
  const pendingContents = new Map<string, string>()
  let digestFailed = false
  const readIdentities = (roots: readonly Pick<DependencyRoot, 'lockFiles' | 'nodeModules'>[]): string[] => {
    const lockFiles = roots.flatMap((root) => root.lockFiles)
    const hashes = invokeSync('FileCache.getHashes', lockFiles)
    if (!Array.isArray(hashes) || hashes.length !== lockFiles.length) throw new Error('Invalid dependency identities')
    const validation = invokeSync(
      'FileCache.getValidation',
      [],
      roots.map((root) => root.nodeModules),
    ) as { readonly available?: unknown } | undefined
    const available = validation?.available
    if (!Array.isArray(available) || available.length !== roots.length) throw new Error('Invalid dependency folders')
    return roots.map((root, index) => {
      const offset = index * lockFileNames.length
      return JSON.stringify([available[index] === true, ...hashes.slice(offset, offset + lockFileNames.length)])
    })
  }
  const isDependencyTracked = (rootUri: string): boolean => {
    const key = normalize(rootUri)
    const existing = dependencyRoots.get(key)
    if (existing) return existing.trusted
    const root = {
      lockFiles: lockFileNames.map((name) => `${rootUri}/node_modules/${name}`),
      nodeModules: `${rootUri}/node_modules`,
    }
    let identity: string
    try {
      ;[identity] = readIdentities([root])
    } catch {
      return false
    }
    const [exists, ...hashes] = JSON.parse(identity) as [boolean, ...unknown[]]
    // An existing folder without package manager state cannot report its changes.
    const trusted = !exists || hashes.some((hash) => typeof hash === 'string')
    dependencyRoots.set(key, { ...root, identity, trusted })
    return trusted
  }
  const dependenciesChanged = (): boolean => {
    for (const [key, root] of dependencyRoots) if (!root.trusted) dependencyRoots.delete(key)
    const roots = dependencyRoots.values().toArray()
    if (roots.length === 0) return false
    try {
      const identities = readIdentities(roots)
      return roots.some((root, index) => root.identity !== identities[index])
    } catch {
      return true
    }
  }
  // Returns changed dependency files, or undefined when they cannot be compared.
  const readChangedDependencyFiles = (): string[] | undefined => {
    if (digestFailed || pendingContents.size > 0) return undefined
    const uris = dependencyFiles.keys().toArray()
    if (uris.length === 0) return []
    let hashes: unknown
    try {
      hashes = invokeSync('FileCache.getHashes', uris)
    } catch {
      return undefined
    }
    if (!Array.isArray(hashes) || hashes.length !== uris.length) return undefined
    const changed: string[] = []
    for (const [index, uri] of uris.entries()) {
      const hash = hashes[index]
      if (hash === dependencyFiles.get(uri)) continue
      changed.push(uri)
      // A file the compiler reads again records the hash of its new contents.
      if (typeof hash === 'string') dependencyFiles.set(uri, hash)
      else dependencyFiles.delete(uri)
    }
    return changed
  }
  const reset = (): void => {
    dependencyRoots.clear()
    dependencyFiles.clear()
    pendingContents.clear()
    digestFailed = false
  }
  const start = async (): Promise<void> => {
    starting = true
    retryAt = now() + retryDelayMs
    try {
      const descriptor = await startWatching()
      if (!descriptor?.active) return
      if (disposed) {
        await stopWatching(descriptor.id)
        return
      }
      const previous = watch
      watch = {
        files: new Set(descriptor.files.map(normalize)),
        id: descriptor.id,
        reset: true,
        revision: descriptor.revision,
        roots: descriptor.roots.map((root) => normalize(root).replace(/\/$/, '')),
      }
      if (previous) void stopWatching(previous.id).catch(() => {})
    } catch {
      // Requests keep rebuilding their snapshots until a watch is available.
    } finally {
      starting = false
    }
  }
  const restart = (): void => {
    if (!disposed && !starting && now() >= retryAt) void start()
  }
  const untrack = (): undefined => {
    reset()
    restart()
    return undefined
  }
  return {
    async dispose(): Promise<void> {
      disposed = true
      const current = watch
      watch = undefined
      reset()
      if (current) await stopWatching(current.id)
    },
    // Hashes the dependency contents served during a request before the next one starts.
    async flush(): Promise<void> {
      const entries = pendingContents.entries().toArray()
      pendingContents.clear()
      try {
        const encoder = new TextEncoder()
        const hashes = await Promise.all(
          entries.map(([, content]) => crypto.subtle.digest('SHA-256', encoder.encode(content))),
        )
        for (const [index, [uri]] of entries.entries()) dependencyFiles.set(uri, toHex(hashes[index]))
      } catch {
        digestFailed = true
      }
    },
    isActive: (): boolean => watch !== undefined,
    isTracked(uri: string): boolean {
      if (!watch) return false
      const dependencyRoot = getDependencyRoot(uri)
      if (dependencyRoot !== undefined) return isDependencyTracked(dependencyRoot)
      const path = normalize(uri)
      return watch.files.has(path) || watch.roots.some((root) => path === root || path.startsWith(`${root}/`))
    },
    readChanges(): HostChanges | undefined {
      if (!watch) return untrack()
      let result: WatchChanges | undefined
      try {
        result = invokeSync('FileCache.getChanges', watch.id, watch.revision) as WatchChanges | undefined
      } catch {
        result = undefined
      }
      if (!result?.active || !Number.isSafeInteger(result.revision)) {
        const inactive = watch
        watch = undefined
        void stopWatching(inactive.id).catch(() => {})
        return untrack()
      }
      watch.revision = result.revision
      const uris = watch.reset || !Array.isArray(result.uris) || dependenciesChanged() ? undefined : result.uris
      const changedDependencies = uris && readChangedDependencyFiles()
      if (!uris || !changedDependencies) {
        watch.reset = false
        // The rebuilt snapshot records the dependency state it reads.
        reset()
        return {}
      }
      return { uris: [...uris, ...changedDependencies] }
    },
    recordFile(uri: string, content: string): void {
      if (!watch || getDependencyRoot(uri) === undefined) return
      dependencyFiles.delete(uri)
      pendingContents.set(uri, content)
    },
    start,
  }
}
