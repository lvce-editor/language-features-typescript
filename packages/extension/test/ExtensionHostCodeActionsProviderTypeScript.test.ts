import { expect, test } from '@jest/globals'
import { provideCodeActions } from '../src/parts/ExtensionHost/ExtensionHostCodeActionsProviderTypeScript.ts'

test('code actions can cross the isolated worker boundary', async () => {
  const actions = await provideCodeActions()
  const action = actions[0]

  expect(typeof action.execute).toBe('function')
  expect(structuredClone(action)).toStrictEqual({
    kind: 'source.organizeImports',
    name: 'Organize Imports',
  })
})

test('missing import action can cross the isolated worker boundary', async () => {
  const actions = await provideCodeActions()
  const action = actions.find((action) => action.kind === 'source.addMissingImports')

  expect(typeof action.execute).toBe('function')
  expect(structuredClone(action)).toStrictEqual({
    kind: 'source.addMissingImports',
    name: 'Add All Missing Imports',
  })
})
