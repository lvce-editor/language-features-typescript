import { test, expect } from '@jest/globals'
import * as GetLibFileUrl from '../src/parts/GetLibFileUrl/GetLibFileUrl.ts'

test.each([
  ['lib.d.ts', 'node_modules/typescript/lib/lib.d.ts'],
  ['/lib.d.ts', 'node_modules/typescript/lib/lib.d.ts'],
  ['lib.es2015.d.ts', 'node_modules/typescript/lib/lib.es2015.d.ts'],
  ['lib.dom.d.ts', 'node_modules/typescript/lib/lib.dom.d.ts'],
  ['node_modules/@typescript/lib/lib.d.ts', 'node_modules/typescript/lib/lib.lib.d.ts'],
  ['node_modules/@typescript/lib/lib-es2015.d.ts', 'node_modules/typescript/lib/lib.lib.es2015.d.ts'],
  ['node_modules/@typescript/lib/dom/lib.d.ts', 'node_modules/typescript/lib/lib.dom.lib.d.ts'],
  ['node_modules/@typescript/lib/lib-es2015.ts', 'node_modules/typescript/lib/lib.lib.es2015.d.ts'],
])('getLibFileUrl - %s', (path, expected) => {
  const result = GetLibFileUrl.getLibFileUrl(path)
  expect(result).toContain(expected)
  expect(result).toContain('file://')
})

test.each(['some/other/path', ''])('getLibFileUrl - unsupported path %j', (path) => {
  expect(GetLibFileUrl.getLibFileUrl(path)).toBe('')
})
