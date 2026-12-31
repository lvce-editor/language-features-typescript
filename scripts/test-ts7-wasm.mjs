import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { instantiateWasm } from 'typescript7/wasm'
import * as CompletionKind from '../packages/typescript-worker/src/parts/CompletionKind/CompletionKind.ts'
import { createAsyncFileClient } from '../packages/typescript-worker/src/parts/CreateAsyncFileClient/CreateAsyncFileClient.ts'
import { createSession, getHostUri, version } from '../packages/typescript-worker/src/parts/Ts7Session/Ts7Session.ts'

const libRoot = new URL('../node_modules/@typescript/typescript-wasip1-wasm/lib/', import.meta.url)
const names = JSON.parse(await readFile(new URL('libFiles.json', libRoot), 'utf8'))
const libraries = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await readFile(new URL(name, libRoot), 'utf8')])))
const wasm = await WebAssembly.compile(await readFile(new URL('tsc.wasm', libRoot)))

test('the bundled host, compiler artifact, and reported compiler version match exactly', async () => {
  const host = JSON.parse(await readFile(new URL('../node_modules/typescript7/package.json', import.meta.url), 'utf8'))
  const artifact = JSON.parse(await readFile(new URL('../node_modules/@typescript/typescript-wasip1-wasm/package.json', import.meta.url), 'utf8'))
  assert.equal(host.version, version)
  assert.equal(artifact.version, version)
})

const setup = async (t, base = 'file:///workspace', validateUri = () => {}, asynchronous = false) => {
  const files = new Map([
    [
      `${base}/tsconfig.json`,
      JSON.stringify({
        compilerOptions: { strict: true, types: [], module: 'esnext', moduleResolution: 'bundler' },
        include: ['**/*.ts'],
      }),
    ],
    [`${base}/model.ts`, 'export const model = { title: "hello", count: 1 };'],
    [`${base}/node_modules/example/package.json`, '{"name":"example","types":"index.d.ts"}'],
    [`${base}/node_modules/example/index.d.ts`, 'export declare const dependency: { packageValue: string };'],
  ])
  const host = {
    readFile: (uri) => {
      validateUri(uri)
      return files.get(uri)
    },
    readDirectory(uri) {
      validateUri(uri)
      const prefix = uri.replace(/\/$/, '') + '/'
      const entries = [...files.keys()].filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length))
      if (!entries.length) return undefined
      return {
        directories: [...new Set(entries.filter((path) => path.includes('/')).map((path) => path.split('/')[0]))],
        files: entries.filter((path) => !path.includes('/')),
      }
    },
  }
  const client = createAsyncFileClient(async (method, uri) => {
    const result = method === 'FileSystem.readFile' ? host.readFile(uri) : host.readDirectory(uri)
    if (result === undefined) throw new Error(`ENOENT: ${uri}`)
    if (method === 'FileSystem.readFile') return result
    return [...result.directories.map((name) => ({ name, type: 3 })), ...result.files.map((name) => ({ name, type: 1 }))]
  })
  const snapshotHost = {
    readFile: (uri) => client.invokeSync('SyncApi.readFileOptional', uri) ?? undefined,
    readDirectory: (uri) => client.invokeSync('SyncApi.readDirectoryEntries', uri) ?? undefined,
  }
  const session = createSession(await instantiateWasm(wasm), libraries, asynchronous ? snapshotHost : host)
  const run = (fn) => client.runRequest(fn, () => {})
  t.after(() => session.close())
  const document = (text, name = 'main.ts') => ({ text, uri: `${base}/${name}` })
  const complete = (text) => session.completion(document(text), text.length, [`${base}/main.ts`, `${base}/model.ts`]).map((item) => item.label)
  const diagnostics = (text) => session.diagnostics(document(text), [`${base}/main.ts`, `${base}/model.ts`])
  return { base, complete, diagnostics, document, files, session, run }
}

test('official WASM resolves imported source and npm declarations for completion and diagnostics', async (t) => {
  const { complete, diagnostics } = await setup(t)
  assert(complete('import { model } from "./model.js"; model.').includes('title'))
  assert(complete('import { dependency } from "example"; dependency.').includes('packageValue'))
  assert.equal(diagnostics('import { dependency } from "example"; const x: string = dependency.packageValue;').length, 0)
  assert(diagnostics('import { model } from "./model.js"; const x: string = model.count;').some((item) => item.code === 2322))
})

test('TS7 completion uses editor kinds for DOM classes, type aliases and value symbols', async (t) => {
  const { document, session } = await setup(t)
  const kindFor = (text, label) => {
    const doc = document(text)
    return session.completion(doc, text.length, [doc.uri]).find((item) => item.label === label)?.kind
  }

  assert.equal(kindFor('const texture: GPUTextureViewDim', 'GPUTextureViewDimension'), CompletionKind.Class)
  assert.equal(kindFor('const show = () => window; win', 'window'), CompletionKind.Variable)
  assert.equal(kindFor('const model = { title: "" }; model.', 'title'), CompletionKind.Field)
})

test('unsaved imported edits survive preview tab replacement and saved overrides can retire', async (t) => {
  const { base, complete, diagnostics, document, files, session } = await setup(t)
  session.diagnostics(document('export const model = { changed: true };', 'model.ts'), [])
  assert(complete('import { model } from "./model.js"; model.').includes('changed'))
  assert(!complete('import { model } from "./model.js"; model.').includes('title'))
  assert(diagnostics('import { model } from "./model.js"; model.title;').some((item) => item.code === 2339))
  assert(session.diagnostics(document('import { model } from "./model.js"; model.title;'), [document('').uri]).some((item) => item.code === 2339))
  files.set(`${base}/model.ts`, 'export const model = { changed: true };')
  session.diagnostics(document('import { model } from "./model.js"; model.changed;'), [document('').uri])
  files.set(`${base}/model.ts`, 'export const model = { title: "hello", count: 1 };')
  assert(complete('import { model } from "./model.js"; model.').includes('title'))
})

