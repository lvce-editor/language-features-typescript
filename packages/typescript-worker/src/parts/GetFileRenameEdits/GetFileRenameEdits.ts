import type { Program } from 'typescript7/sync'
import { isStringLiteralLikeNode, type Node, type SourceFile } from 'typescript7/ast'
import { getRenamedSpecifier, isRelativeSpecifier, type PathRename } from '../GetRenamedSpecifier/GetRenamedSpecifier.ts'

export interface TextEdit {
  readonly deleted: number
  readonly inserted: string
  readonly offset: number
}

const escapeSpecifier = (specifier: string, quote: string): string => {
  return specifier.replaceAll('\\', String.raw`\\`).replaceAll(quote, () => `\\${quote}`)
}

/**
Edits that keep the relative imports of one file working after the renames.
Quotes and file extension style are preserved. Package imports stay unchanged.
*/
export const getFileRenameEdits = (
  program: Program,
  file: SourceFile,
  renames: readonly PathRename[],
  exists: (path: string) => boolean,
): readonly TextEdit[] => {
  const edits: TextEdit[] = []
  const getImportEdit = (node: Node): void => {
    if (!isStringLiteralLikeNode(node) || !isRelativeSpecifier(node.text)) return
    const getTarget = () => program.getResolvedModuleFromModuleSpecifier(node, file.fileName)?.resolvedFileName
    const specifier = getRenamedSpecifier(
      node.text,
      file.fileName,
      renames,
      (path) => getTarget() === path,
      (path) => getTarget() !== undefined || exists(path),
    )
    if (specifier === undefined) return
    const start = node.getStart(file)
    edits.push({ deleted: node.end - start - 2, inserted: escapeSpecifier(specifier, file.text[start]), offset: start + 1 })
  }
  for (const node of file.imports) getImportEdit(node)
  for (const reference of file.referencedFiles) {
    // Reference paths may omit the leading dot, but always name an exact file.
    const isImplicit = !isRelativeSpecifier(reference.fileName)
    if (reference.fileName.startsWith('/')) continue
    const specifier = getRenamedSpecifier(isImplicit ? `./${reference.fileName}` : reference.fileName, file.fileName, renames, () => false, exists)
    if (specifier === undefined) continue
    edits.push({
      deleted: reference.end - reference.pos,
      inserted: isImplicit ? specifier.replace(/^\.\//, '') : specifier,
      offset: reference.pos,
    })
  }
  return edits
}
