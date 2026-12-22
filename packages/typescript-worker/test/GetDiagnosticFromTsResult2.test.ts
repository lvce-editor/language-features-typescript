import type ts from 'typescript'
import { expect, test } from '@jest/globals'
import { getDiagnosticsFromTsResult2 } from '../src/parts/GetDiagnosticFromTsResult2/GetDiagnosticFromTsResult2.ts'

test('skips diagnostics without a source location', () => {
  const diagnostics = [
    {
      category: 1,
      code: 2318,
      file: undefined,
      length: undefined,
      messageText: "Cannot find global type 'Array'.",
      start: undefined,
    },
  ] as const

  expect(getDiagnosticsFromTsResult2('const value = 1', diagnostics)).toStrictEqual([])
})

test('converts diagnostics with a source location', () => {
  const diagnostics = [
    {
      category: 1,
      code: 2322,
      file: {
        fileName: '/test.ts',
      } as ts.SourceFile,
      length: 5,
      messageText: "Type 'number' is not assignable to type 'string'.",
      start: 6,
    },
  ] as const

  expect(getDiagnosticsFromTsResult2('const value = 1', diagnostics)).toStrictEqual([
    {
      code: 2322,
      columnIndex: 6,
      endColumnIndex: 11,
      endRowIndex: 0,
      message: "Type 'number' is not assignable to type 'string'.",
      rowIndex: 0,
      source: 'ts',
      type: 'error',
      uri: '/test.ts',
    },
  ])
})

test('preserves unnecessary tags from TypeScript diagnostics', () => {
  const diagnostics = [
    {
      category: 1,
      code: 6133,
      file: {
        fileName: '/test.ts',
      } as ts.SourceFile,
      length: 6,
      messageText: "'unused' is declared but its value is never read.",
      reportsUnnecessary: {},
      start: 6,
    },
  ] as const

  expect(getDiagnosticsFromTsResult2('const unused = 1', diagnostics)).toStrictEqual([
    {
      code: 6133,
      columnIndex: 6,
      endColumnIndex: 12,
      endRowIndex: 0,
      message: "'unused' is declared but its value is never read.",
      rowIndex: 0,
      source: 'ts',
      tags: [1],
      type: 'warning',
      uri: '/test.ts',
    },
  ])
})

test('flattens diagnostic message chains', () => {
  const diagnostics = [
    {
      category: 1,
      code: 7053,
      file: {
        fileName: '/test.ts',
      } as ts.SourceFile,
      length: 5,
      messageText: {
        category: 1,
        code: 7053,
        messageText: "Element implicitly has an 'any' type because expression of type 'number' can't be used to index type 'State'.",
        next: [
          {
            category: 1,
            code: 7053,
            messageText: "No index signature with a parameter of type 'number' was found on type 'State'.",
          },
        ],
      },
      start: 6,
    },
  ] as const

  expect(getDiagnosticsFromTsResult2('const value = 1', diagnostics)).toStrictEqual([
    {
      code: 7053,
      columnIndex: 6,
      endColumnIndex: 11,
      endRowIndex: 0,
      message:
        "Element implicitly has an 'any' type because expression of type 'number' can't be used to index type 'State'.\n  No index signature with a parameter of type 'number' was found on type 'State'.",
      rowIndex: 0,
      source: 'ts',
      type: 'error',
      uri: '/test.ts',
    },
  ])
})

test('converts related diagnostic locations', () => {
  const diagnostics = [
    {
      category: 1,
      code: 2322,
      file: {
        fileName: '/main.ts',
        text: 'const user: User = { name: 456 }',
      } as ts.SourceFile,
      length: 4,
      messageText: "Type 'number' is not assignable to type 'string'.",
      relatedInformation: [
        {
          category: 3,
          code: 6500,
          file: {
            fileName: '/types.ts',
            text: 'const name: string',
          } as ts.SourceFile,
          length: 4,
          messageText: "The expected type comes from property 'name'.",
          start: 6,
        },
      ],
      start: 12,
    },
  ] as const

  expect(getDiagnosticsFromTsResult2('const user: User = { name: 456 }', diagnostics)).toStrictEqual([
    {
      code: 2322,
      columnIndex: 12,
      endColumnIndex: 16,
      endRowIndex: 0,
      message: "Type 'number' is not assignable to type 'string'.",
      relatedInformation: [
        {
          columnIndex: 6,
          endColumnIndex: 10,
          endRowIndex: 0,
          message: "The expected type comes from property 'name'.",
          rowIndex: 0,
          uri: '/types.ts',
        },
      ],
      rowIndex: 0,
      source: 'ts',
      type: 'error',
      uri: '/main.ts',
    },
  ])
})

test('omits related information without complete locations or source text', () => {
  const diagnostics = [
    {
      category: 1,
      code: 2322,
      file: { fileName: '/main.ts', text: 'value' },
      length: 1,
      messageText: 'Invalid value',
      relatedInformation: [
        {
          category: 3,
          code: 6500,
          file: undefined,
          length: 1,
          messageText: 'No file',
          start: 0,
        },
        {
          category: 3,
          code: 6501,
          file: { fileName: '/types.ts' },
          length: 1,
          messageText: 'No source text',
          start: 0,
        },
      ],
      start: 0,
    },
  ] as const

  expect(getDiagnosticsFromTsResult2('value', diagnostics)).toStrictEqual([
    {
      code: 2322,
      columnIndex: 0,
      endColumnIndex: 1,
      endRowIndex: 0,
      message: 'Invalid value',
      rowIndex: 0,
      source: 'ts',
      type: 'error',
      uri: '/main.ts',
    },
  ])
})