test('disk edits, missing imports, recreation, dependency and configuration changes are observed', async (t) => {
  const { base, complete, diagnostics, files } = await setup(t)
  assert(diagnostics('import { added } from "./added.js"; added;').some((item) => item.code === 2307))
  files.set(`${base}/added.ts`, 'export const added = 1;')
  assert.equal(diagnostics('import { added } from "./added.js"; added;').length, 0)
  files.set(`${base}/node_modules/example/index.d.ts`, 'export declare const dependency: { replaced: number };')
  assert(complete('import { dependency } from "example"; dependency.').includes('replaced'))
  files.delete(`${base}/added.ts`)
  assert(diagnostics('import { added } from "./added.js"; added;').some((item) => item.code === 2307))
  files.set(`${base}/tsconfig.json`, JSON.stringify({ compilerOptions: { strict: false, types: [] } }))
  assert.equal(diagnostics('function loose(arg) { return arg; }').length, 0)
})

test('syntax diagnostics and UTF-16 diagnostic ranges survive non-ASCII text', async (t) => {
  const { diagnostics } = await setup(t)
  assert(diagnostics('const broken = ;').some((item) => item.code === 1109))
  const text = 'const emoji = "😀"; const wrong: number = "bad";'
  const diagnostic = diagnostics(text).find((item) => item.code === 2322)
  assert(diagnostic)
  assert.equal(diagnostic.columnIndex, text.indexOf('wrong'))
  assert.equal(diagnostic.endColumnIndex, text.indexOf('wrong') + 'wrong'.length)
})

test('virtual filesystem URIs preserve project and dependency resolution', async (t) => {
  const { complete, diagnostics } = await setup(t, 'memfs://project/workspace')
  assert(complete('import { model } from "./model.js"; model.').includes('title'))
  const result = diagnostics('const bad: number = "string";')
  assert.equal(result[0].uri, 'memfs://project/workspace/main.ts')
})

test('diagnostic chains and unnecessary-code warnings retain their editor metadata', async (t) => {
  const { base, diagnostics, files } = await setup(t)
  files.set(`${base}/tsconfig.json`, JSON.stringify({ compilerOptions: { strict: true, types: [], noUnusedLocals: true } }))
  const result = diagnostics('export {}; type A = { foo: string }; const obj = { foo: 1 }; const a: A = obj;')
  const error = result.find((item) => item.code === 2322)
  assert(error.message.includes("\n  Types of property 'foo' are incompatible.\n    Type 'number' is not assignable to type 'string'."))
  const unused = result.find((item) => item.code === 6133)
  assert.equal(unused.type, 'warning')
  assert.deepEqual(unused.tags, [1])
})

test('completion offsets remain correct after non-ASCII text', async (t) => {
  const { complete } = await setup(t)
  assert(complete('const emoji = "😀"; const model = { hello: true }; model.').includes('hello'))
})

test('virtual projects apply their declared libraries, strictness, and unused-code settings', async (t) => {
  const { base, complete, diagnostics, files } = await setup(t, 'memfs:///fixture')
  files.set(
    `${base}/tsconfig.json`,
    JSON.stringify({
      compilerOptions: { strict: true, noUnusedLocals: true, types: [], lib: ['esnext', 'webworker'] },
    }),
  )
  const completions = complete('WorkerG')
  assert(completions.includes('WorkerGlobalScope'))
  assert(!completions.includes('window'))
  assert(diagnostics('function f(arg) { return arg; }').some((item) => item.code === 7006))
  assert(diagnostics('export {}; const unused = 1;').some((item) => item.code === 6133))
  files.set(`${base}/tsconfig.json`, JSON.stringify({ compilerOptions: { strict: false, types: [] } }))
  assert.equal(diagnostics('function f(arg) { return arg; }').length, 0)
})

test('completion prefers the typed case among otherwise equally ranked suggestions', async (t) => {
  const { complete } = await setup(t)
  assert.equal(complete('win')[0], 'window')
})

test('hoisted package-name completion works for a file excluded by its nearest config', async (t) => {
  const { base, document, files, session } = await setup(t, 'memfs:///fixture', (uri) => {
    assert(!uri.startsWith('file:'), `Unexpected host disk probe: ${uri}`)
  })
  files.clear()
  const paths = [
    'package.json',
    'packages/app/package.json',
    'packages/app/tsconfig.json',
    'packages/app/src/test.ts',
    'node_modules/lodash/package.json',
    'node_modules/lodash/index.js',
  ]
  for (const path of paths) {
    const source = new URL('../packages/e2e/fixtures/completion-from-node-modules-monorepo/' + path, import.meta.url)
    files.set(base + '/' + path, await readFile(source, 'utf8'))
  }
  const main = document(files.get(base + '/packages/app/src/test.ts'), 'packages/app/src/test.ts')
  for (let attempt = 0; attempt < 3; attempt++) {
    session.diagnostics(main, [main.uri])
    assert(session.completion(main, 20, [main.uri]).some((item) => item.label === 'lodash'))
  }
})

test('equally ranked import paths have a stable name order', async (t) => {
  const { base, document, files, session } = await setup(t, 'memfs:///fixture')
  files.clear()
  files.set(base + '/tsconfig.json', JSON.stringify({ compilerOptions: { lib: ['esnext'], types: [] }, include: ['add.ts', 'test.ts'] }))
  files.set(base + '/add.ts', 'export const add = (a, b) => a + b')
  const text = "import { add } from './'"
  files.set(base + '/test.ts', text)
  const main = document(text, 'test.ts')
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.deepEqual(
      session.completion(main, text.length - 1, [main.uri]).map((item) => item.label),
      ['add.js', 'tsconfig.json'],
    )
  }
})

test('synthetic WASM roots cannot become drive-less Windows host paths', () => {
  const document = new URL('file:///C:/workspace/main.ts')
  assert.equal(getHostUri('/node_modules/@types', document), undefined)
  const uri = getHostUri('C:/workspace/main.ts', document)
  assert.equal(fileURLToPath(uri, { windows: true }), 'c:\\workspace\\main.ts')
  assert.equal(getHostUri('/workspace/main.ts', new URL('file:///workspace/main.ts')), 'file:///workspace/main.ts')
})

