import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.toggle-line-comment'

export const test: Test = async ({ Editor, FileSystem, Main, Workspace }) => {
  // arrange
  const fixtureUrl = import.meta.resolve('../fixtures/toggle-line-comment')
  const workspaceUrl = await FileSystem.loadFixture(fixtureUrl)
  await Workspace.setUri(workspaceUrl)
  await Main.openUri(`${workspaceUrl}/src/test.ts`)
  await Editor.setCursor(0, 3)

  // act
  await Editor.toggleLineComment()

  // assert
  await Editor.shouldHaveText('// let x = 1\n')
}
