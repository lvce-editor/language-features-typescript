import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.definition-package-exports'

export const test: Test = async ({ Editor, expect, FileSystem, Locator, Main, Workspace }) => {
  const workspace = await FileSystem.loadFixture(import.meta.resolve('../fixtures/definition-package-exports'))
  await Workspace.setUri(workspace)
  const activeTab = Locator('.MainTab[aria-selected="true"]')

  for (const file of ['eslint.config.js', 'main.ts']) {
    await Main.openUri(`${workspace}/${file}`)
    await Editor.setCursor(0, 34)
    await Editor.goToDefinition()
    await expect(activeTab).toHaveText('config-api.d.ts')
  }
}