test('TS7 preserves hover, outline, signatures, and navigation across source and bundled libraries', async (t) => {
  const { document, session } = await setup(t)
  const text =
    '/** The current model. */\nexport const hoverExample: string | undefined = undefined;\nexport class Widget { value = 1; method(input: string): number { return input.length; } }\nconst widget = new Widget();\nwidget.method("hello");\nconsole.log(hoverExample);'
  const doc = document(text)
  const run = (execute) => session.feature(doc, [doc.uri], execute)
  const hover = run((features) => features.hover(text.indexOf('hoverExample')))
  assert.equal(hover.displayString, 'const hoverExample: string | undefined')
  assert.equal(hover.documentation, 'The current model.')
  const symbols = run((features) => features.documentSymbols())
  const widget = symbols.find((symbol) => symbol.name === 'Widget')
  assert.deepEqual(
    widget.children.map((symbol) => symbol.name),
    ['value', 'method'],
  )
  assert.equal(text.slice(widget.selectionStartOffset, widget.selectionEndOffset), 'Widget')
  const definition = run((features) => features.definition(text.lastIndexOf('hoverExample')))
  assert.equal(definition.uri, doc.uri)
  assert.equal(definition.startOffset, text.indexOf('hoverExample'))
  const library = run((features) => features.definition(text.indexOf('console.log')))
  assert(library.uri.startsWith('bundled:///libs/'))
  const signature = run((features) => features.signatureHelp(text.indexOf('"hello"') + 1))
  assert.equal(signature.signatures[0].label, 'widget.method(input: string): number')
  const type = run((features) => features.definition(text.indexOf('widget.method'), true))
  assert.equal(type.startOffset, text.indexOf('Widget'))
})

test('TS7 semantic references and rename include unsaved cross-file uses without changing shadowed names', async (t) => {
  const { base, document, files, session } = await setup(t, 'memfs:///project')
  const model = 'export const model = 1;'
  files.set(`${base}/model.ts`, model)
  const text = 'import { model } from "./model.js"; console.log(model); function local(model: string) { return model; }'
  const doc = document(text)
  const run = (execute) => session.feature(doc, [doc.uri], execute)
  const refs = run((features) => features.references(text.indexOf('console.log(model') + 12))
  assert.equal(refs.length, 3)
  assert.equal(refs.filter((ref) => ref.uri === doc.uri).length, 2)
  const rename = run((features) => features.rename(text.indexOf('console.log(model') + 12, 'renamed'))
  assert.equal(rename.edits.length, 3)
  assert(rename.edits.every((edit) => edit.edits[0].inserted === 'renamed'))
  const imported = run((features) => features.definition(text.indexOf('console.log(model') + 12))
  assert.equal(imported.uri, `${base}/model.ts`)
  assert.equal(imported.startOffset, model.indexOf('model'))
})

test('TS7 import actions preserve used bindings and side effects and add unambiguous exports', async (t) => {
  const { document, session } = await setup(t)
  const text = 'import unused from "unused";\nimport { model, missing } from "./model.js";\nimport "./side-effect.js";\nconsole.log(model);\n'
  const doc = document(text)
  const edits = session.feature(doc, [doc.uri], (features) => features.organizeImports())
  const apply = (text, edits) =>
    edits
      .toSorted((a, b) => b.startOffset - a.startOffset)
      .reduce((text, edit) => text.slice(0, edit.startOffset) + edit.inserted + text.slice(edit.endOffset), text)
  assert.equal(apply(text, edits), 'import { model } from "./model.js";\nimport "./side-effect.js";\nconsole.log(model);\n')
  const missing = document('export const value = model.title;')
  const added = session.feature(missing, [missing.uri], (features) => features.addMissingImports())
  assert(apply(missing.text, added).includes('import { model } from "./model.js";'))
})

test('TS7 quick fixes preserve spelling, unused-import, and missing-property actions', async (t) => {
  const { document, session } = await setup(t)
  const run = (text, offset) => session.feature(document(text), [], (features) => features.quickFixes(offset))
  assert(run('globalThis.AbortSignal.abrot()', 28).some((action) => action.name === "Change spelling to 'abort'"))
  assert(run('import unused from "unused";\nexport {};', 10).some((action) => action.name === "Remove import from 'unused'"))
  const text = 'interface Item { data: string; type: string }\nconst items: Item[] = [{}];'
  const action = run(text, text.indexOf('{}') + 1).find((action) => action.name === 'Add missing properties')
  assert(action)
  assert(action.edits[0].inserted.includes('data: ""'))
})

test('TS7 rename handles object shorthand and import aliases without changing public property names', async (t) => {
  const { document, files, base, session } = await setup(t)
  files.set(`${base}/model.ts`, 'export const model = 1;')
  const doc = document('import { model as local } from "./model.js"; const object = { local }; console.log(local);')
  const result = session.feature(doc, [doc.uri], (features) => features.rename(doc.text.lastIndexOf('local'), 'renamed'))
  assert.equal(result.edits.length, 3)
  assert(result.edits.every((edit) => edit.uri === doc.uri))
  assert.equal(result.edits[1].edits[0].inserted, 'local: renamed')
})

test('TS7 selection keeps the established nested-call expansion sequence', async (t) => {
  const { document, session } = await setup(t)
  const doc = document('function run(id: string, options: object) {\n  return foo.bar(getUser(id), options)\n}\n')
  let selection = [1, 26, 1, 26]
  const expected = [
    [1, 25, 1, 27],
    [1, 17, 1, 28],
    [1, 17, 1, 37],
    [1, 9, 1, 38],
    [1, 2, 1, 38],
    [0, 43, 2, 0],
    [0, 42, 2, 1],
    [0, 0, 2, 1],
  ]
  for (let index = 0; index < expected.length; index++) {
    selection = session.feature(doc, [doc.uri], (features) => features.selections(selection))
    assert.deepEqual(selection, expected[index])
  }
})

test('TS7 namespace-import rename retains the declaration and importing use', async (t) => {
  const { base, document, files, session } = await setup(t, 'memfs:///fixture')
  files.clear()
  files.set(`${base}/tsconfig.json`, '{"compilerOptions":{"lib":["esnext"],"types":[],"module":"nodenext","moduleResolution":"nodenext"}}')
  files.set(`${base}/src/parts/Main/Main.ts`, 'export const main = () => 1\n')
  const text = "import * as Main from './parts/Main/Main.js'\n\nMain.main()\n"
  const doc = document(text, 'src/aboutWorkerMain.ts')
  const refs = session.feature(doc, [doc.uri], (features) => features.references(text.lastIndexOf('main')))
  assert.equal(session.diagnostics(doc, [doc.uri]).length, 0)
  assert.equal(refs.length, 2)
  const result = session.feature(doc, [doc.uri], (features) => features.rename(text.lastIndexOf('main') + 1, 'gain'))
  assert.equal(result.edits[0].edits[0].offset, text.lastIndexOf('main'))
  assert.equal(result.edits.length, 2)
})

