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
  // Class completions use SymbolClass once the editor ships that icon; older editors fall back to SymbolDefault.
  // Either way the icon must be a masked symbol, never the unmasked SymbolNone square.
  const maskedIcon = item.locator('.ColoredMaskIcon.SymbolClass, .ColoredMaskIcon.SymbolDefault')
  await expect(maskedIcon).toBeVisible()
}
