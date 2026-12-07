import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.diagnostics-install-dependencies-problems-action'

// Requires a server whose problems view renders diagnostic actions (lvce-editor/problems-view#362).
export const skip = 1

export const test: Test = async ({ Command, expect, FileSystem, Locator, Main, Panel, Settings, Workspace }) => {
  const root = await FileSystem.getTmpDir({ scheme: 'file' })
  const uri = `${root}/src/main.ts`
  const write = (path: string, content: string) =>
    Command.execute('WebView.compatSharedProcessInvoke', 'FileSystemDisk.writeFile', path, content)
  await Command.execute('WebView.compatSharedProcessInvoke', 'FileSystemDisk.mkdir', `${root}/src`)
  await Command.execute('WebView.compatSharedProcessInvoke', 'FileSystemDisk.mkdir', `${root}/vendor/left-pad`)
  // A linked local package lets npm ci install dependencies without network access.
  await write(
    `${root}/vendor/left-pad/package.json`,
    JSON.stringify({ name: 'left-pad', types: 'index.d.ts', version: '1.0.0' }),
  )
  await write(`${root}/vendor/left-pad/index.d.ts`, 'export default function leftPad(value: string): string\n')
  await write(
    `${root}/package.json`,
    JSON.stringify({ dependencies: { 'left-pad': 'file:vendor/left-pad' }, name: 'demo', version: '1.0.0' }),
  )
  await write(
    `${root}/package-lock.json`,
    JSON.stringify({
      lockfileVersion: 3,
      name: 'demo',
      packages: {
        '': { dependencies: { 'left-pad': 'file:vendor/left-pad' }, name: 'demo', version: '1.0.0' },
        'node_modules/left-pad': { link: true, resolved: 'vendor/left-pad' },
        'vendor/left-pad': { version: '1.0.0' },
      },
      requires: true,
      version: '1.0.0',
    }),
  )
  await write(`${root}/tsconfig.json`, JSON.stringify({ compilerOptions: { module: 'NodeNext', strict: true } }))
  await write(uri, "import leftPad from 'left-pad'\nexport const value = leftPad('a')\n")
  await Settings.update({ 'editor.diagnostics': true, 'files.workspaceWatcher.enabled': false })
  await Workspace.setUri(root)
  await Main.openUri(uri)
  await Command.execute('Editor.waitForDiagnostics')
  const errors = Locator('.Editor .DiagnosticError')
  await expect(errors).toHaveCount(1)
  await Panel.openProblems()
  const action = Locator('.Problem .ProblemAction')
  await expect(action).toHaveText('Install Dependencies')

  // act
  // eslint-disable-next-line e2e/no-direct-click, @typescript-eslint/no-deprecated -- Diagnostic actions are buttons inside problem rows.
  await action.click()

  // assert
  // npm can start slowly on macOS runners; wait for the installed package before checking the exit status.
  const installedPackage = `${root}/node_modules/left-pad/package.json`
  const deadline = Date.now() + 25_000
  while (true) {
    try {
      await Command.execute('WebView.compatSharedProcessInvoke', 'FileSystemDisk.readFile', installedPackage)
      break
    } catch (error) {
      if (Date.now() > deadline) {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  const terminal = Locator('.Terminal')
  await expect(terminal).toContainText('Process exited with code 0')
  // Refresh explicitly: this checks the installed package, not dependency watcher timing.
  await Command.execute('GetActiveEditor.updateAllDiagnostics')
  await expect(errors).toHaveCount(0)
  await expect(action).toHaveCount(0)
}
