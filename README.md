# Language Features TypeScript

## Contributing

```sh
git clone git@github.com:lvce-editor/language-features-typescript.git &&
cd language-features-typescript &&
npm ci &&
npm test
```

## Updating imports on file move

Renaming or moving a TypeScript or JavaScript file, or a folder that contains such files, in the explorer updates the relative imports that point to it and the relative imports inside the moved files. Imports of packages and path aliases stay unchanged. Files with unsaved changes stay unsaved.

This is enabled by default. Set `"typescript.updateImportsOnFileMove.enabled": false` to rename files without changing any imports.

## Credits

This extension is based on https://github.com/microsoft/vscode/tree/main/extensions/typescript-language-features by Microsoft (License MIT)

### TypeScript 7

Set `"typescript.useTs7": true` and reload the window to use LVCE's bundled native TypeScript 7 language server. The default remains the TypeScript web worker. The native server requires a desktop or server host; a static browser deployment cannot launch it. Remote SSH and Remote Server workspaces always use the WebAssembly worker so TypeScript can read remote dependencies. Missing or unsupported native hosts report a language-server error.

The application owns the executable and its standard libraries. No native TypeScript executable is included in `extension.tar.br`. Native mode uses LSP completion, diagnostics, navigation, hover, signature help, rename, symbols, formatting and code actions when the server advertises support. Editor-specific brace, closing-tag, tab and selection providers are unavailable in this mode. Worker performance/cache commands apply only to the default backend. Reloading also disposes the previous server.
