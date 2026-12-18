import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.diagnostics-multiple'

export const test: Test = async ({ Command, Editor, expect, FileSystem, Locator, Main, Settings, Workspace }) => {
  // arrange
  const fixtureUrl = import.meta.resolve('../fixtures/diagnostics')
  const workspaceUrl = await FileSystem.loadFixture(fixtureUrl)
  await Workspace.setUri(workspaceUrl)
  await Settings.update({ 'editor.diagnostics': true })

  // act
  await Main.openUri(`${workspaceUrl}/src/multiple.ts`)
  await Command.execute('Editor.waitForDiagnostics')

  // assert
  const expectedDiagnostics = [
    {
      code: 2322,
      columnIndex: 13,
      endColumnIndex: 18,
      endRowIndex: 1,
      message: "Type 'string' is not assignable to type 'number'.",
      rowIndex: 1,
      source: 'ts',
      type: 'error',
      uri: `${workspaceUrl}/src/multiple.ts`,
    },
    {
      code: 2304,
      columnIndex: 21,
      endColumnIndex: 32,
      endRowIndex: 2,
      message: "Cannot find name 'missingName'.",
      rowIndex: 2,
      source: 'ts',
      type: 'error',
      uri: `${workspaceUrl}/src/multiple.ts`,
    },
  ] as const
  const diagnosticElements = Locator('.Diagnostic')
  await expect(diagnosticElements).toHaveCount(expectedDiagnostics.length)
  await Editor.shouldHaveDiagnostics(expectedDiagnostics)
}
