import { defineConfig } from 'eslint/config'
import * as config from '@lvce-editor/eslint-config'

export default defineConfig([
  ...config.default,
  {
    // Development worker bundle written by npm run build (gitignored)
    ignores: ['typescriptWorkerMain.js'],
  },
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/prefer-readonly-parameter-types': 'off',
    },
  },
  {
    // The extension and worker wrap the untyped tsserver protocol and the LVCE extension API; typing every
    // any and ts-comment is a separate migration. Many conditions also guard runtime payloads that the
    // declared types treat as always present.
    files: ['packages/{extension,typescript-worker}/**/*.ts'],
    rules: {
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unnecessary-condition': 'off',
    },
  },
  {
    files: ['packages/**/test/**/*.ts'],
    rules: {
      'jest/no-disabled-tests': 'off',
      'jest/no-restricted-jest-methods': 'off',
      'sonarjs/function-return-type': 'off',
      'sonarjs/no-identical-functions': 'off',
      'unicorn/consistent-function-scoping': 'off',
      'unicorn/no-global-object-property-assignment': 'off',
    },
  },
  {
    files: ['packages/{e2e,e2e-integration}/**/*.ts'],
    rules: {
      'e2e/prefer-filesystem-set-files': 'off',
    },
  },
  {
    // Trace and cache harness tests poll extension commands that return JSON (performance traces, cache
    // statistics, files written by npm). There is no DOM state for expect(...) to retry on.
    files: [
      'packages/e2e/src/typescript.alt-hover-backlog.ts',
      'packages/e2e/src/typescript.diagnostics-install-dependencies-problems-action.ts',
      'packages/e2e/src/typescript.diagnostics-install-dependencies.ts',
      'packages/e2e/src/typescript.disk-watching-ancestor-config.ts',
      'packages/e2e/src/typescript.disk-watching.ts',
      'packages/e2e/src/typescript.file-cache-node-modules.ts',
      'packages/e2e/src/typescript.file-cache.ts',
      'packages/e2e/src/typescript.hover-namespace-import.ts',
      'packages/e2e/src/typescript.performance-trace-cache.ts',
      'packages/e2e/src/typescript.performance-trace.ts',
      'packages/e2e/src/typescript.project-lifecycle.ts',
      'packages/e2e/src/typescript.threejs-warm-edits.ts',
    ],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      'e2e/no-manual-retry': 'off',
      'e2e/no-timeouts': 'off',
    },
  },
  {
    // e2e-integration has no package.json: prepare.mjs copies it into a pinned lvce-editor checkout,
    // which provides @lvce-editor/test-with-playwright.
    files: ['packages/e2e-integration/**/*.ts'],
    rules: {
      'n/no-extraneous-import': 'off',
    },
  },
  {
    files: ['packages/{extension,typescript-worker}/src/parts/GetParameterListParts/GetParameterListParts.ts'],
    rules: {
      'sonarjs/cognitive-complexity': 'off',
      'unicorn/no-break-in-nested-loop': 'off',
    },
  },
  {
    // The pinned application supplies its own Node runtime.
    files: ['.github/workflows/integration.yml'],
    rules: { 'github-actions/node-version-file': 'off', 'github-actions/on': 'off' },
  },
])
