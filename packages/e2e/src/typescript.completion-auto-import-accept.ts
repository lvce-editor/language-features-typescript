import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.completion-auto-import-accept'

// TODO enable once the editor ships a completion worker that applies additional edits
export const skip = 1

export const test: Test = async ({ Editor, expect, FileSystem, KeyBoard, Locator, Main, Workspace }) => {
  // arrange
  const fixtureUrl = import.meta.resolve('../fixtures/completion-auto-import-accept')
  const workspaceUrl = await FileSystem.loadFixture(fixtureUrl)
  await Workspace.setPath(workspaceUrl)
  await Main.openUri(`${workspaceUrl}/src/test.ts`)
  await Editor.setCursor(2, 29)
  await Editor.openCompletion()
  const completions = Locator('#Completions')
  await expect(completions).toBeVisible()
  const firstCompletionItem = completions.locator('.EditorCompletionItem').nth(0)
  await expect(firstCompletionItem).toHaveText('initializeCacheWorker')

  // act
  await KeyBoard.press('Enter')

  // assert
  await expect(completions).toBeHidden()
  await Editor.shouldHaveText(
    "import { b } from './b.ts'\nimport { initializeCacheWorker } from './CacheWorker.ts';\n\nexport const x = initializeCacheWorker()\n",
  )
  await Editor.shouldHaveSelections(new Uint32Array([3, 40, 3, 40]))
}