test('TS7 completion discovers project exports and resolves local symbol documentation', async (t) => {
  const { document, session } = await setup(t)
  const doc = document('export const value = mod')
  const completions = session.completion(doc, doc.text.length, [doc.uri])
  assert(completions.some((item) => item.label === 'model'))
  const local = document('/** A local model. */ const localModel = { title: "" }; localMod')
  const resolved = session.feature(
    local,
    [local.uri],
    (features) => features.resolveCompletion(local.text.length, 'localModel', { label: 'localModel' }),
    true,
  )
  assert.equal(resolved.documentation, 'A local model.')
  assert(resolved.detail.includes('localModel'))
  assert.equal(resolved.additionalEdits, undefined)
})

test('TS7 function completion retains required arguments and avoids duplicate call parentheses', async (t) => {
  const { document, session } = await setup(t)
  const text = '/** Adds a value. */ function add(value: number, optional?: string, ...rest: number[]) { return value; }\nadd'
  const doc = document(text)
  const resolve = (doc, offset) =>
    session.feature(doc, [doc.uri], (features) => features.resolveCompletion(offset, 'add', { label: 'add', snippet: 'add' }), true)
  assert.equal(resolve(doc, text.length).snippet, 'add(value)')
  assert.equal(resolve(document(text + '()'), text.length).snippet, 'add')
})
test('TS7 virtual completion discovers project exports and resolves local symbol documentation', async (t) => {
  const { document, session } = await setup(t, 'memfs:///fixture')
  const doc = document('export const value = mod')
  const completions = session.completion(doc, doc.text.length, [doc.uri])
  assert(completions.some((item) => item.label === 'model'))
  const local = document('/** A local model. */ const localModel = { title: "" }; localMod')
  const resolved = session.feature(
    local,
    [local.uri],
    (features) => features.resolveCompletion(local.text.length, 'localModel', { label: 'localModel' }),
    true,
  )
  assert.equal(resolved.documentation, 'A local model.')
  assert(resolved.detail.includes('localModel'))
})

test('TS7 auto-import completion resolves the import it requires', async (t) => {
  const { document, session } = await setup(t)
  const doc = document('export const value = mod')
  const item = session.completion(doc, doc.text.length, [doc.uri]).find((item) => item.label === 'model')
  assert(item)
  const resolve = (doc, item) => session.feature(doc, [doc.uri], (features) => features.resolveCompletion(doc.text.length, 'model', item), true)
  const resolved = resolve(doc, item)
  assert.equal(resolved.snippet, 'model')
  assert.deepEqual(resolved.additionalEdits, [{ endOffset: 0, inserted: 'import { model } from "./model.js";\n\n', startOffset: 0 }])
  const imported = document('import { model } from "./model.js";\n\nexport const value = mod')
  assert.equal(resolve(imported, item).additionalEdits, undefined)
})

test('TS7 auto-import completion omits the import when completionAutoImport is disabled', async (t) => {
  const { document, session } = await setup(t)
  const doc = document('export const value = mod')
  const item = session.completion(doc, doc.text.length, [doc.uri]).find((item) => item.label === 'model')
  assert(item)
  const resolve = (autoImport) =>
    session.feature(doc, [doc.uri], (features) => features.resolveCompletion(doc.text.length, 'model', item, autoImport), true)
  const disabled = resolve(false)
  assert.equal(disabled.additionalEdits, undefined)
  assert.equal(disabled.snippet, 'model')
  assert(disabled.detail.includes('model'))
  assert.deepEqual(resolve(true).additionalEdits, [{ endOffset: 0, inserted: 'import { model } from "./model.js";\n\n', startOffset: 0 }])
})

test('TS7 auto-import adds a sibling-folder import with the .ts specifier style of its file', async (t) => {
  const { base, document, files, session } = await setup(t, 'file:///workspace')
  files.set(
    `${base}/tsconfig.json`,
    JSON.stringify({
      compilerOptions: { strict: true, types: [], module: 'nodenext', moduleResolution: 'nodenext', allowImportingTsExtensions: true, noEmit: true },
      include: ['src'],
    }),
  )
  files.set(`${base}/package.json`, '{"type":"module"}')
  files.set(`${base}/src/CommandMap/CommandMap.ts`, 'export const commandMap = {}')
  files.set(`${base}/src/ExtensionSearchViewStates/ExtensionSearchViewStates.ts`, 'export const registerCommands = () => {}')
  files.set(
    `${base}/src/InitializeRendererWorker/InitializeRendererWorker.ts`,
    'export const initializeRendererWorker = async (): Promise<void> => {}',
  )
  const text = [
    "import { registerCommands } from '../ExtensionSearchViewStates/ExtensionSearchViewStates.ts'",
    "import * as CommandMap from '../CommandMap/CommandMap.ts'",
    '',
    'export const listen = async (): Promise<void> => {',
    '  initializeRend',
    '}',
    '',
  ].join('\n')
  const doc = document(text, 'src/extension-search-view/Listen.ts')
  files.set(doc.uri, text)
  const offset = text.indexOf('initializeRend') + 'initializeRend'.length
  const item = session.completion(doc, offset, [doc.uri]).find((item) => item.label === 'initializeRendererWorker')
  assert(item)
  const resolved = session.feature(doc, [doc.uri], (features) => features.resolveCompletion(offset, 'initializeRendererWorker', item, true), true)
  assert.equal(resolved.snippet, 'initializeRendererWorker()')
  // The import goes after the existing imports, before the blank line that separates them from the declaration.
  const importOffset = text.indexOf('\n\nexport const listen') + 1
  assert.deepEqual(resolved.additionalEdits, [
    {
      endOffset: importOffset,
      inserted: "import { initializeRendererWorker } from '../InitializeRendererWorker/InitializeRendererWorker.ts';\n",
      startOffset: importOffset,
    },
  ])
})

