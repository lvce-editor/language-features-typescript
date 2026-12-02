import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.file-references'

export const test: Test = async ({ Command, ContextMenu, expect, FileSystem, Locator, Main, Workspace }) => {
  const workspace = await FileSystem.getTmpDir()
  await FileSystem.writeFile(
    `${workspace}/tsconfig.json`,
    '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler"},"include":["*.ts"]}',
  )
  const target = `${workspace}/target.ts`
  const consumer = `${workspace}/consumer.ts`
  const importLine = 'import { target } from "./target.ts"'
  await FileSystem.writeFile(target, 'export const target = 42')
  await FileSystem.writeFile(consumer, `${importLine}\nconsole.log(target)\n`)
  await Workspace.setUri(workspace)
  await Main.openUri(target)
  await Main.openUri(consumer)

  await Command.execute('Layout.hideSideBar')
  await Command.execute('Main.handleTabContextMenu', 2, 0, 0, '0', '0')
  await ContextMenu.selectItem('Find File References')
  const locations = Locator('.Locations')
  await expect(locations.locator('.LocationsMessage')).toHaveText('1 result in 1 file')
  await expect(locations.locator('.TreeItem').nth(0)).toHaveText('consumer.ts')
  await expect(locations.locator('.TreeItem').nth(1)).toHaveText(importLine)

  await Command.execute('Main.handleTabContextMenu', 2, 0, 0, '0', '1')
  await ContextMenu.selectItem('Find File References')
  await expect(locations.locator('.LocationsMessage')).toHaveText('No Results')
}
