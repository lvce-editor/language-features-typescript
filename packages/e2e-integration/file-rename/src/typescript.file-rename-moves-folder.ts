import type { Test } from '@lvce-editor/test-with-playwright'

export const name = 'typescript.file-rename-moves-folder'

export const test: Test = async ({ Explorer, FileSystem, Workspace }) => {
  const workspace = await FileSystem.getTmpDir()
  await FileSystem.mkdir(`${workspace}/destination`)
  await FileSystem.mkdir(`${workspace}/lib`)
  await FileSystem.setFiles([
    { content: '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler"},"include":["**/*.ts"]}', uri: `${workspace}/tsconfig.json` },
    { content: "import { value } from '../value.ts'\nexport * from './inner.ts'\nconsole.log(value)\n", uri: `${workspace}/lib/index.ts` },
    { content: 'export const inner = 1\n', uri: `${workspace}/lib/inner.ts` },
    {
      content: "import { inner } from './lib/inner.ts'\nimport { value } from './value.ts'\nconsole.log(inner, value)\n",
      uri: `${workspace}/main.ts`,
    },
    { content: 'export const value = 1\n', uri: `${workspace}/value.ts` },
  ])
  await Workspace.setUri(workspace)

  await Explorer.handleDropIndex([], [`${workspace}/lib`], 0)

  const moved = `${workspace}/destination/lib`
  await FileSystem.shouldHaveFile(`${moved}/index.ts`, "import { value } from '../../value.ts'\nexport * from './inner.ts'\nconsole.log(value)\n")
  await FileSystem.shouldHaveFile(
    `${workspace}/main.ts`,
    "import { inner } from './destination/lib/inner.ts'\nimport { value } from './value.ts'\nconsole.log(inner, value)\n",
  )
  await FileSystem.shouldHaveFile(`${moved}/inner.ts`, 'export const inner = 1\n')
}