test('TS7 auto-import fixture offers its unreferenced exported function', async (t) => {
  const { base, document, files, session } = await setup(t, 'memfs:///fixture')
  files.clear()
  for (const name of ['package.json', 'tsconfig.json', 'src/add.ts', 'src/test.ts'])
    files.set(`${base}/${name}`, await readFile(new URL('../packages/e2e/fixtures/auto-import/' + name, import.meta.url), 'utf8'))
  const doc = document(files.get(`${base}/src/test.ts`), 'src/test.ts')
  const result = session.completion(doc, 11, [doc.uri])
  assert(result.some((item) => item.label === 'add'))
})

test('TS7 brace completion excludes comments and unterminated strings', async (t) => {
  const { document, session } = await setup(t)
  const pair = (text, offset = text.length) => session.feature(document(text), [], (features) => features.braceCompletion(offset, '{'))
  assert.equal(pair('const value = '), true)
  assert.equal(pair('// a comment'), false)
  assert.equal(pair('const value = "text'), false)
  assert.equal(pair('/* comment */', 5), false)
  assert.equal(pair('const value = "text"; '), true)
})

test('TS7 implementations resolve an imported function at the start of its name', async (t) => {
  const { base, document, files, session } = await setup(t, 'memfs:///fixture')
  files.set(`${base}/add.ts`, 'export const add = () => {}')
  const doc = document('import { add } from "./add.js";\nadd();')
  const result = session.feature(doc, [doc.uri], (features) => features.implementations(9))
  assert.equal(result.length, 1)
  assert.equal(result[0].uri, `${base}/add.ts`)
})

test('TS7 navigation does not select an adjacent identifier on whitespace or a keyword', async (t) => {
  const { document, session } = await setup(t)
  const doc = document('import { model } from \"./model.js\";\n\nmodel;')
  assert.deepEqual(
    session.feature(doc, [], (features) => features.references(doc.text.indexOf('\n') + 1)),
    [],
  )
  assert.equal(
    session.feature(doc, [], (features) => features.hover(0)),
    undefined,
  )
  assert.equal(
    session.feature(doc, [], (features) => features.definition(doc.text.indexOf('\n') + 1)),
    undefined,
  )
})

test('TS7 diagnostics support Windows drive URIs and temporary paths', async (t) => {
  const { document, session, files, base } = await setup(t, 'file:///c:/Users/RUNNER~1/AppData/Local/Temp/project')
  files.delete(`${base}/tsconfig.json`)
  const doc = document('interface Item { data: string }\nconst items: Item[] = [{}];')
  doc.uri = doc.uri.replace('file:///c:/', 'file:///C:/')
  const result = session.diagnostics(doc, [doc.uri])
  assert(result.some((diagnostic) => diagnostic.code === 2741))
  assert(result.every((diagnostic) => diagnostic.uri === doc.uri))
  const rename = session.feature(doc, [doc.uri], (features) => features.rename(doc.text.indexOf('items'), 'renamed'))
  assert.equal(rename.edits[0].uri, doc.uri)
})

test('asynchronous TS7 snapshots resolve cross-file rename and refresh changed dependencies', async (t) => {
  const { base, document, files, session, run } = await setup(t, 'memfs:///project', () => {}, true)
  const text = 'import { model } from "./model.js"; console.log(model.title);'
  const doc = document(text)
  const rename = await run(async () => session.feature(doc, [doc.uri], (features) => features.rename(text.indexOf('model.title'), 'renamed')))
  assert.equal(rename.edits.length, 3)
  assert(rename.edits.some((edit) => edit.uri === `${base}/model.ts`))
  assert.deepEqual(await run(async () => session.diagnostics(doc, [doc.uri])), [])
  files.set(`${base}/model.ts`, 'export const model = { different: 1 };')
  const changed = await run(async () => session.diagnostics(doc, [doc.uri]))
  assert(changed.some((diagnostic) => diagnostic.message.includes('title')))
  files.set(`${base}/model.ts`, 'export const model = { title: "updated" };')
  assert.deepEqual(await run(async () => session.diagnostics(doc, [doc.uri])), [])
})

test('TS7 file references locate imports and re-exports of the target module', async (t) => {
  const { base, document, files, session } = await setup(t)
  const target = document(files.get(`${base}/model.ts`), 'model.ts')
  const sources = {
    'consumer.ts': '\nimport { model } from "./model.ts";\nconsole.log(model);',
    'entry.ts': '\nexport { model } from "./model.js";',
    'unrelated.ts': 'const model = 2;',
  }
  for (const [name, text] of Object.entries(sources)) {
    files.set(`${base}/${name}`, text)
  }

  const references = session.feature(target, [target.uri], (features) => features.fileReferences())

  assert.deepEqual(
    references
      .map((reference) => ({
        uri: reference.uri,
        line: reference.startRowIndex,
        text: files.get(reference.uri).slice(reference.startOffset, reference.endOffset),
      }))
      .sort((a, b) => a.uri.localeCompare(b.uri)),
    [
      { uri: `${base}/consumer.ts`, line: 1, text: '"./model.ts"' },
      { uri: `${base}/entry.ts`, line: 1, text: '"./model.js"' },
    ],
  )
})

const trackedSetup = async (t, tracked = () => true) => {
  const base = 'file:///tracked'
  const files = new Map([
    [
      `${base}/tsconfig.json`,
      JSON.stringify({
        compilerOptions: {
          allowImportingTsExtensions: true,
          module: 'esnext',
          moduleResolution: 'bundler',
          noEmit: true,
          strict: true,
          types: [],
        },
      }),
    ],
    [`${base}/model.ts`, '/** The model. */\nexport const model = 1;\n'],
  ])
  const reads = []
  const directoryOf = (uri) => {
    const prefix = uri.replace(/\/$/, '') + '/'
    const entries = [...files.keys()].filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length))
    if (!entries.length) return undefined
    return {
      directories: [...new Set(entries.filter((path) => path.includes('/')).map((path) => path.split('/')[0]))],
      files: entries.filter((path) => !path.includes('/')),
    }
  }
  const state = { changes: [], unknown: false }
  const host = {
    isTracked: (uri) => tracked(uri),
    readChanges() {
      if (state.unknown) {
        state.unknown = false
        state.changes = []
        return {}
      }
      const uris = state.changes
      state.changes = []
      return { uris }
    },
    readDirectory(uri) {
      reads.push(uri)
      return directoryOf(uri)
    },
    readFile(uri) {
      reads.push(uri)
      return files.get(uri)
    },
  }
  const session = createSession(await instantiateWasm(wasm), libraries, host)
  t.after(() => session.close())
  const write = (name, text) => {
    const uri = `${base}/${name}`
    if (text === undefined) files.delete(uri)
    else files.set(uri, text)
    state.changes.push(uri)
  }
  const measure = (fn) => {
    reads.length = 0
    const result = fn()
    return { reads: reads.length, result }
  }
  const document = (text, name = 'main.ts') => ({ text, uri: `${base}/${name}` })
  return { base, document, files, measure, session, state, write }
}

