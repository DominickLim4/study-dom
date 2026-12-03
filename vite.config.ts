import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { build, defineConfig, type Plugin } from 'vite'
import { serviceWorker } from './build/service-worker.ts'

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

/**
 * `import source from './x.ts?sandbox-script'` gives the module bundled on its own, dependencies
 * included, as the text of one classic script. The code runner's sandbox has an opaque origin and
 * no network, so it cannot load scripts from the app: the page hands it these texts instead. The
 * same bundling runs in the dev server, the tests and the build.
 */
function sandboxScripts(): Plugin {
  const suffix = '?sandbox-script'
  const prefix = '\0sandbox-script:'
  let production = false
  return {
    name: 'study-dom-sandbox-scripts',
    enforce: 'pre',
    configResolved(config) {
      production = config.command === 'build'
    },
    async resolveId(source, importer) {
      if (!source.endsWith(suffix)) return null
      const resolved = await this.resolve(source.slice(0, -suffix.length), importer, {
        skipSelf: true,
      })
      return resolved === null ? null : prefix + resolved.id
    },
    async load(id) {
      if (!id.startsWith(prefix)) return null
      const entry = id.slice(prefix.length)
      const result = await build({
        configFile: false,
        logLevel: 'warn',
        publicDir: false,
        resolve: { alias: { '@': src } },
        build: {
          write: false,
          minify: production,
          sourcemap: false,
          reportCompressedSize: false,
          lib: { entry, formats: ['iife'], name: 'sandbox' },
          rolldownOptions: {
            // Node-only branches of Pyodide's loader; never taken in a browser.
            external: [/^node:/u, 'ws'],
          },
        },
      })
      const outputs = (Array.isArray(result) ? result : [result]) as {
        output: { type: string; code?: string; moduleIds?: string[] }[]
      }[]
      const chunks = outputs
        .flatMap((output) => output.output)
        .filter((item) => item.type === 'chunk')
      const chunk = chunks[0]
      if (chunks.length !== 1 || chunk?.code === undefined) {
        this.error(`${entry} must bundle into exactly one script`)
      }
      for (const moduleId of chunk.moduleIds ?? []) {
        if (!moduleId.startsWith('\0')) this.addWatchFile(moduleId)
      }
      // The frame's script is placed inside a <script> element of its document.
      if (/<\/script|<!--/iu.test(chunk.code)) {
        this.error(`${entry} contains text that would end its <script> element`)
      }
      return `export default ${JSON.stringify(chunk.code)}`
    },
  }
}

export default defineConfig({
  // Relative asset URLs let one build run under any subpath (GitHub Pages) or a desktop shell.
  base: './',
  plugins: [react(), excalidrawFonts(), sandboxScripts(), serviceWorker({ version })],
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
    },
  },
})
