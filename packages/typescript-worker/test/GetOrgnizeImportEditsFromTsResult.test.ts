import { expect, test } from '@jest/globals'
import type * as TypeScriptProtocol from '../src/parts/TypeScriptProtocol/TypeScriptProtocol.ts'
import * as GetOrganizeImportEditsFromTsResult from '../src/parts/GetOrganizeImportEditsFromTsResult/GetOrgnizeImportEditsFromTsResult.ts'

test('getEditsFromTsResult', async () => {
  const Position = {
    getOffset() {
      return 0
    },
  }
  const textDocument = {
    uri: '',
  }
  const tsResult: TypeScriptProtocol.OrganizeImportsResponse['body'] = [
    {
      fileName: '/test/index.ts',
      textChanges: [
        {
          end: {
            line: 1,
            offset: 1,
          },
          newText: 'abc',
          start: {
            line: 1,
            offset: 1,
          },
        },
      ],
    },
  ]
  expect(await GetOrganizeImportEditsFromTsResult.getEditsFromTsResult(Position, textDocument, tsResult)).toStrictEqual([
    {
      endOffset: 0,
      inserted: 'abc',
      startOffset: 0,
    },
  ])
})
