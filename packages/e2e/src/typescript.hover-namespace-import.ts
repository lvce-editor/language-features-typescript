import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.hover-namespace-import'

export const test: Test = async ({ Command, Editor, expect, FileSystem, Locator, Main, Settings, Workspace }) => {
  // arrange
  const root = await FileSystem.getTmpDir({ scheme: 'file' })
  const uri = `${root}/src/main.ts`
  const functions = `${root}/src/Functions.ts`
  const line = 'export const listener: { name: 8 } = { name: Functions.HandleInputBlur }'
  const text = `import * as Functions from './Functions.ts'\n\n${line}\n`
  const writeFunctionsExternally = (content: string) =>
    Command.execute('WebView.compatSharedProcessInvoke', 'FileSystemDisk.writeFile', functions, content)
  const externalRename = (from: string, to: string) => Command.execute('WebView.compatSharedProcessInvoke', 'FileSystemDisk.rename', from, to)
  await FileSystem.writeFile(
    `${root}/tsconfig.json`,
    JSON.stringify({
      compilerOptions: {
        allowImportingTsExtensions: true,
        lib: ['esnext'],
        module: 'nodenext',
        noEmit: true,
        strict: true,
        types: [],
      },
      include: ['src'],
    }),
  )
  await FileSystem.mkdir(`${root}/src`)
  await FileSystem.writeFile(functions, '/** Blur handler. */\nexport const HandleInputBlur = 8\n')
  await FileSystem.writeFile(uri, text)
  await Settings.update({ 'editor.diagnostics': false })
  await Workspace.setUri(root)
  await Main.openUri(uri)
  const hover = Locator('.EditorHover')
  const openHover = async () => {
    await Main.openUri(uri)
    await Editor.setCursor(2, line.indexOf('HandleInputBlur') + 3)
    await Editor.openHover()
  }
  const diagnostics = async (expected: number) => {
    const deadline = Date.now() + 10_000
    let result: any
    do {
      result = await Command.executeExtensionCommand('typescript.showPerformanceTrace', { text, uri })
    } while (!result.error && result.diagnostics?.count !== expected && Date.now() < deadline)
    if (result.error || result.diagnostics?.count !== expected) {
      throw new Error(`Expected ${expected} diagnostics: ${JSON.stringify(result)}`)
    }
  }

  // act
  await openHover()

  // assert
  await expect(hover).toContainText('const HandleInputBlur: 8')
  await expect(hover).toContainText('Blur handler.')
  await openHover()
  await expect(hover).toContainText('const HandleInputBlur: 8')
  const statistics = (await Command.executeExtensionCommand('typescript.getProjectCacheStatistics')) as any
  // Synchronous transports reuse the project instead of reloading it for each request.
  if (statistics.crossOriginIsolated && (!statistics.watchActive || (statistics.snapshots?.derived ?? 0) <= 0)) {
    throw new Error(`Expected a reused TypeScript project: ${JSON.stringify(statistics)}`)
  }

  // Reused projects still observe files changed, removed and restored outside the editor.
  await writeFunctionsExternally('export const HandleInputBlur = 9\n')
  await diagnostics(1)
  await openHover()
  await expect(hover).toContainText('const HandleInputBlur: 9')
  await externalRename(functions, `${root}/src/Renamed.ts`)
  await diagnostics(1)
  await externalRename(`${root}/src/Renamed.ts`, functions)
  await writeFunctionsExternally('export const HandleInputBlur = 8\n')
  await diagnostics(0)
}
