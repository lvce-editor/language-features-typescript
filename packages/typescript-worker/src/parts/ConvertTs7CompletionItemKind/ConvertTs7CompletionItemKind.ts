import { CompletionItemKind } from 'typescript7/sync'
import * as CompletionKind from '../CompletionKind/CompletionKind.ts'

export const convertTs7CompletionItemKind = (kind: CompletionItemKind | undefined): number => {
  switch (kind) {
    case CompletionItemKind.Class:
      return CompletionKind.Class
    case CompletionItemKind.Constant:
      return CompletionKind.Constant
    case CompletionItemKind.Constructor:
    case CompletionItemKind.Function:
    case CompletionItemKind.Method:
      return CompletionKind.Function
    case CompletionItemKind.Enum:
      return CompletionKind.Enum
    case CompletionItemKind.EnumMember:
      return CompletionKind.EnumMember
    case CompletionItemKind.Field:
    case CompletionItemKind.Property:
      return CompletionKind.Field
    case CompletionItemKind.Folder:
      return CompletionKind.Folder
    case CompletionItemKind.Interface:
      return CompletionKind.Interface
    case CompletionItemKind.Keyword:
      return CompletionKind.Keyword
    case CompletionItemKind.Module:
      return CompletionKind.Module
    case CompletionItemKind.Struct:
      return CompletionKind.Struct
    case CompletionItemKind.TypeParameter:
    case CompletionItemKind.Value:
      return CompletionKind.Value
    case CompletionItemKind.Variable:
      return CompletionKind.Variable
    default:
      // This also keeps the generic icon for files until the editor renders File items with an icon.
      return CompletionKind.Unknown
  }
}
