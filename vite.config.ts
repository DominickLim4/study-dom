import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string }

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

export default defineConfig({
  // Relative asset URLs let one build run under any subpath (GitHub Pages) or a desktop shell.
  base: './',
  plugins: [react(), excalidrawFonts()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
