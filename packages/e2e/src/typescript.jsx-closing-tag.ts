import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.jsx-closing-tag'

// The test API has no Editor.typeWithAutoClosingTag command yet
export const skip = true

export const test: Test = async ({ Editor, FileSystem, Main, Workspace }) => {
  // arrange
  const fixtureUrl = import.meta.resolve('../fixtures/jsx-closing-tag')
  const workspaceUrl = await FileSystem.loadFixture(fixtureUrl)
  await Workspace.setUri(workspaceUrl)
  await Main.openUri(`${workspaceUrl}/src/button.tsx`)
  await Editor.setCursor(1, 13)

  // act
  // @ts-expect-error -- typeWithAutoClosingTag is not part of the test API yet
  await Editor.typeWithAutoClosingTag('>')

  // assert
  await Editor.shouldHaveText(`const button = () => {
  return <div></div>
}
`)
}
