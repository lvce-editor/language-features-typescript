import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.file-rename-refreshes-diagnostics'

export const test: Test = async ({ Command, Editor, expect, Explorer, FileSystem, Locator, Main, Panel, Problems, Settings, Workspace }) => {
  const workspace = await FileSystem.getTmpDir()
  await FileSystem.mkdir(`${workspace}/CommandMap`)
  await FileSystem.setFiles([
    {
      content:
        '{"compilerOptions":{"allowImportingTsExtensions":true,"noEmit":true,"module":"esnext","moduleResolution":"bundler"},"include":["**/*.ts"]}',
      uri: `${workspace}/tsconfig.json`,
    },
    { content: 'export const commandMap = {}\n', uri: `${workspace}/CommandMap.ts` },
    { content: "import { commandMap } from './CommandMap/CommandMap.ts'\nconsole.log(commandMap)\n", uri: `${workspace}/Main.ts` },
  ])
  await Workspace.setUri(workspace)
  // The import is wrong on purpose, so only the diagnostics may change.
  await Settings.update({ 'editor.diagnostics': true, 'typescript.updateImportsOnFileMove.enabled': false })
  await Main.openUri(`${workspace}/CommandMap.ts`)
  await Main.openUri(`${workspace}/Main.ts`)
  await Command.execute('Editor.waitForDiagnostics')
  const errors = Locator('.Editor .DiagnosticError')
  const problems = Locator('.Problem:not([aria-level="3"])')
  await Panel.open('Problems')
  await Problems.show()
  await expect(errors).toHaveCount(1)
  await expect(problems).toHaveCount(2)

  // Moving the file into place resolves the import.
  await Explorer.handleDropIndex([], [`${workspace}/CommandMap.ts`], 0)
  await expect(errors).toHaveCount(0)
  await expect(problems).toHaveCount(0)

  // Renaming it again breaks the import.
  await Explorer.focusIndex(1)
  await Explorer.renameDirent()
  await Explorer.updateEditingValue('Commands.ts')
  await Explorer.acceptEdit()
  await expect(errors).toHaveCount(1)
  await expect(problems).toHaveCount(2)

  // The renamed file was open in the background and keeps its own content.
  await Main.selectTab(0, 0)
  await Editor.shouldHaveText('export const commandMap = {}\n')
}
