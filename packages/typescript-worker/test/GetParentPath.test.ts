import { test, expect } from '@jest/globals'
import * as GetParentPath from '../src/parts/GetParentPath/GetParentPath.ts'

test.each([
  ['a/b/c', 'a/b'],
  ['a/b', 'a'],
  ['filename', ''],
  ['', ''],
  ['/', ''],
  ['test:///a/b/', ''],
  ['a/b/c/d', 'a/b/c'],
  ['/home/user/file.txt', '/home/user'],
])('getParentPath - %j', (path, expected) => {
  expect(GetParentPath.getParentPath(path)).toBe(expected)
})

test.skip('getParentPath - double slash', () => {
  const result = GetParentPath.getParentPath('a//b')
  expect(result).toBe('')
})