test('TS7 reuses tracked snapshots so repeated hovers avoid reloading the project', async (t) => {
  const { base, document, files, measure, session } = await trackedSetup(t)
  for (let index = 0; index < 200; index++) files.set(`${base}/module${index}.ts`, `export const value${index} = ${index};`)
  const text = 'import * as Model from "./model.ts";\nexport const items = [{ name: Model.model }];\n'
  const doc = document(text)
  const hover = (word, delta) => session.feature(doc, [doc.uri], (features) => features.hover(text.indexOf(word) + delta))
  const cold = measure(() => hover('Model.model', 7))
  assert.equal(cold.result.displayString, 'const model: 1')
  assert.equal(cold.result.documentation, 'The model.')
  assert(cold.reads > 200, `cold request read ${cold.reads} entries`)
  const warm = measure(() => hover('Model.model', 7))
  assert.equal(warm.result.displayString, 'const model: 1')
  assert(warm.reads < 20, `warm request read ${warm.reads} entries`)
  assert.equal(measure(() => hover('items', 1)).result.displayString, 'const items: { name: number; }[]')
})

test('TS7 reused snapshots observe changed, created, and deleted files reported by the host', async (t) => {
  const { document, session, write } = await trackedSetup(t)
  const text = 'import { model } from "./model.ts";\nimport { extra } from "./extra.ts";\nconst value: number = model;\nexport { extra, value };\n'
  const doc = document(text)
  const codes = () => session.diagnostics(doc, [doc.uri]).map((item) => item.code)
  const hover = () => session.feature(doc, [doc.uri], (features) => features.hover(text.indexOf('model;') + 1))
  assert.deepEqual(codes(), [2307])
  write('extra.ts', 'export const extra = 1;')
  assert.deepEqual(codes(), [])
  write('model.ts', 'export const model = "changed";')
  assert.equal(hover().displayString, 'const model: "changed"')
  assert.deepEqual(codes(), [2322])
  write('extra.ts', undefined)
  assert.deepEqual(codes(), [2322, 2307].toSorted())
})

test('TS7 reused snapshots include files added to the configured project', async (t) => {
  const { document, session, write } = await trackedSetup(t)
  const text = 'export const value: number = globalValue;\n'
  const doc = document(text)
  const codes = () => session.diagnostics(doc, [doc.uri]).map((item) => item.code)
  assert.deepEqual(codes(), [2304])
  write('globals.d.ts', 'declare const globalValue: number;')
  assert.deepEqual(codes(), [])
})

test('TS7 reused snapshots follow document overrides until their files change on disk', async (t) => {
  const { base, document, files, measure, session, write } = await trackedSetup(t)
  const main = 'import { model } from "./model.ts";\nexport const value = model;\n'
  const doc = document(main)
  const hover = (openUris) => session.feature(doc, openUris, (features) => features.hover(main.indexOf('model;'))).displayString
  const model = (text) => document(text, 'model.ts')
  files.set(`${base}/model.ts`, 'export const model = "saved";')
  session.diagnostics(model('export const model = "saved";'), [doc.uri, model('').uri])
  assert.equal(hover([doc.uri, model('').uri]), 'const model: "saved"')
  session.diagnostics(model('export const model = "unsaved";'), [doc.uri, model('').uri])
  assert.equal(hover([doc.uri, model('').uri]), 'const model: "unsaved"')
  session.diagnostics(model('export const model = "saved";'), [doc.uri, model('').uri])
  // Closing a tab whose contents match the disk keeps the project loaded.
  const closed = measure(() => hover([doc.uri]))
  assert.equal(closed.result, 'const model: "saved"')
  assert(closed.reads < 20, `closing a saved tab read ${closed.reads} entries`)
  // The open document keeps its contents until the editor closes it.
  session.diagnostics(model('export const model = "saved";'), [doc.uri, model('').uri])
  write('model.ts', 'export const model = "disk";')
  assert.equal(hover([doc.uri, model('').uri]), 'const model: "saved"')
  assert.equal(hover([doc.uri]), 'const model: "disk"')
  // A closed file that changes later is not served from the earlier override.
  session.diagnostics(model('export const model = "disk";'), [doc.uri, model('').uri])
  assert.equal(hover([doc.uri]), 'const model: "disk"')
  write('model.ts', 'export const model = "later";')
  assert.equal(hover([doc.uri]), 'const model: "later"')
})

test('TS7 rebuilds snapshots after untracked reads or unknown host changes', async (t) => {
  const untracked = await trackedSetup(t, (uri) => !uri.endsWith('/model.ts'))
  const doc = untracked.document('import { model } from "./model.ts";\nexport const value = model;\n')
  const hover = (setup) => setup.session.feature(doc, [doc.uri], (features) => features.hover(doc.text.indexOf('model;')))
  untracked.measure(() => hover(untracked))
  untracked.files.set(`${untracked.base}/model.ts`, 'export const model = "untracked";')
  const rebuilt = untracked.measure(() => hover(untracked))
  assert.equal(rebuilt.result.displayString, 'const model: "untracked"')

  const unknown = await trackedSetup(t)
  hover(unknown)
  const warm = unknown.measure(() => hover(unknown))
  unknown.files.set(`${unknown.base}/model.ts`, 'export const model = "unknown";')
  unknown.state.unknown = true
  const reset = unknown.measure(() => hover(unknown))
  assert.equal(reset.result.displayString, 'const model: "unknown"')
  assert(reset.reads > warm.reads, `unknown changes read ${reset.reads} entries, warm read ${warm.reads}`)
})

