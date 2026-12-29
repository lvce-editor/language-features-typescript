import { getPreference, readDirWithFileTypes } from '@lvce-editor/api'
import { isSourceFile } from '../IsSourceFile/IsSourceFile.ts'
import * as TypeScriptWorker from '../TypeScriptWorker/TypeScriptWorker.ts'

export const id = 'typescript.provideFileRenameEdits'

export const settingId = 'typescript.updateImportsOnFileMove.enabled'

interface FileRename {
  readonly isFolder: boolean
  readonly newUri: string
  readonly oldUri: string
}

interface TextDocument {
  readonly text: string
  readonly uri: string
}

interface FileRenameEdit {
  readonly edits: readonly { readonly deleted: number; readonly inserted: string; readonly offset: number }[]
  readonly uri: string
}

const state = { editedUris: new Set<string>() }

const FileTypeFolder = 3
const ignoredFolders = new Set(['.git', 'node_modules'])

const isEnabled = async (): Promise<boolean> => {
  try {
    return (await getPreference(settingId)) !== false
  } catch {
    return true
  }
}

const containsSourceFile = async (uri: string): Promise<boolean> => {
  const dirents = await readDirWithFileTypes(uri)
  if (dirents.some((dirent) => dirent.type !== FileTypeFolder && isSourceFile(dirent.name))) return true
  for (const { name, type } of dirents) {
    if (type === FileTypeFolder && !ignoredFolders.has(name) && (await containsSourceFile(`${uri}/${encodeURIComponent(name)}`))) return true
  }
  return false
}

// Renaming a folder without sources must not launch the compiler.
const affectsSources = async ({ isFolder, newUri, oldUri }: FileRename): Promise<boolean> => {
  return isFolder ? containsSourceFile(oldUri) : isSourceFile(oldUri) && isSourceFile(newUri)
}

export const provideFileRenameEdits = async (
  files: readonly FileRename[],
  textDocuments: readonly TextDocument[],
): Promise<readonly FileRenameEdit[]> => {
  if (!(await isEnabled())) return []
  const affected = await Promise.all(files.map(affectsSources))
  if (!affected.includes(true)) return []
  const worker = await TypeScriptWorker.getInstance()
  const edits: readonly FileRenameEdit[] = await worker.invoke(
    'FileRename.getEdits',
    files,
    textDocuments.filter(({ uri }) => isSourceFile(uri)).map(({ text, uri }) => ({ text, uri })),
  )
  state.editedUris = new Set(edits.map(({ uri }) => uri))
  return edits
}

/**
Whether the files contain imports that were updated by the latest rename.
*/
export const includesEditedFile = (uris: readonly string[]): boolean => uris.some((uri) => state.editedUris.delete(uri))
