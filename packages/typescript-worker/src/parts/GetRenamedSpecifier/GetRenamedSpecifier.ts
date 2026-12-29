import { resolveReferencePath } from '../ResolveReferencePath/ResolveReferencePath.ts'

export interface PathRename {
  readonly isFolder: boolean
  readonly newPath: string
  readonly oldPath: string
}

const sourceExtension = /(?:\.d)?\.[cm]?[jt]sx?$/
const indexSuffix = '/index'

export const isSourceFile = (path: string): boolean => sourceExtension.test(path)

export const isRelativeSpecifier = (specifier: string): boolean => /^\.\.?(?:\/|$)/.test(specifier)

const getDirectory = (path: string): string => path.slice(0, path.lastIndexOf('/'))

const withoutExtension = (path: string): string => path.replace(sourceExtension, '')

const getRelativePath = (directory: string, path: string): string => {
  const from = directory.split('/')
  const to = path.split('/')
  let common = 0
  while (common < from.length && common < to.length && from[common] === to[common]) common++
  const parts = [...from.slice(common).map(() => '..'), ...to.slice(common)]
  if (parts.length === 0) return '.'
  return parts[0] === '..' ? parts.join('/') : `./${parts.join('/')}`
}

/**
The path after the renames. Paths that are not renamed stay unchanged.
*/
export const getRenamedPath = (path: string, renames: readonly PathRename[]): string => {
  for (const { isFolder, newPath, oldPath } of renames) {
    if (path === oldPath) return newPath
    if (isFolder && path.startsWith(`${oldPath}/`)) return newPath + path.slice(oldPath.length)
  }
  return path
}

// `./a.js` imports `a.ts`, so it follows a rename using the extension of the output file.
const getOutputExtension = (path: string, previousExtension: string): string => {
  const extension = path.slice(withoutExtension(path).length)
  if (previousExtension === '.jsx' && /^\.[jt]sx$/.test(extension)) return previousExtension
  return extension.replace(/^\.d\./, '.').replace(/tsx?$/, 'js')
}

/**
The new location a specifier refers to, when it names the renamed file without
its exact file name: `./a`, `./a.js` or the folder of an index file.
*/
const getImplicitTarget = (path: string, { newPath, oldPath }: PathRename): string | undefined => {
  if (!isSourceFile(oldPath) || !isSourceFile(newPath)) return undefined
  const oldStem = withoutExtension(oldPath)
  const newStem = withoutExtension(newPath)
  if (path === oldStem) return newStem
  if (`${path}${indexSuffix}` === oldStem) return newStem.endsWith(indexSuffix) ? newStem.slice(0, -indexSuffix.length) : newStem
  if (withoutExtension(path) === oldStem) return newStem + getOutputExtension(newPath, path.slice(oldStem.length))
  return undefined
}

/**
Computes the specifier that keeps an import working after the renames, or
undefined when the specifier can stay as it is. `isTarget` tells whether the
import resolves to the given file and `exists` whether it refers to anything,
because an import that is already broken must not be rewritten.
*/
export const getRenamedSpecifier = (
  specifier: string,
  importer: string,
  renames: readonly PathRename[],
  isTarget: (path: string) => boolean,
  exists: (path: string) => boolean,
): string | undefined => {
  if (!isRelativeSpecifier(specifier)) return undefined
  const trailingSlash = specifier.endsWith('/') ? '/' : ''
  const path = resolveReferencePath(importer, trailingSlash ? specifier.slice(0, -1) : specifier)
  let newPath = getRenamedPath(path, renames)
  if (newPath === path) {
    const rename = renames.find((item) => !item.isFolder && getImplicitTarget(path, item) !== undefined && isTarget(item.oldPath))
    if (rename) newPath = getImplicitTarget(path, rename) as string
  }
  const newImporter = getRenamedPath(importer, renames)
  const oldRelative = getRelativePath(getDirectory(importer), path)
  const newRelative = getRelativePath(getDirectory(newImporter), newPath)
  if (oldRelative === newRelative || !exists(path)) return undefined
  return newRelative + trailingSlash
}
