import { afterEach, expect, jest, test } from '@jest/globals'
import { createDiagnosticScheduler } from '../src/parts/DiagnosticScheduler/DiagnosticScheduler.ts'

afterEach(() => jest.useRealTimers())
const document = (text: string, uri = '/main.ts', documentId = 1) => ({ documentId, text, uri })

test('identical pending snapshots share diagnostics when a background request arrives after an awaited request', async () => {
  jest.useFakeTimers()
  const execute = jest.fn(async () => ['fixture error'])
  const schedule = createDiagnosticScheduler(execute)
  const awaited = schedule(document('same text'))
  const background = schedule(document('same text'))

  await jest.advanceTimersByTimeAsync(150)

  expect(await awaited).toStrictEqual(['fixture error'])
  expect(await background).toStrictEqual(['fixture error'])
  expect(execute).toHaveBeenCalledTimes(1)
})

test('identical snapshots share an active analysis without suppressing its result', async () => {
  jest.useFakeTimers()
  const active = Promise.withResolvers<readonly string[]>()
  const execute = jest.fn(() => active.promise)
  const schedule = createDiagnosticScheduler(execute)
  const awaited = schedule(document('same text'))
  await jest.advanceTimersByTimeAsync(150)
  const background = schedule(document('same text'))
  active.resolve(['fixture error'])
  await jest.advanceTimersByTimeAsync(150)

  expect(await awaited).toStrictEqual(['fixture error'])
  expect(await background).toStrictEqual(['fixture error'])
  expect(execute).toHaveBeenCalledTimes(1)
})

test('returning to the active snapshot discards queued edits and leaves the next analysis independent', async () => {
  jest.useFakeTimers()
  const active = Promise.withResolvers<readonly string[]>()
  const seen: string[] = []
  const schedule = createDiagnosticScheduler(async (doc) => {
    seen.push(doc.text)
    return doc.text === 'first' ? active.promise : [doc.text]
  })
  const first = schedule(document('first'))
  await jest.advanceTimersByTimeAsync(150)
  const obsolete = schedule(document('edit'))
  const restored = schedule(document('first'))
  active.resolve(['first'])
  await jest.advanceTimersByTimeAsync(150)

  expect(await first).toStrictEqual(['first'])
  expect(await obsolete).toStrictEqual([])
  expect(await restored).toStrictEqual(['first'])
  expect(seen).toStrictEqual(['first'])

  const next = schedule(document('next'))
  await jest.advanceTimersByTimeAsync(150)
  expect(await next).toStrictEqual(['next'])
  expect(seen).toStrictEqual(['first', 'next'])
})

test('identical text in a changed language mode requires a new analysis', async () => {
  jest.useFakeTimers()
  const schedule = createDiagnosticScheduler(async (doc) => [doc.languageId])
  const first = schedule({ ...document('same text'), languageId: 'typescript' })
  const latest = schedule({ ...document('same text'), languageId: 'javascript' })

  await jest.advanceTimersByTimeAsync(150)

  expect(await first).toStrictEqual([])
  expect(await latest).toStrictEqual(['javascript'])
})

test('rapid edits dispatch only the latest document and leave other documents independent', async () => {
  jest.useFakeTimers()
  const seen: string[] = []
  const schedule = createDiagnosticScheduler(async (doc) => {
    seen.push(doc.text)
    return [doc.text]
  })
  const pending = Array.from({ length: 10 }, (_, i) => schedule(document(String(i))))
  const other = schedule(document('other', '/other.ts'))
  const duplicateTab = schedule(document('tab', '/main.ts', 2))
  await jest.advanceTimersByTimeAsync(150)
  expect(seen).toStrictEqual(['9', 'other', 'tab'])
  expect(await Promise.all(pending)).toStrictEqual([...Array.from({ length: 9 }, () => []), ['9']])
  expect(await other).toStrictEqual(['other'])
  expect(await duplicateTab).toStrictEqual(['tab'])
})

test('during an active job only one latest successor runs and failures do not strand it', async () => {
  jest.useFakeTimers()
  const active = Promise.withResolvers<readonly string[]>()
  const seen: string[] = []
  const schedule = createDiagnosticScheduler(async (doc) => {
    seen.push(doc.text)
    return doc.text === 'first' ? active.promise : [doc.text]
  })
  const first = schedule(document('first'))
  const handledFirst = (async () => {
    try {
      return await first
    } catch (error) {
      return (error as Error).message
    }
  })()
  await jest.advanceTimersByTimeAsync(150)
  const superseded = schedule(document('obsolete'))
  const latest = schedule(document('latest'))
  await jest.advanceTimersByTimeAsync(1000)
  expect(seen).toStrictEqual(['first'])
  active.reject(new Error('provider failed'))
  await jest.advanceTimersByTimeAsync(150)
  expect(await handledFirst).toBe('provider failed')
  expect(await superseded).toStrictEqual([])
  expect(await latest).toStrictEqual(['latest'])
  expect(seen).toStrictEqual(['first', 'latest'])
  const next = schedule(document('next'))
  await jest.advanceTimersByTimeAsync(150)
  expect(await next).toStrictEqual(['next'])
})

test('successful obsolete active result is suppressed while the newest analysis completes', async () => {
  jest.useFakeTimers()
  const active = Promise.withResolvers<readonly string[]>()
  const schedule = createDiagnosticScheduler(async (doc) => (doc.text === 'first' ? active.promise : [doc.text]))
  const first = schedule(document('first'))
  await jest.advanceTimersByTimeAsync(150)
  const latest = schedule(document('latest'))
  active.resolve(['obsolete error'])
  await jest.advanceTimersByTimeAsync(150)
  expect(await first).toStrictEqual([])
  expect(await latest).toStrictEqual(['latest'])
})

test('a dependency revision runs a new analysis of the same open document', async () => {
  jest.useFakeTimers()
  const active = Promise.withResolvers<readonly string[]>()
  const execute = jest
    .fn<() => Promise<readonly string[]>>()
    .mockResolvedValue(['real error'])
    .mockImplementationOnce(() => active.promise)
  const schedule = createDiagnosticScheduler(execute)
  const first = schedule(document('same text'), 1)
  await jest.advanceTimersByTimeAsync(150)

  const refreshed = schedule(document('same text'), 2)
  active.resolve(['missing types', 'real error'])
  await jest.advanceTimersByTimeAsync(150)

  expect(await first).toStrictEqual([])
  expect(await refreshed).toStrictEqual(['real error'])
  expect(execute).toHaveBeenCalledTimes(2)
})
