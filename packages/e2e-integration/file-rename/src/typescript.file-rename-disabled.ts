import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.file-rename-disabled'

export const test: Test = async ({ Editor, Explorer, FileSystem, Main, Settings, Workspace }) => {
  const workspace = await FileSystem.getTmpDir()
  const text = "import { value } from './a.ts'\nconsole.log(value)\n"
  await FileSystem.setFiles([
    { content: 'export const value = 42\n', uri: `${workspace}/a.ts` },
    { content: text, uri: `${workspace}/main.ts` },
  ])
  await Workspace.setUri(workspace)
  await Settings.update({ 'typescript.updateImportsOnFileMove.enabled': false })
  await Main.openUri(`${workspace}/main.ts`)

  await Explorer.focusIndex(0)
  await Explorer.renameDirent()
  await Explorer.updateEditingValue('b.ts')
  await Explorer.acceptEdit()

  await FileSystem.shouldHaveFile(`${workspace}/b.ts`, 'export const value = 42\n')
  await FileSystem.shouldHaveFile(`${workspace}/main.ts`, text)
  await Editor.shouldHaveText(text)
}
