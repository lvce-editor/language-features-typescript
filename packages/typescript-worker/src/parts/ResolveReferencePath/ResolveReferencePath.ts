// Resolves a `/// <reference path>` target relative to the directory of the referencing file.
export const resolveReferencePath = (referencingFileName: string, referencedPath: string): string => {
  const segments = [...referencingFileName.split('/').slice(0, -1), ...referencedPath.split('/')]
  const result: string[] = []
  for (const segment of segments) {
    if (segment === '.') continue
    if (segment === '..' && result.length > 1 && result.at(-1) !== '..') result.pop()
    else result.push(segment)
  }
  return result.join('/')
}
