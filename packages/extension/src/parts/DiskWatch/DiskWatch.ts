import {
  createFileSystemWatcher,
  getWorkspaceUri,
  type FileSystemWatcher,
  type FileSystemWatchEvent,
} from '@lvce-editor/api'
import { getDiskWatchRoots } from '../GetDiskWatchRoots/GetDiskWatchRoots.ts'
import { writeResult } from '../WriteResult/WriteResult.ts'

export interface WatchDescriptor {
  readonly active: boolean
  readonly files: readonly string[]
  readonly id: number
  readonly revision: number
  readonly roots: readonly string[]
}

interface Change {
  readonly revision: number
  readonly uri: string
}

interface Session {
  active: boolean
  // Changes after journalStart that the consumer has not acknowledged.
  readonly changes: Change[]
  eventCount: number
  readonly files: ReadonlySet<string>
  journalStart: number
  lastEvent?: { readonly eventName: string; readonly uri: string }
  revision: number
  readonly roots: readonly string[]
  starting: boolean
  readonly watchers: FileSystemWatcher[]
  readonly workspaceUri: string
}

const sessions = new Map<number, Session>()
const maxJournalLength = 10_000
const counters = { nextId: 0 }

const normalizeDiskUri = (uri: string): string => {
  const url = new URL(uri)
  const normalized = decodeURI(url.href)
  return url.hostname || /^\/[a-zA-Z]:\//.test(url.pathname) ? normalized.toLowerCase() : normalized
}

const metadataKey = (uri: string): string => {
  const path = normalizeDiskUri(uri)
  const offset = path.lastIndexOf('/') + 1
  return path.slice(0, offset) + path.slice(offset).toLowerCase()
}

const within = (uri: string, root: string): boolean => {
  const path = normalizeDiskUri(root).replace(/\/$/, '')
  const candidate = normalizeDiskUri(uri)
  return candidate === path || candidate.startsWith(`${path}/`)
}

export const stopWatching = async (id: number): Promise<void> => {
  const session = sessions.get(id)
  if (!session) return
  session.active = false
  const results = await Promise.allSettled(session.watchers.map((watcher) => watcher.dispose()))
  const errors = results.filter((result) => result.status === 'rejected').map((result) => result.reason)
  if (errors.length > 0) throw new AggregateError(errors, 'Failed to dispose TypeScript disk watches')
  if (!session.starting) sessions.delete(id)
}

export const stopAll = async (): Promise<void> => {
  await Promise.all(Array.from(sessions.keys(), stopWatching))
}

export interface WatchOptions {
  /**
  Whether to watch dependency folders recursively. Without them, the watch
  covers workspace sources and ancestor configuration files only, which keeps
  large dependency trees from exhausting the system's file watch limit.
  */
  readonly dependencies?: boolean
}

export const startWatching = async (options: WatchOptions = {}): Promise<WatchDescriptor | null> => {
  const workspaceUri = await getWorkspaceUri()
  if (!workspaceUri.startsWith('file://')) return null
  const dependencies = options.dependencies !== false
  const planned = getDiskWatchRoots(workspaceUri)
  const { files, parents } = planned
  const roots = dependencies ? planned.roots : planned.roots.slice(0, 1)
  const id = ++counters.nextId
  const session: Session = {
    active: true,
    changes: [],
    eventCount: 0,
    files: new Set(files.map(metadataKey)),
    journalStart: 0,
    revision: 0,
    roots,
    starting: true,
    watchers: [],
    workspaceUri,
  }
  sessions.set(id, session)
  const handleEvent = (event: FileSystemWatchEvent): void => {
    if (!session.active) return
    session.eventCount++
    session.lastEvent = { eventName: event.eventName, uri: event.uri }
    if (event.eventName === 'error') {
      session.active = false
    } else if (session.files.has(metadataKey(event.uri)) || session.roots.some((root) => within(event.uri, root))) {
      session.revision++
      session.changes.push({ revision: session.revision, uri: event.uri })
      if (session.changes.length > maxJournalLength) {
        session.journalStart = session.changes.shift()?.revision ?? session.revision
      }
    }
  }
  try {
    const exclude = dependencies ? ['.git'] : ['.git', 'node_modules']
    session.watchers.push(await createFileSystemWatcher({ exclude, roots }, handleEvent))
    if (!session.active) throw new Error('TypeScript disk watch was cancelled')
    if (parents.length > 0) {
      const options = {
        childNames: ['tsconfig.json', 'jsconfig.json', 'package.json'],
        exclude: ['.git'],
        recursive: false,
        roots: parents,
      }
      session.watchers.push(await createFileSystemWatcher(options, handleEvent))
    }
    if (!session.active || workspaceUri !== (await getWorkspaceUri()))
      throw new Error('TypeScript disk watch became unavailable during setup')
    return { active: true, files, id, revision: session.revision, roots }
  } catch {
    try {
      await stopWatching(id)
    } catch {
      // Registrations remain inactive and extension shutdown retries their cleanup.
    }
    return { active: false, files: [], id, revision: 0, roots: [] }
  } finally {
    session.starting = false
    if (!session.active) {
      try {
        await stopWatching(id)
      } catch {
        // Keep failed cleanup registered for a later shutdown retry.
      }
    }
  }
}

export const getWatchState = async (syncId: number, id: number): Promise<void> => {
  await writeResult(syncId, async () => {
    const session = sessions.get(id)
    if (!session) return { active: false, revision: 0 }
    if (!session.active || session.workspaceUri !== (await getWorkspaceUri())) {
      // A disconnected backend may leave disposal pending; cache fallback must not wait for it.
      void stopWatching(id).catch(() => {})
      return { active: false, eventCount: session.eventCount, lastEvent: session.lastEvent, revision: session.revision }
    }
    return {
      active: session.active,
      eventCount: session.eventCount,
      lastEvent: session.lastEvent,
      revision: session.revision,
    }
  })
}

export interface WatchChanges {
  readonly active: boolean
  readonly revision: number
  /**
  Changed URIs after the requested revision; omitted when they are no longer known.
  */
  readonly uris?: readonly string[]
}

const isCurrent = async (id: number, session: Session): Promise<boolean> => {
  if (session.active && session.workspaceUri === (await getWorkspaceUri())) return true
  // A disconnected backend may leave disposal pending; callers must not wait for it.
  void stopWatching(id).catch(() => {})
  return false
}

export const readChanges = async (id: number, revision: number): Promise<WatchChanges> => {
  const session = sessions.get(id)
  if (!session) return { active: false, revision: 0 }
  if (!(await isCurrent(id, session))) return { active: false, revision: session.revision }
  if (revision < session.journalStart || revision > session.revision) {
    return { active: true, revision: session.revision }
  }
  // Each watch has one consumer, so a request acknowledges all earlier changes.
  const index = session.changes.findIndex((change) => change.revision > revision)
  session.changes.splice(0, index === -1 ? session.changes.length : index)
  session.journalStart = revision
  const uris = [...new Set(session.changes.map((change) => change.uri))]
  return { active: true, revision: session.revision, uris }
}

export const getChanges = async (syncId: number, id: number, revision: number): Promise<void> => {
  await writeResult(syncId, () => readChanges(id, revision))
}
