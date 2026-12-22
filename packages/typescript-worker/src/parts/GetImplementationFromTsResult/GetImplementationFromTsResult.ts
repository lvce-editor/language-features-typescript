import type { ImplementationResponse } from '../TypeScriptProtocol/TypeScriptProtocol.ts'
import * as Position from '../Position/Position.ts'
import * as Rpc from '../Rpc/Rpc.ts'

export const getImplementationsFromTsResult = async (tsResult: ImplementationResponse['body']) => {
  if (!tsResult) {
    return []
  }
  const implementations: any[] = []
  const files = await Promise.all(tsResult.map((span) => Rpc.invoke('FileSystem.readFile', span.file)))
  for (const [index, span] of tsResult.entries()) {
    // TODO handle error when readfile sync fails
    // TODO this is very inefficient, especially for large files / many implementations
    const file = files[index]
    const lines = file.split('\n')
    const line = lines[Position.getRowIndex(span.start)]
    implementations.push({
      endOffset: 0,
      // @ts-ignore
      lineText: line,
      startOffset: 0,
      uri: span.file,
    })
  }
  return implementations
}
