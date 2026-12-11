import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { DESKTOP_MODE, desktopShell } from './build/desktop-shell.ts'
import { sandboxScripts } from './build/sandbox-scripts.ts'
import { serviceWorker } from './build/service-worker.ts'
import { webShell } from './build/web-shell.ts'

const packageVersion = (
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string
  }
).version
// The end-to-end test of updates builds the app a second time under another version.
const version = process.env['STUDY_DOM_VERSION'] ?? packageVersion

/**
 * Excalidraw's fonts, served by the app itself under `excalidraw/fonts/` (the drawings feature
 * points Excalidraw there): copied into the build, and served from node_modules in development.
 * Without them Excalidraw would fetch its fonts from a public CDN.
 */
function excalidrawFonts(): Plugin {
  const source = fileURLToPath(
    new URL('./node_modules/@excalidraw/excalidraw/dist/prod/fonts', import.meta.url),
  )
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? files(path) : [path]
    })
  const PREFIX = '/excalidraw/fonts/'
  return {
    name: 'excalidraw-fonts',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? '/', 'http://localhost').pathname
        const at = url.indexOf(PREFIX)
        if (at === -1) {
          next()
          return
        }
        const path = join(source, decodeURIComponent(url.slice(at + PREFIX.length)))
        if (
          !path.startsWith(source + sep) ||
          !statSync(path, { throwIfNoEntry: false })?.isFile()
        ) {
          next()
          return
        }
        response.setHeader('content-type', 'font/woff2')
        response.end(readFileSync(path))
      })
    },
    generateBundle() {
      for (const path of files(source)) {
        this.emitFile({
          type: 'asset',
          fileName: `excalidraw/fonts/${relative(source, path).split(sep).join('/')}`,
          source: readFileSync(path),
        })
      }
    },
  }
}

const src = fileURLToPath(new URL('./src', import.meta.url))

export default defineConfig({
  // Relative asset URLs let one build run under any subpath (GitHub Pages). The desktop build
  // (`--mode desktop`) is served at '/' of its shell, and has no service worker.
  base: './',
  plugins: [
    react(),
    excalidrawFonts(),
    sandboxScripts(),
    desktopShell(),
    webShell(),
    {
      ...serviceWorker({ version }),
      apply: (_config, env) => env.command === 'build' && env.mode !== DESKTOP_MODE,
    },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: {
      '@': src,
    },
  },
  build: {
    rolldownOptions: {
      treeshake: {
        // The vault is pure domain code: importing a module of it does nothing by itself. Saying
        // so lets the build leave out of the first load what '@/vault' re-exports but the first
        // screens never use (the YAML library, the event schemas).
        moduleSideEffects: (id: string) =>
          !id
            .split(sep)
            .join('/')
            .startsWith(`${src.split(sep).join('/')}/vault/`),
      },
      output: {
        // Left alone, the build gives each icon and each small vault module of the first load a
        // file of its own (one per set of screens sharing it): dozens of files of a few hundred
        // bytes. These groups join them, and the modules they depend on, into two files. The tag
        // '$initial' keeps each group to modules the first load already carries, so nothing loaded
        // on demand moves into it, and a screen loaded later finds the files already there.
        codeSplitting: {
          groups: [
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/u, tags: ['$initial'] },
            { name: 'vault', test: /[\\/]src[\\/](vault|platform)[\\/]/u, tags: ['$initial'] },
          ],
        },
      },
    },
  },
})
