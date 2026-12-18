import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.toggle-block-comment-jsx'

// toggleBlockComment inserts a plain /* */ comment inside JSX children instead of a {/* */} expression comment
export const skip = 1

export const test: Test = async ({ Editor, FileSystem, Main, Workspace }) => {
  // arrange
  const fixtureUrl = import.meta.resolve('../fixtures/toggle-block-comment-jsx')
  const workspaceUrl = await FileSystem.loadFixture(fixtureUrl)
  await Workspace.setUri(workspaceUrl)
  await Main.openUri(`${workspaceUrl}/src/test.tsx`)
  await Editor.setSelections([3, 15, 3, 15])

  // act
  await Editor.toggleBlockComment()

  // TODO could be improved a bit
  // assert
  await Editor.shouldHaveText(`export function Component() {
  return (
    <div>
      {/*<div>test</div>
    </div>              */}
  )
}
`)
}
