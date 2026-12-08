import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// The MCP server (`npm run build:mcp`): src/mcp/main.ts and everything it imports, the SDK
// included, bundled into one Node file with a shebang, dist-mcp/study-dom-mcp.js. A build of its
// own: nothing of it reaches the web or desktop builds, and it shares only the vault code with them.

const version = (
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string
  }
).version

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  ssr: {
    // One file to run with `node`: no package of node_modules is left outside it.
    noExternal: true,
    target: 'node',
  },
  build: {
    ssr: 'src/mcp/main.ts',
    outDir: 'dist-mcp',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
    copyPublicDir: false,
    rolldownOptions: {
      output: {
        format: 'es',
        entryFileNames: 'study-dom-mcp.js',
        codeSplitting: false,
        banner: '#!/usr/bin/env node',
      },
    },
  },
})