const renameFile = (base, oldName, newName, isFolder = false) => ({ isFolder, newUri: `${base}/${newName}`, oldUri: `${base}/${oldName}` })

// Applies rename edits the way the editor does: rename first, then edit by offset.
const applyRename = (files, renames, edits) => {
  for (const { newUri, oldUri } of renames) {
    for (const [uri, text] of [...files]) {
      if (uri !== oldUri && !uri.startsWith(`${oldUri}/`)) continue
      files.delete(uri)
      files.set(newUri + uri.slice(oldUri.length), text)
    }
  }
  for (const { edits: changes, uri } of edits) {
    let text = files.get(uri)
    assert.notEqual(text, undefined, `edited file ${uri} must exist after the rename`)
    for (const { deleted, inserted, offset } of changes.toSorted((left, right) => right.offset - left.offset)) {
      text = text.slice(0, offset) + inserted + text.slice(offset + deleted)
    }
    files.set(uri, text)
  }
}

test('TS7 file rename updates importers and keeps quotes, extension style and package imports', async (t) => {
  const { base, files, session } = await setup(t)
  files.set(`${base}/a.ts`, `import { model } from './model'\nimport type { M } from "./model.js"\nimport { dependency } from 'example'\n`)
  files.set(`${base}/b.ts`, `export * from './model.ts'\nconst later = import('./model')\nconst text = './model'\n`)
  files.set(`${base}/c.ts`, `/// <reference path="model.ts" />\nimport './missing'\nimport { later } from './b'\n`)
  const renames = [renameFile(base, 'model.ts', 'renamed.ts')]
  const edits = session.fileRenameEdits(renames, [])
  assert.deepEqual(edits.map((edit) => edit.uri).toSorted(), [`${base}/a.ts`, `${base}/b.ts`, `${base}/c.ts`])
  applyRename(files, renames, edits)
  assert.equal(
    files.get(`${base}/a.ts`),
    `import { model } from './renamed'\nimport type { M } from "./renamed.js"\nimport { dependency } from 'example'\n`,
  )
  assert.equal(files.get(`${base}/b.ts`), `export * from './renamed.ts'\nconst later = import('./renamed')\nconst text = './model'\n`)
  assert.equal(files.get(`${base}/c.ts`), `/// <reference path="renamed.ts" />\nimport './missing'\nimport { later } from './b'\n`)
})

test('TS7 file move updates the imports of the moved file and of its importers', async (t) => {
  const { base, files, session } = await setup(t)
  files.set(
    `${base}/src/a.ts`,
    `import { model } from '../model.ts'\nimport { b } from './b.ts'\nimport { dependency } from 'example'\nexport const a = 1\n`,
  )
  files.set(`${base}/src/b.ts`, `import { a } from './a.ts'\nexport const b = 1\n`)
  const renames = [renameFile(base, 'src/a.ts', 'src/deep/a.ts')]
  applyRename(files, renames, session.fileRenameEdits(renames, []))
  assert.equal(
    files.get(`${base}/src/deep/a.ts`),
    `import { model } from '../../model.ts'\nimport { b } from '../b.ts'\nimport { dependency } from 'example'\nexport const a = 1\n`,
  )
  assert.equal(files.get(`${base}/src/b.ts`), `import { a } from './deep/a.ts'\nexport const b = 1\n`)
  const moved = { text: files.get(`${base}/src/deep/a.ts`), uri: `${base}/src/deep/a.ts` }
  session.handleFileChanges({ renamed: renames.map(({ newUri, oldUri }) => [oldUri, newUri]) })
  assert.deepEqual(
    session.diagnostics(moved, [moved.uri]).filter((item) => item.code === 2307),
    [],
  )
})

test('TS7 folder rename updates only imports that cross its boundary', async (t) => {
  const { base, files, session } = await setup(t)
  files.set(`${base}/lib/index.ts`, `export * from './inner.ts'\n`)
  files.set(`${base}/lib/inner.ts`, `import { model } from '../model.ts'\nexport const inner = 1\n`)
  files.set(`${base}/main.ts`, `import { inner } from './lib'\nimport { inner as other } from './lib/inner.ts'\n`)
  files.set(`${base}/library.ts`, `import { model } from './model.ts'\n`)
  const renames = [renameFile(base, 'lib', 'core/shared', true)]
  const edits = session.fileRenameEdits(renames, [])
  assert.deepEqual(edits.map((edit) => edit.uri).toSorted(), [`${base}/core/shared/inner.ts`, `${base}/main.ts`])
  applyRename(files, renames, edits)
  assert.equal(files.get(`${base}/core/shared/index.ts`), `export * from './inner.ts'\n`)
  assert.equal(files.get(`${base}/core/shared/inner.ts`), `import { model } from '../../model.ts'\nexport const inner = 1\n`)
  assert.equal(files.get(`${base}/main.ts`), `import { inner } from './core/shared'\nimport { inner as other } from './core/shared/inner.ts'\n`)
})

test('TS7 file rename computes offsets from unsaved editors and batches several files', async (t) => {
  const { base, files, session } = await setup(t)
  files.set(`${base}/one.ts`, `export const one = 1\n`)
  files.set(`${base}/two.ts`, `import { one } from './one.ts'\nexport const two = one\n`)
  files.set(`${base}/user.ts`, `import { one } from './one.ts'\n`)
  const user = { text: `// unsaved ü\nimport { two } from './two.ts'\nimport { one } from './one.ts'\n`, uri: `${base}/user.ts` }
  const renames = [renameFile(base, 'one.ts', 'group/one.ts'), renameFile(base, 'two.ts', 'group/two.ts')]
  const edits = session.fileRenameEdits(renames, [user])
  assert.deepEqual(
    edits.map((edit) => edit.uri),
    [user.uri],
  )
  const editor = new Map([[user.uri, user.text]])
  applyRename(editor, [], edits)
  assert.equal(editor.get(user.uri), `// unsaved ü\nimport { two } from './group/two.ts'\nimport { one } from './group/one.ts'\n`)
  // The unsaved text must not leak into later requests.
  assert.equal(files.get(user.uri), `import { one } from './one.ts'\n`)
})

