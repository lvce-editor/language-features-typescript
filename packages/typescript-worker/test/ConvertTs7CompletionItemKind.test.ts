import { expect, test } from '@jest/globals'
import { CompletionItemKind } from 'typescript7/sync'
import * as CompletionKind from '../src/parts/CompletionKind/CompletionKind.ts'
import * as ConvertTs7CompletionItemKind from '../src/parts/ConvertTs7CompletionItemKind/ConvertTs7CompletionItemKind.ts'

test('class, interface, module, enum, struct and constant keep their own icons', () => {
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Class)).toBe(CompletionKind.Class)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Interface)).toBe(CompletionKind.Interface)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Module)).toBe(CompletionKind.Module)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Enum)).toBe(CompletionKind.Enum)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.EnumMember)).toBe(CompletionKind.EnumMember)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Struct)).toBe(CompletionKind.Struct)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Constant)).toBe(CompletionKind.Constant)
})

test('existing mappings are unchanged', () => {
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Value)).toBe(CompletionKind.Value)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.TypeParameter)).toBe(CompletionKind.Value)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Variable)).toBe(CompletionKind.Variable)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Function)).toBe(CompletionKind.Function)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Method)).toBe(CompletionKind.Function)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Constructor)).toBe(CompletionKind.Function)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Field)).toBe(CompletionKind.Field)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Property)).toBe(CompletionKind.Field)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Folder)).toBe(CompletionKind.Folder)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Keyword)).toBe(CompletionKind.Keyword)
})

test('file and unsupported kinds use the generic icon', () => {
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.File)).toBe(CompletionKind.Unknown)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(CompletionItemKind.Snippet)).toBe(CompletionKind.Unknown)
  expect(ConvertTs7CompletionItemKind.convertTs7CompletionItemKind(undefined)).toBe(CompletionKind.Unknown)
})
