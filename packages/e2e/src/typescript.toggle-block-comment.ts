import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.toggle-block-comment'

export const test: Test = async ({ Editor, FileSystem, Main, Workspace }) => {
  // arrange
  const fixtureUrl = import.meta.resolve('../fixtures/toggle-block-comment')
  const workspaceUrl = await FileSystem.loadFixture(fixtureUrl)
  await Workspace.setUri(workspaceUrl)
  await Main.openUri(`${workspaceUrl}/src/test.ts`)

  await Editor.setSelections([1, 2, 1, 31])

  // act
  await Editor.toggleBlockComment()

  // assert
  await Editor.shouldHaveText(`function example() {
  /*const message = 'Hello World'*/
  return message
}
`)
  await Editor.toggleBlockComment()
  await Editor.shouldHaveText(`function example() {
  const message = 'Hello World'
  return message
}
`)
}
