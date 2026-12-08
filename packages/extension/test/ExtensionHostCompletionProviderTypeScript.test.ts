import { beforeEach, expect, jest, test } from '@jest/globals'

const getPreference = jest.fn<(key: string) => Promise<unknown>>()
const invokeWorker = jest.fn<(method: string, ...args: unknown[]) => Promise<unknown>>()

jest.unstable_mockModule('@lvce-editor/api', () => ({ getPreference }))
jest.unstable_mockModule('../src/parts/TypeScriptWorker/TypeScriptWorker.ts', () => ({
  getInstance: async () => ({ invoke: invokeWorker }),
}))

const textDocument = { languageId: 'typescript', text: 'export const value = model', uri: 'file:///a.ts', version: 1 }
const completionItem = { label: 'model' }

beforeEach(() => {
  jest.resetModules()
  jest.clearAllMocks()
  invokeWorker.mockResolvedValue({ snippet: 'model' })
})

test.each([
  [undefined, true],
  [true, true],
  [false, false],
])('resolveCompletionItem passes autoImport for preference %p as %p', async (value, expected) => {
  getPreference.mockResolvedValue(value)
  const { resolveCompletionItem } =
    await import('../src/parts/ExtensionHost/ExtensionHostCompletionProviderTypeScript.ts')
  await resolveCompletionItem(textDocument, 25, 'model', completionItem)
  expect(getPreference).toHaveBeenCalledWith('typescript.completionAutoImport')
  expect(invokeWorker).toHaveBeenCalledWith(
    'Completion.resolveCompletion',
    textDocument,
    25,
    'model',
    completionItem,
    expected,
  )
})

test('resolveCompletionItem keeps auto-import when the preference cannot be read', async () => {
  getPreference.mockRejectedValue(new Error('Unknown preference'))
  const { resolveCompletionItem } =
    await import('../src/parts/ExtensionHost/ExtensionHostCompletionProviderTypeScript.ts')
  await resolveCompletionItem(textDocument, 25, 'model', completionItem)
  expect(invokeWorker.mock.calls[0]?.[5]).toBe(true)
})
