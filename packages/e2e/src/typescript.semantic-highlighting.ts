import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.semantic-highlighting'

// Semantic highlighting does not yet give calls to imported functions the Function token class
export const skip = true

export const test: Test = async ({ expect, FileSystem, Locator, Main, Workspace }) => {
  // arrange
  const fixtureUrl = import.meta.resolve('../fixtures/semantic-highlighting')
  const workspaceUrl = await FileSystem.loadFixture(fixtureUrl)
  await Workspace.setUri(workspaceUrl)

  // act
  await Main.openUri(`${workspaceUrl}/src/test.js`)

  // assert
  // eslint-disable-next-line e2e/no-nth-css-pseudo -- Locator(...).nth(2).locator(...) drops the row index in the test API
  const tokenAdd = Locator('.EditorRow:nth-child(3) .Token').nth(0)
  await expect(tokenAdd).toHaveText('add')
  await expect(tokenAdd).toHaveClass('Token Function')
}
