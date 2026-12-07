import { afterEach, beforeEach, expect, jest, test } from '@jest/globals'
import * as InstallDependencies from '../src/parts/InstallDependencies/InstallDependencies.ts'

const original = { ...InstallDependencies.state }
const existingUris = new Set<string>()
const runInTerminal = jest.fn<typeof InstallDependencies.state.runInTerminal>(async () => {})

beforeEach(() => {
  existingUris.clear()
  runInTerminal.mockClear()
  InstallDependencies.state.exists = async (uri: string) => existingUris.has(uri)
  InstallDependencies.state.getWorkspaceUri = async () => '/workspace'
  InstallDependencies.state.runInTerminal = runInTerminal
})

afterEach(() => {
  Object.assign(InstallDependencies.state, original)
})

const missingModule = {
  code: 2307,
  message: "Cannot find module 'left-pad' or its corresponding type declarations.",
  type: 'error',
}

const missingDeclaration = {
  code: 7016,
  message:
    "Could not find a declaration file for module '@lvce-editor/server/bin/server.js'. '/workspace/node_modules/@lvce-editor/server/bin/server.js' implicitly has an 'any' type.",
  type: 'error',
}

const action = (packageRoot: string): unknown => ({
  args: [packageRoot],
  command: 'typescript.installDependencies',
  label: 'Install Dependencies',
})

test('offers npm ci when the package has a lockfile but no node_modules', async () => {
  existingUris.add('/workspace/package-lock.json')
  const diagnostics = await InstallDependencies.addInstallDependenciesActions('/workspace/src/index.ts', [
    missingModule,
    missingDeclaration,
  ])
  expect(diagnostics).toEqual([
    { ...missingModule, actions: [action('/workspace')] },
    { ...missingDeclaration, actions: [action('/workspace')] },
  ])
})

test('uses the nearest lockfile directory', async () => {
  existingUris.add('/workspace/package-lock.json')
  existingUris.add('/workspace/packages/server/package-lock.json')
  const diagnostics = await InstallDependencies.addInstallDependenciesActions(
    '/workspace/packages/server/src/server.js',
    [missingDeclaration],
  )
  expect(diagnostics).toEqual([{ ...missingDeclaration, actions: [action('/workspace/packages/server')] }])
})

test('supports file uris', async () => {
  existingUris.add('file:///workspace/package-lock.json')
  const diagnostics = await InstallDependencies.addInstallDependenciesActions('file:///workspace/src/index.ts', [
    missingModule,
  ])
  expect(diagnostics).toEqual([{ ...missingModule, actions: [action('file:///workspace')] }])
})

test('does not offer an action when node_modules exists', async () => {
  existingUris.add('/workspace/package-lock.json')
  existingUris.add('/workspace/node_modules')
  const diagnostics = [missingModule]
  expect(await InstallDependencies.addInstallDependenciesActions('/workspace/src/index.ts', diagnostics)).toBe(
    diagnostics,
  )
})

test('does not offer an action without a lockfile', async () => {
  const diagnostics = [missingModule]
  expect(await InstallDependencies.addInstallDependenciesActions('/workspace/src/index.ts', diagnostics)).toBe(
    diagnostics,
  )
})

test.each(['memfs:///workspace/src/index.ts', 'remote-ssh://host/workspace/src/index.ts'])(
  'does not offer an action for %s',
  async (uri) => {
    existingUris.add(uri.replace('src/index.ts', 'package-lock.json'))
    const diagnostics = [missingModule]
    expect(await InstallDependencies.addInstallDependenciesActions(uri, diagnostics)).toBe(diagnostics)
  },
)

test('ignores relative imports and unrelated diagnostics', async () => {
  existingUris.add('/workspace/package-lock.json')
  const relativeImport = {
    code: 2307,
    message: "Cannot find module './missing' or its corresponding type declarations.",
    type: 'error',
  }
  const unrelated = { code: 2322, message: "Type 'string' is not assignable to type 'number'.", type: 'error' }
  const diagnostics = [relativeImport, unrelated]
  expect(await InstallDependencies.addInstallDependenciesActions('/workspace/src/index.ts', diagnostics)).toBe(
    diagnostics,
  )
})

test('only adds actions to missing package diagnostics', async () => {
  existingUris.add('/workspace/package-lock.json')
  const unrelated = { code: 2322, message: "Type 'string' is not assignable to type 'number'.", type: 'error' }
  const diagnostics = await InstallDependencies.addInstallDependenciesActions('/workspace/src/index.ts', [
    unrelated,
    missingModule,
  ])
  expect(diagnostics).toEqual([unrelated, { ...missingModule, actions: [action('/workspace')] }])
})

test('runs npm ci in the package directory', async () => {
  await InstallDependencies.installDependencies('/workspace/packages/server')
  expect(runInTerminal).toHaveBeenCalledWith({ args: ['ci'], command: 'npm', cwd: '/workspace/packages/server' })
})

test('converts file uris to paths', async () => {
  await InstallDependencies.installDependencies('file:///home/user/my%20project')
  expect(runInTerminal).toHaveBeenCalledWith({ args: ['ci'], command: 'npm', cwd: '/home/user/my project' })
})

test('runs npm through cmd.exe for windows paths', async () => {
  await InstallDependencies.installDependencies('file:///C:/project')
  expect(runInTerminal).toHaveBeenCalledWith({ args: ['/d', '/c', 'npm', 'ci'], command: 'cmd.exe', cwd: 'C:/project' })
})

test('uses the workspace when run without a package directory', async () => {
  await InstallDependencies.installDependencies()
  expect(runInTerminal).toHaveBeenCalledWith({ args: ['ci'], command: 'npm', cwd: '/workspace' })
})

test.each([null, 42, '', 'memfs:///workspace'])('rejects invalid package directory %p', async (packageRoot) => {
  await expect(InstallDependencies.installDependencies(packageRoot)).rejects.toThrow(
    'Install Dependencies requires a local package directory',
  )
  expect(runInTerminal).not.toHaveBeenCalled()
})

test('propagates terminal errors', async () => {
  runInTerminal.mockRejectedValueOnce(new Error('requires the terminal.execute permission'))
  await expect(InstallDependencies.installDependencies('/workspace')).rejects.toThrow(
    'requires the terminal.execute permission',
  )
})