test('TS7 file rename handles index files, output extensions and files without a project', async (t) => {
  const { base, files, session } = await setup(t)
  files.set(`${base}/lib/index.ts`, `export const lib = 1\n`)
  files.set(`${base}/main.ts`, `import { lib } from './lib'\nimport { lib as other } from "./lib/index.js"\n`)
  const renames = [renameFile(base, 'lib/index.ts', 'lib/entry.ts')]
  applyRename(files, renames, session.fileRenameEdits(renames, []))
  assert.equal(files.get(`${base}/main.ts`), `import { lib } from './lib/entry'\nimport { lib as other } from "./lib/entry.js"\n`)
  files.delete(`${base}/tsconfig.json`)
  session.handleFileChanges({ deleted: [`${base}/tsconfig.json`] })
  const move = [renameFile(base, 'main.ts', 'app/main.ts')]
  applyRename(files, move, session.fileRenameEdits(move, []))
  assert.equal(files.get(`${base}/app/main.ts`), `import { lib } from '../lib/entry'\nimport { lib as other } from "../lib/entry.js"\n`)
})

test('TS7 file rename ignores files that are not sources', async (t) => {
  const { base, files, session } = await setup(t)
  files.set(`${base}/docs/readme.md`, `# readme`)
  assert.deepEqual(session.fileRenameEdits([renameFile(base, 'docs/readme.md', 'readme.md')], []), [])
  assert.deepEqual(session.fileRenameEdits([renameFile(base, 'docs', 'documentation', true)], []), [])
})

test('TS7 moved open documents stop resolving at their old location', async (t) => {
  const { base, files, session } = await setup(t)
  const importer = { text: `import { added } from './folder/added.ts'\nadded\n`, uri: `${base}/importer.ts` }
  const oldUser = { text: `import { added } from './added.ts'\nadded\n`, uri: `${base}/old.ts` }
  const text = 'export const added = 1\n// unsaved\n'
  files.set(`${base}/added.ts`, 'export const added = 1\n')
  files.set(importer.uri, importer.text)
  files.set(oldUser.uri, oldUser.text)
  const missing = (document, openUris) => session.diagnostics(document, openUris).filter((item) => item.code === 2307).length
  session.diagnostics({ text, uri: `${base}/added.ts` }, [`${base}/added.ts`])
  assert.equal(missing(importer, [importer.uri, `${base}/added.ts`]), 1)
  assert.equal(missing(oldUser, [oldUser.uri, `${base}/added.ts`]), 0)
  files.delete(`${base}/added.ts`)
  files.set(`${base}/folder/added.ts`, 'export const added = 1\n')
  const openUris = [importer.uri, oldUser.uri, `${base}/folder/added.ts`]
  assert.equal(missing(oldUser, openUris), 0, 'the unsaved override hides the move until it is reported')
  session.handleFileChanges({ renamed: [[`${base}/added.ts`, `${base}/folder/added.ts`]] })
  assert.equal(missing(oldUser, openUris), 1)
  assert.equal(missing(importer, openUris), 0)
})

test('TS7 file rename finds importers through a referenced project', async (t) => {
  const { base, files, session } = await setup(t)
  files.set(`${base}/tsconfig.json`, '{"files":[],"references":[{"path":"./tsconfig.app.json"}]}')
  files.set(
    `${base}/tsconfig.app.json`,
    '{"compilerOptions":{"composite":true,"module":"esnext","moduleResolution":"bundler","types":[]},"include":["src"]}',
  )
  files.set(`${base}/src/a.ts`, 'export const a = 1\n')
  files.set(`${base}/src/main.ts`, `import { a } from './a'\n`)
  const renames = [renameFile(base, 'src/a.ts', 'src/lib/a.ts')]
  applyRename(files, renames, session.fileRenameEdits(renames, []))
  assert.equal(files.get(`${base}/src/main.ts`), `import { a } from './lib/a'\n`)
})

test('TS7 reused snapshots observe renames that the watcher did not report yet', async (t) => {
  const { base, document, files, session, state } = await trackedSetup(t)
  const main = document('import { model } from "./model.ts";\nexport const value = model;\n')
  const codes = (doc, openUris) => session.diagnostics(doc, openUris).map((item) => item.code)
  files.set(main.uri, main.text)
  assert.deepEqual(codes(main, [main.uri]), [])
  for (const [oldName, newName] of [
    ['model.ts', 'data.ts'],
    ['data.ts', 'lib/data.ts'],
  ]) {
    const renames = [renameFile(base, oldName, newName)]
    const current = document(files.get(main.uri))
    applyRename(files, renames, session.fileRenameEdits(renames, [current]))
    session.handleFileChanges({ renamed: renames.map(({ newUri, oldUri }) => [oldUri, newUri]) })
    // The previous import is broken, the updated one resolves.
    assert.deepEqual(codes(current, [main.uri]), [2307])
    assert.deepEqual(codes(document(files.get(main.uri)), [main.uri]), [])
  }
  assert.match(files.get(main.uri), /from ".\/lib\/data.ts"/)
  assert.deepEqual(state.changes, [])
})

test('TS7 saved documents need no new diagnostics and are read from the disk after closing', async (t) => {
  const { base, files, session } = await setup(t)
  const main = { text: `import { value } from './value.ts'\nvalue\n`, uri: `${base}/main.ts` }
  const value = { text: 'export const old = 1\n', uri: `${base}/value.ts` }
  files.set(main.uri, main.text)
  files.set(value.uri, '')
  session.diagnostics(value, [main.uri, value.uri])
  const missingExports = (openUris) => session.diagnostics(main, openUris).filter((item) => item.code === 2305).length
  assert.equal(missingExports([main.uri, value.uri]), 1)
  // Saved and closed before the latest text was analyzed.
  files.set(value.uri, 'export const value = 1\n')
  assert.equal(session.handleFileChanges({ changed: [value.uri] }), false)
  assert.equal(missingExports([main.uri]), 0)
  files.set(`${base}/created.ts`, 'export {}\n')
  assert.equal(session.handleFileChanges({ changed: [main.uri, `${base}/created.ts`] }), true)
  assert.equal(session.handleFileChanges({ deleted: [`${base}/created.ts`] }), true)
})
