import { beforeEach, expect, jest, test } from '@jest/globals'

const getPreference = jest.fn<(key: string) => Promise<unknown>>()
const readDirWithFileTypes = jest.fn<(uri: string) => Promise<readonly { readonly name: string; readonly type: number }[]>>()
const invoke = jest.fn<(method: string, ...args: readonly unknown[]) => Promise<unknown>>()
const getInstance = jest.fn(async () => ({ invoke }))

jest.unstable_mockModule('@lvce-editor/api', () => ({ getPreference, readDirWithFileTypes }))
jest.unstable_mockModule('../src/parts/TypeScriptWorker/TypeScriptWorker.ts', () => ({ getInstance }))

const { includesEditedFile, provideFileRenameEdits } = await import('../src/parts/FileRename/FileRename.ts')

const edits = [{ edits: [{ deleted: 3, inserted: './b', offset: 15 }], uri: 'file:///workspace/main.ts' }]
const file = { isFolder: false, newUri: 'file:///workspace/b.ts', oldUri: 'file:///workspace/a.ts' }
const folder = { isFolder: true, newUri: 'file:///workspace/core', oldUri: 'file:///workspace/lib' }

beforeEach(() => {
  jest.resetAllMocks()
  getInstance.mockResolvedValue({ invoke })
  invoke.mockResolvedValue(edits)
})

test('passes the renamed files and open sources to the worker', async () => {
  const main = { text: "import './a'", uri: 'file:///workspace/main.ts' }
  const readme = { text: '# readme', uri: 'file:///workspace/readme.md' }
  await expect(provideFileRenameEdits([file], [{ ...main, modified: true } as typeof main, readme])).resolves.toStrictEqual(edits)
  expect(getPreference).toHaveBeenCalledWith('typescript.updateImportsOnFileMove.enabled')
  expect(invoke).toHaveBeenCalledWith('FileRename.getEdits', [file], [main])
})

test('returns no edits and launches no worker when the setting is disabled', async () => {
  getPreference.mockResolvedValue(false)
  await expect(provideFileRenameEdits([file, folder], [])).resolves.toStrictEqual([])
  expect(getInstance).not.toHaveBeenCalled()
  expect(readDirWithFileTypes).not.toHaveBeenCalled()
})

test('stays enabled when the preference cannot be read', async () => {
  getPreference.mockRejectedValue(new Error('command not found'))
  await expect(provideFileRenameEdits([file], [])).resolves.toStrictEqual(edits)
})

test('ignores files that are not sources before or after the rename', async () => {
  const text = { isFolder: false, newUri: 'file:///workspace/b.md', oldUri: 'file:///workspace/a.md' }
  const disabled = { isFolder: false, newUri: 'file:///workspace/a.ts.bak', oldUri: 'file:///workspace/a.ts' }
  await expect(provideFileRenameEdits([text, disabled], [])).resolves.toStrictEqual([])
  expect(getInstance).not.toHaveBeenCalled()
})

test('launches the worker for a folder only when it contains sources outside of dependencies', async () => {
  const directories: Record<string, readonly { readonly name: string; readonly type: number }[]> = {
    'file:///workspace/lib': [
      { name: 'node_modules', type: 3 },
      { name: 'my docs', type: 3 },
    ],
    'file:///workspace/lib/my%20docs': [{ name: 'readme.md', type: 7 }],
  }
  readDirWithFileTypes.mockImplementation(async (uri) => directories[uri])
  await expect(provideFileRenameEdits([folder], [])).resolves.toStrictEqual([])
  expect(getInstance).not.toHaveBeenCalled()

  directories['file:///workspace/lib/my%20docs'] = [{ name: 'example.mts', type: 7 }]
  await expect(provideFileRenameEdits([folder], [])).resolves.toStrictEqual(edits)
})

test('remembers the edited files of the latest rename until they are written', async () => {
  await provideFileRenameEdits([file], [])
  expect(includesEditedFile(['file:///workspace/other.ts'])).toBe(false)
  expect(includesEditedFile(['file:///workspace/other.ts', 'file:///workspace/main.ts'])).toBe(true)
  expect(includesEditedFile(['file:///workspace/main.ts'])).toBe(false)
})
