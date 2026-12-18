import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.diagnostics-monorepo-node-modules'

export const test: Test = async ({ Command, Editor, expect, FileSystem, Locator, Main, Settings, Workspace }) => {
  // arrange
  const fixtureUrl = import.meta.resolve('../fixtures/diagnostics-monorepo-node-modules')
  const workspaceUrl = await FileSystem.loadFixture(fixtureUrl)
  await Workspace.setUri(workspaceUrl)
  await Settings.update({ 'editor.diagnostics': true })

  // act
  const uri = `${workspaceUrl}/packages/build/src/build.ts`
  await Main.openUri(uri)
  await Command.execute('Editor.waitForDiagnostics')

  // assert
  const expectedDiagnostics = [
    {
      code: 2322,
      columnIndex: 4,
      endColumnIndex: 5,
      endRowIndex: 2,
      message: "Type 'number' is not assignable to type 'string'.",
      rowIndex: 2,
      source: 'ts',
      type: 'error',
      uri,
    },
  ] as const
  const diagnosticElements = Locator('.Diagnostic')
  await expect(diagnosticElements).toHaveCount(expectedDiagnostics.length)
  await Editor.shouldHaveDiagnostics(expectedDiagnostics)
}
