import { CompletionItemKind } from 'typescript7/sync'
import * as CompletionKind from '../CompletionKind/CompletionKind.ts'

export const convertTs7CompletionItemKind = (kind: CompletionItemKind | undefined): number => {
  switch (kind) {
    case CompletionItemKind.Class:
    case CompletionItemKind.Enum:
    case CompletionItemKind.EnumMember:
    case CompletionItemKind.Interface:
    case CompletionItemKind.Module:
    case CompletionItemKind.Struct:
    case CompletionItemKind.TypeParameter:
    case CompletionItemKind.Value:
      return CompletionKind.Value
    case CompletionItemKind.Constant:
    case CompletionItemKind.Variable:
      return CompletionKind.Variable
    case CompletionItemKind.Constructor:
    case CompletionItemKind.Function:
    case CompletionItemKind.Method:
      return CompletionKind.Function
    case CompletionItemKind.Field:
    case CompletionItemKind.Property:
      return CompletionKind.Field
    case CompletionItemKind.Folder:
      return CompletionKind.Folder
    case CompletionItemKind.Keyword:
      return CompletionKind.Keyword
    default:
      // This also keeps the generic icon for files until the editor renders File items with an icon.
      return CompletionKind.Unknown
  }
}
