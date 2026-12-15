import type { FileReference, SourceFile } from 'typescript7/ast'
import { expect, test } from '@jest/globals'
import { createFeatures } from '../src/parts/Ts7Features/Ts7Features.ts'

const createSourceFile = (
  fileName: string,
  text: string,
  referencedFiles: readonly FileReference[] = [],
  typeReferenceDirectives: readonly FileReference[] = [],
): SourceFile =>
  ({
    fileName,
    imports: [],
    referencedFiles,
    statements: [],
    text,
    typeReferenceDirectives,
  }) as unknown as SourceFile

const createReference = (text: string, fileName: string): FileReference => {
  const start = text.indexOf(fileName)
  return {
    end: start + fileName.length,
    fileName,
    pos: start,
    preserve: false,
    resolutionMode: 0,
  }
}

test('fileReferences finds triple-slash path and types references to a node_modules declaration file', () => {
  const targetFileName = '/project/node_modules/@types/foo/path.d.ts'
  const indexFileName = '/project/node_modules/@types/foo/index.d.ts'
  const consumerFileName = '/project/src/consumer.ts'
  const indexText = '/// <reference path="path.d.ts" />\n/// <reference types="foo" />\n'
  const consumerText = '/// <reference path="../node_modules/@types/foo/path.d.ts" />\n'
  const target = createSourceFile(targetFileName, 'export {}\n')
  const index = createSourceFile(
    indexFileName,
    indexText,
    [createReference(indexText, 'path.d.ts')],
    [createReference(indexText, 'foo')],
  )
  const consumer = createSourceFile(consumerFileName, consumerText, [
    createReference(consumerText, '../node_modules/@types/foo/path.d.ts'),
  ])
  const files = new Map<string, SourceFile>([
    [consumerFileName, consumer],
    [indexFileName, index],
    [targetFileName, target],
  ])
  const program = {
    getResolvedModuleFromModuleSpecifier: () => undefined,
    getResolvedTypeReferenceDirectiveFromTypeReferenceDirective: (directive: FileReference) =>
      directive.fileName === 'foo' ? { primary: true, resolvedFileName: targetFileName } : undefined,
    getSourceFile: (name: string) => files.get(name),
    getSourceFileNames: () => files.keys().toArray(),
  }
  const project = { checker: {}, languageService: {}, program } as unknown as Parameters<typeof createFeatures>[0]
  const features = createFeatures(
    project,
    target,
    () => '',
    (path) => `document:${path}`,
  )
  const locations = features.fileReferences().map(({ endOffset, startOffset, uri }) => ({
    endOffset,
    startOffset,
    uri,
  }))
  expect(locations).toEqual([
    {
      endOffset: consumerText.indexOf('../node_modules') + '../node_modules/@types/foo/path.d.ts'.length,
      startOffset: consumerText.indexOf('../node_modules'),
      uri: `document:${consumerFileName}`,
    },
    {
      endOffset: indexText.indexOf('path.d.ts') + 'path.d.ts'.length,
      startOffset: indexText.indexOf('path.d.ts'),
      uri: `document:${indexFileName}`,
    },
    {
      endOffset: indexText.indexOf('foo') + 'foo'.length,
      startOffset: indexText.indexOf('foo'),
      uri: `document:${indexFileName}`,
    },
  ])
})
