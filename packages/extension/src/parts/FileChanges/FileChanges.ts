import type { FileChanges } from '@lvce-editor/api'
import * as FileRename from '../FileRename/FileRename.ts'
import { isSourceFile } from '../IsSourceFile/IsSourceFile.ts'
import * as TypeScriptWorker from '../TypeScriptWorker/TypeScriptWorker.ts'
import * as WatchDiagnostics from '../WatchDiagnostics/WatchDiagnostics.ts'

/**
Handles files that were renamed, deleted or written in the editor. Imports of
other open documents may start or stop resolving, and the worker must not keep
serving a document from its previous location.
*/
export const handleFileChanges = async ({ changed = [], deleted = [], renamed = [] }: Readonly<FileChanges>): Promise<void> => {
  const worker = await TypeScriptWorker.getRunningInstance()
  if (!worker) return
  const changedSources = changed.filter(isSourceFile)
  if (changedSources.length === 0 && deleted.length === 0 && renamed.length === 0) return
  const isEdited = FileRename.includesEditedFile(changedSources)
  // Every save is reported, but the edits before it already refreshed the diagnostics.
  const isAffected = await worker.invoke('FileRename.handleFileChanges', { changed: changedSources, deleted, renamed })
  if (isAffected || isEdited) WatchDiagnostics.scheduleRefresh()
}
