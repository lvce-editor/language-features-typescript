import { createFileSystemWatcher, executeCommand, getWorkspaceUri, type FileSystemWatcher, type FileSystemWatchEvent } from '@lvce-editor/api'
import { isSourceFile } from '../IsSourceFile/IsSourceFile.ts'

interface Session {
  timer?: ReturnType<typeof setTimeout>
  watcher?: Promise<FileSystemWatcher | undefined>
}

const state: { session?: Session; revision: number } = { revision: 0 }

const refreshLater = (session: Session): void => {
  clearTimeout(session.timer)
  session.timer = setTimeout(() => {
    state.revision++
    void executeCommand('GetActiveEditor.updateAllDiagnostics').catch((error) => {
      console.warn('TypeScript dependency diagnostic refresh failed', error)
    })
  }, 250)
}

const movedEvents: ReadonlySet<string> = new Set(['add', 'addDir', 'unlink', 'unlinkDir'])

const isAffected = (event: FileSystemWatchEvent, watchSources: boolean): boolean => {
  const path = new URL(event.uri).pathname
  // Folder events cover moves that are reported without their files.
  if (path.split('/').includes('node_modules') || event.eventName === 'addDir' || event.eventName === 'unlinkDir') return true
  // Editors refresh after saving, so plain edits matter only for remote sources.
  if (!watchSources && !movedEvents.has(event.eventName)) return false
  return isSourceFile(path) || /\/(?:[jt]sconfig|package)\.json$/i.test(path)
}

const handleChange = (session: Session, event: FileSystemWatchEvent, watchSources: boolean): void => {
  if (state.session !== session || event.eventName === 'error' || !isAffected(event, watchSources)) return
  refreshLater(session)
}

/**
Refreshes the diagnostics of all open documents once pending changes settle.
*/
export const scheduleRefresh = (): void => {
  if (state.session) refreshLater(state.session)
}

const start = async (session: Session): Promise<FileSystemWatcher | undefined> => {
  try {
    const workspace = await getWorkspaceUri()
    const watchSources = workspace.startsWith('remote-ssh://')
    if (state.session !== session || (!watchSources && !workspace.startsWith('file://') && !workspace.startsWith('remote-server://'))) {
      return undefined
    }
    return await createFileSystemWatcher({ exclude: ['.git', '.cache'], roots: [workspace] }, (event) => handleChange(session, event, watchSources))
  } catch (error) {
    console.warn('TypeScript dependency watcher could not start', error)
    return undefined
  }
}

export const ensure = async (): Promise<void> => {
  if (!state.session) {
    const session: Session = {}
    state.session = session
    session.watcher = start(session)
  }
  await state.session.watcher
}

export const getRevision = (): number => state.revision

export const dispose = async (): Promise<void> => {
  const { session } = state
  state.session = undefined
  if (!session) {
    return
  }
  clearTimeout(session.timer)
  const watcher = await session.watcher
  await watcher?.dispose()
}
