import { test, expect } from '@jest/globals'
import * as IsFullySpecified from '../src/parts/IsFullySpecified/IsFullySpecified.ts'

test.each([
  ['', false],
  ['.', false],
  ['./', false],
  ['react', true],
  ['@types/react', true],
  ['./component', true],
  ['../utils', true],
  ['a', true],
])('isFullySpecified - %j', (specifier, expected) => {
  expect(IsFullySpecified.isFullySpecified(specifier)).toBe(expected)
})
