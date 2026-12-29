import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.file-rename-updates-imports'

export const test: Test = async ({ Editor, expect, Explorer, FileSystem, Locator, Main, Workspace }) => {
  const workspace = await FileSystem.getTmpDir()
  await FileSystem.setFiles([
    { content: '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler"},"include":["*.ts"]}', uri: `${workspace}/tsconfig.json` },
    { content: 'export const value = 42\n', uri: `${workspace}/a.ts` },
    { content: "import { value } from './a.ts'\nconsole.log(value)\n", uri: `${workspace}/closed.ts` },
    { content: "import { value } from './a.ts'\nconsole.log(value)\n", uri: `${workspace}/dirty.ts` },
    { content: "import { value } from './a.ts'\nconsole.log(value)\n", uri: `${workspace}/open.ts` },
  ])
  await Workspace.setUri(workspace)
  await Main.openUri(`${workspace}/open.ts`)
  await Main.openUri(`${workspace}/dirty.ts`)
  await Editor.setCursor(0, 0)
  await Editor.type('const unsaved = 1;')

  await Explorer.focusIndex(0)
  await Explorer.renameDirent()
  await Explorer.updateEditingValue('renamed.ts')
  await Explorer.acceptEdit()

  // Files that are not open are updated on disk.
  await FileSystem.shouldHaveFile(`${workspace}/closed.ts`, "import { value } from './renamed.ts'\nconsole.log(value)\n")
  // Open editors are updated, and saved only when they had no unsaved changes.
  await Editor.shouldHaveText("const unsaved = 1;import { value } from './renamed.ts'\nconsole.log(value)\n")
  await FileSystem.shouldHaveFile(`${workspace}/dirty.ts`, "import { value } from './a.ts'\nconsole.log(value)\n")
  await FileSystem.shouldHaveFile(`${workspace}/open.ts`, "import { value } from './renamed.ts'\nconsole.log(value)\n")
  await Main.selectTab(0, 0)
  await Editor.shouldHaveText("import { value } from './renamed.ts'\nconsole.log(value)\n")
  const modifiedTabs = Locator('.MainTabModified')
  await expect(modifiedTabs).toHaveCount(1)
}
