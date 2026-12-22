import { expect, test } from '@jest/globals'
import type * as Protocol from '../src/parts/TypeScriptProtocol/TypeScriptProtocol.ts'
import * as ConvertTsCompletionEntry from '../src/parts/ConvertTsCompletionEntry/ConvertTsCompletionEntry.ts'

test('convertTsCompletionEntry', () => {
  const tsResult: Protocol.CompletionEntry = {
    kind: 'keyword' as Protocol.CompletionEntry['kind'],
    kindModifiers: '',
    name: 'abc',
    sortText: 'abc',
  }
  expect(ConvertTsCompletionEntry.convertTsCompletionEntry(tsResult)).toStrictEqual({
    data: undefined,
    flags: 0,
    kind: 5,
    label: 'abc',
    snippet: 'abc',
    source: undefined,
  })
})

test('convertTsCompletionEntry without kind modifiers', () => {
  const tsResult: Protocol.CompletionEntry = {
    kind: 'keyword' as Protocol.CompletionEntry['kind'],
    name: 'abc',
    sortText: 'abc',
  }
  expect(ConvertTsCompletionEntry.convertTsCompletionEntry(tsResult).flags).toBe(0)
})
