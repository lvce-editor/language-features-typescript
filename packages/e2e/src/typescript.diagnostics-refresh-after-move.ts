import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.diagnostics-refresh-after-move'

export const test: Test = async ({ Command, expect, FileSystem, Locator, Main, Settings, Workspace }) => {
  const root = await FileSystem.getTmpDir({ scheme: 'file' })
  const uri = `${root}/main.ts`
  // Changes on disk, for example by git or a terminal command.
  const invokeDisk = (method: string, ...args: readonly string[]) =>
    Command.execute('WebView.compatSharedProcessInvoke', `FileSystemDisk.${method}`, ...args)
  await invokeDisk('writeFile', `${root}/tsconfig.json`, '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler","types":[]}}')
  await invokeDisk('writeFile', `${root}/value.ts`, 'export const value = 1\n')
  await invokeDisk('writeFile', uri, "import { value } from './lib/value'\nexport const result: number = value\n")
  await invokeDisk('mkdir', `${root}/lib`)
  await Settings.update({ 'editor.diagnostics': true, 'files.workspaceWatcher.enabled': false })
  await Workspace.setUri(root)
  await Main.openUri(uri)
  await Command.execute('Editor.waitForDiagnostics')
  const errors = Locator('.Editor .DiagnosticError')
  await expect(errors).toHaveCount(1)

  // A file that is moved into place resolves the import.
  await invokeDisk('rename', `${root}/value.ts`, `${root}/lib/value.ts`)
  await expect(errors).toHaveCount(0)

  // Moving its folder away breaks the import again.
  await invokeDisk('rename', `${root}/lib`, `${root}/other`)
  await expect(errors).toHaveCount(1)
}
