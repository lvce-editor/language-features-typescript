import { expect, test } from '@jest/globals'
import { resolveReferencePath } from '../src/parts/ResolveReferencePath/ResolveReferencePath.ts'

test('resolves a sibling path reference', () => {
  expect(resolveReferencePath('/project/node_modules/@types/foo/index.d.ts', 'path.d.ts')).toBe(
    '/project/node_modules/@types/foo/path.d.ts',
  )
})

test('resolves parent directory segments', () => {
  expect(resolveReferencePath('/project/src/consumer.ts', '../node_modules/@types/foo/path.d.ts')).toBe(
    '/project/node_modules/@types/foo/path.d.ts',
  )
})

test('ignores current directory segments', () => {
  expect(resolveReferencePath('/project/index.d.ts', './lib/./a.d.ts')).toBe('/project/lib/a.d.ts')
})

test('keeps URI schemes intact', () => {
  expect(resolveReferencePath('file:///project/index.d.ts', '../x/bar.d.ts')).toBe('file:///x/bar.d.ts')
})

test('keeps unresolved leading parent segments', () => {
  expect(resolveReferencePath('index.d.ts', '../bar.d.ts')).toBe('../bar.d.ts')
})
