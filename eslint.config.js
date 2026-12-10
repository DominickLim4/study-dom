import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { includeIgnoreFile } from '@eslint/compat'
import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'

// Module boundaries. Imports that cross a folder inside src/ must use the '@/' alias,
// so every rule below can match on the import specifier alone.
// A '..' segment anywhere ('../x', './../x', './a/../../x') leaves the folder.
const parentRelative = {
  regex: '(^|/)\\.\\.(/|$)',
  message: "Import from another folder through the '@/' alias so module boundaries can be checked.",
}
const platformAdapter = {
  regex: '^@/platform/(?!types$)',
  message: 'Only src/app chooses a platform adapter. Depend on @/platform/types instead.',
}
// Tests may run against the in-memory adapter and the shared contract helpers, never the browser one.
const platformAdapterInTests = {
  regex: '^@/platform/(?!types$|memory/memory$|testing/[^/]+$)',
  message:
    'Tests may use the memory adapter and @/platform/testing; only src/app chooses a real one.',
}
// The desktop shell is reached only through the platform port: one folder knows Tauri.
const tauriOnly = {
  regex: '^@tauri-apps/',
  message: 'Only src/platform/tauri talks to Tauri; the rest of the app uses the Platform port.',
}
const appShell = {
  regex: '^@/app(/|$)',
  message: 'Only src/main.tsx and src/app itself may import the app shell.',
}
// The MCP server is a program of its own (`npm run build:mcp`), run by Node: nothing of the app
// imports it, and its SDK stays in it.
const mcpOnly = [
  { regex: '^@/mcp(/|$)', message: 'src/mcp is the MCP server; the app does not import it.' },
  { regex: '^@modelcontextprotocol/', message: 'Only src/mcp uses the MCP SDK.' },
]
// The Node adapter uses Node's file system: only the server (and platform's own tests) take it.
const nodeOnly = {
  regex: '^@/platform/node(/|$)',
  message: 'Only src/mcp and src/platform use the Node adapter; it does not run in a page.',
}

function restrictImports(files, patterns, { tauri = false, mcp = false, node = false } = {}) {
  return {
    files,
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            parentRelative,
            ...(tauri ? [] : [tauriOnly]),
            ...(mcp ? [] : mcpOnly),
            ...(mcp || node ? [] : [nodeOnly]),
            ...patterns,
          ],
        },
      ],
    },
  }
}

