import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.completion-type-icon'

export const test: Test = async ({ Editor, expect, FileSystem, Locator, Main, Workspace }) => {
  const workspace = await FileSystem.getTmpDir()
  const uri = `${workspace}/test.ts`
  const text = 'const texture: GPUTextureViewDim'
  await FileSystem.writeFile(uri, text)
  await Workspace.setUri(workspace)
  await Main.openUri(uri)
  await Editor.setCursor(0, text.length)
  await Editor.openCompletion()

  const item = Locator('#Completions .EditorCompletionItem', { hasText: 'GPUTextureViewDimension' })
  const valueIcon = item.locator('.ColoredMaskIcon.SymbolValue')
  await expect(valueIcon).toBeVisible()
}
