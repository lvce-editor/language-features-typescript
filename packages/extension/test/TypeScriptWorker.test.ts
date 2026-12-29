import { afterEach, expect, jest, test } from '@jest/globals'
import * as TypeScriptWorker from '../src/parts/TypeScriptWorker/TypeScriptWorker.ts'

const originalLaunchTypeScriptWorker = TypeScriptWorker.state.launchTypeScriptWorker

afterEach(() => {
  TypeScriptWorker.state.launchTypeScriptWorker = originalLaunchTypeScriptWorker
  TypeScriptWorker.state.rpcPromise = undefined
})

test('creates the worker lazily and shares the first request', async () => {
  const rpc = { invoke: jest.fn() }
  const { promise, resolve: resolveWorker } = Promise.withResolvers<typeof rpc>()
  const launchTypeScriptWorker = jest.fn(() => promise)
  TypeScriptWorker.state.launchTypeScriptWorker = launchTypeScriptWorker

  expect(launchTypeScriptWorker).not.toHaveBeenCalled()

  const firstRequest = TypeScriptWorker.getInstance()
  const secondRequest = TypeScriptWorker.getInstance()

  expect(launchTypeScriptWorker).toHaveBeenCalledTimes(1)
  resolveWorker(rpc)
  await expect(Promise.all([firstRequest, secondRequest])).resolves.toStrictEqual([rpc, rpc])
})

test('failed initialization can be retried', async () => {
  const rpc = { invoke: jest.fn() }
  const launch = jest.fn<() => Promise<any>>()
  launch.mockRejectedValueOnce(new Error('WASM fetch failed')).mockResolvedValueOnce(rpc)
  TypeScriptWorker.state.launchTypeScriptWorker = launch
  await expect(TypeScriptWorker.getInstance()).rejects.toThrow('WASM fetch failed')
  await expect(TypeScriptWorker.getInstance()).resolves.toBe(rpc)
})

test('a running instance is available only after a successful launch', async () => {
  const rpc = { invoke: jest.fn() }
  const launch = jest.fn<() => Promise<any>>()
  launch.mockRejectedValueOnce(new Error('WASM fetch failed')).mockResolvedValueOnce(rpc)
  TypeScriptWorker.state.launchTypeScriptWorker = launch
  await expect(TypeScriptWorker.getRunningInstance()).resolves.toBeUndefined()
  expect(launch).not.toHaveBeenCalled()
  const failed = TypeScriptWorker.getInstance()
  await expect(TypeScriptWorker.getRunningInstance()).resolves.toBeUndefined()
  await expect(failed).rejects.toThrow('WASM fetch failed')
  await TypeScriptWorker.getInstance()
  await expect(TypeScriptWorker.getRunningInstance()).resolves.toBe(rpc)
})