// no-restricted-imports cannot see dynamic import(), so project modules must be imported statically
// wherever a boundary applies.
const noDynamicProjectImports = {
  'no-restricted-syntax': [
    'error',
    {
      selector: 'ImportExpression > Literal.source[value=/^@\\u002F|(^|\\u002F)\\.\\.(\\u002F|$)/]',
      message: 'Import project modules statically so the boundary rules can check them.',
    },
    {
      selector: 'ImportExpression > :not(Literal).source',
      message: 'Dynamic import() needs a string literal so the boundary rules can check it.',
    },
  ],
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const featuresDir = join(import.meta.dirname, 'src', 'features')
const featureNames = existsSync(featuresDir)
  ? readdirSync(featuresDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  : []

export default defineConfig(
  includeIgnoreFile(join(import.meta.dirname, '.gitignore')),

  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-restricted-imports': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
  },
  // Scripts the Mac app's probe build runs inside its window (scripts/macos-probe).
  {
    files: ['scripts/macos-probe/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: Object.fromEntries(
        [
          'window',
          'document',
          'location',
          'performance',
          'setTimeout',
          'getComputedStyle',
          'URL',
          'URLSearchParams',
          'Blob',
          'Image',
          'atob',
        ].map((name) => [name, 'readonly']),
      ),
    },
  },

  // What build/assemble-pages.ts puts at the site's root: a service worker, and a script inline in
  // the site's pages. Plain scripts, served as they are.
  {
    files: ['deploy/root/sw.js'],
    languageOptions: {
      sourceType: 'script',
      globals: Object.fromEntries(
        ['self', 'caches', 'BroadcastChannel', 'URL', 'setTimeout', 'clearTimeout', 'console'].map(
          (name) => [name, 'readonly'],
        ),
      ),
    },
  },
  {
    files: ['deploy/root/head-redirect.js'],
    languageOptions: {
      sourceType: 'script',
      globals: Object.fromEntries(
        ['window', 'location', 'navigator'].map((name) => [name, 'readonly']),
      ),
    },
  },
  // Released files of v0.26.0, kept byte for byte for the migration test: never edited.
  { ignores: ['e2e/migration/legacy/**'] },
  // The marketing site is a project of its own (Astro, its own package.json and checks: see
  // site/README.md); the app's rules and TypeScript projects do not cover it.
  { ignores: ['site/**'] },

  restrictImports(['src/**/*.{ts,tsx}'], []),
  restrictImports(['src/platform/**/*.{ts,tsx}'], [appShell], { node: true }),
  restrictImports(['src/platform/tauri/**/*.{ts,tsx}'], [appShell], { tauri: true, node: true }),
  {
    ...restrictImports(['src/**/*.{ts,tsx}'], [platformAdapter, appShell]),
    ignores: ['src/main.tsx', 'src/app/**', 'src/platform/**', 'src/mcp/**'],
  },
  // The MCP server: the vault's domain code over the Node adapter, and nothing of the app.
  restrictImports(
    ['src/mcp/**/*.{ts,tsx}'],
    [
      {
        regex: '^@/(?!mcp(/|$)|vault(/|$)|platform/(types|node/[^/]+)$)',
        message:
          'src/mcp may only import from itself, @/vault, @/platform/types and @/platform/node.',
      },
      {
        regex: '^react(-dom)?(/|$)',
        message: 'src/mcp has no UI and must not depend on React.',
      },
    ],
    { mcp: true },
  ),
  {
    ...restrictImports(
      ['src/mcp/**/*.test.ts', 'src/mcp/testing/**/*.ts'],
      [
        {
          regex: '^@/(?!mcp(/|$)|vault(/|$)|platform/(types|node/[^/]+|memory/memory)$)',
          message: 'Tests of src/mcp may also use the memory adapter, nothing else of the app.',
        },
      ],
      { mcp: true },
    ),
  },
  restrictImports(
    ['src/ui/**/*.{ts,tsx}'],
    [{ regex: '^@/(?!ui(/|$))', message: 'src/ui must not import anything else from src/.' }],
  ),
  restrictImports(
    ['src/vault/**/*.{ts,tsx}'],
    [
      {
        regex: '^@/(?!vault(/|$)|platform/types$)',
        message: 'src/vault may only import from itself and @/platform/types.',
      },
      {
        regex: '^react(-dom)?(/|$)',
        message: 'src/vault is pure domain code and must not depend on React.',
      },
    ],
  ),
  // Tests of the domain run against the in-memory adapter and the shared contract helpers;
  // production code in src/vault still sees only the port.
  restrictImports(
    ['src/vault/**/*.test.{ts,tsx}'],
    [
      {
        regex: '^@/(?!vault(/|$)|platform/(types|memory/memory|testing/[^/]+)$)',
        message:
          'Tests in src/vault may also use the memory adapter and @/platform/testing, nothing else.',
      },
      {
        regex: '^react(-dom)?(/|$)',
        message: 'src/vault is pure domain code and must not depend on React.',
      },
    ],
  ),
  // The code runner is bundled into its sandbox: it may only borrow types from the vault, never
  // code. The rest of the app reaches it through its entry point.
  {
    files: ['src/runner/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            parentRelative,
            {
              regex: '^@/(?!runner(/|$)|vault$)',
              message: 'src/runner imports nothing from the app except types from @/vault.',
            },
            {
              regex: '^@/vault$',
              allowTypeImports: true,
              message: 'src/runner may import types from @/vault, never code.',
            },
            {
              regex: '^react(-dom)?(/|$)',
              message: 'src/runner has no UI and must not depend on React.',
            },
          ],
        },
      ],
    },
  },
  // The kernel is what the shell and the modules share: the command registry and, later, the module
  // contract and the ports the shell implements. It knows neither the app, nor a feature, nor the
  // open vault; from the vault it borrows types only.
  restrictImports(
    ['src/kernel/**/*.{ts,tsx}'],
    [
      {
        regex: '^@/(?!kernel(/|$)|ui(/|$)|platform/types$|vault$)',
        message:
          'src/kernel may only import from itself, @/ui, @/platform/types and types from @/vault.',
      },
      {
        regex: '^@/vault$',
        allowTypeImports: true,
        message: 'src/kernel may import types from @/vault, never code.',
      },
    ],
  ),
  restrictImports(
    ['src/kernel/**/*.test.{ts,tsx}'],
    [
      {
        regex: '^@/(?!kernel(/|$)|ui(/|$)|platform/(types|memory/memory|testing/[^/]+)$|vault$)',
        message:
          'Tests in src/kernel may also use the memory adapter and @/platform/testing, nothing else.',
      },
      {
        regex: '^@/vault$',
        allowTypeImports: true,
        message: 'Tests in src/kernel may import types from @/vault, never code.',
      },
    ],
  ),
  {
    files: ['src/**/*.{ts,tsx}', 'e2e/**/*.ts', 'dev/**/*.{ts,tsx}'],
    ignores: ['src/runner/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^@/runner/',
              message: "Use the code runner through '@/runner' only.",
            },
          ],
        },
      ],
    },
  },
  // The development page of primitives shows src/ui and nothing else of the app.
  restrictImports(
    ['dev/primitives/**/*.tsx'],
    [{ regex: '^@/(?!ui(/|$))', message: 'The primitives page only shows src/ui.' }],
  ),
  // The open vault and the hooks features reach it through; src/app injects the platform.
  restrictImports(
    ['src/session/**/*.{ts,tsx}'],
    [
      {
        regex: '^@/(?!session(/|$)|vault(/|$)|platform/types$)',
        message: 'src/session may only import from itself, @/vault and @/platform/types.',
      },
    ],
  ),
  restrictImports(
    ['src/session/**/*.test.{ts,tsx}'],
    [
      {
        regex: '^@/(?!session(/|$)|vault(/|$)|platform/(types|memory/memory|testing/[^/]+)$)',
        message:
          'Tests in src/session may also use the memory adapter and @/platform/testing, nothing else.',
      },
    ],
  ),
  {
    files: ['src/vault/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...[
          'window',
          'document',
          'navigator',
          'location',
          'localStorage',
          'sessionStorage',
          'indexedDB',
        ].map((name) => ({
          name,
          message: 'src/vault is pure domain code and must not touch the DOM.',
        })),
      ],
    },
  },
  ...featureNames.map((name) =>
    restrictImports(
      [`src/features/${name}/**/*.{ts,tsx}`],
      [
        {
          regex: `^@/features/(?!${escapeRegExp(name)}(/|$))`,
          message:
            'Features must not import other features. Integrate through src/kernel or src/app.',
        },
        platformAdapter,
        appShell,
      ],
    ),
  ),
  ...featureNames.map((name) =>
    restrictImports(
      [`src/features/${name}/**/*.test.{ts,tsx}`],
      [
        {
          regex: `^@/features/(?!${escapeRegExp(name)}(/|$))`,
          message:
            'Features must not import other features. Integrate through src/kernel or src/app.',
        },
        platformAdapterInTests,
        appShell,
      ],
    ),
  ),
  {
    files: [
      'src/ui/**/*.{ts,tsx}',
      'src/vault/**/*.{ts,tsx}',
      'src/mcp/**/*.{ts,tsx}',
      'src/session/**/*.{ts,tsx}',
      'src/kernel/**/*.{ts,tsx}',
      'src/features/**/*.{ts,tsx}',
    ],
    rules: noDynamicProjectImports,
  },
)
