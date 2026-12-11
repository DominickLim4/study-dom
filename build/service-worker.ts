import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Plugin } from 'vite'
import type { BuildFile, BuildManifest, FileGroup } from '../src/service-worker/protocol.ts'
import { RUNNER_HOST_FILE } from './sandbox-scripts.ts'

// Writes the service worker (sw.js) after the build: every file of dist/ with its SHA-256, its
// size and the part of the app it belongs to, bundled into the worker's script. The script
// changes whenever any file changes, which is how browsers notice a new version.

const root = fileURLToPath(new URL('..', import.meta.url))
const src = join(root, 'src')
const workerEntry = join(src, 'service-worker', 'sw.ts')

/**
 * Modules loaded on demand that every start of the app loads anyway (the event log, the focus
 * timer in the top bar) or that the first screen may need (the pane dividers, for a saved layout
 * of two panes), and Tarefas' screen, which opens offline without a visit before: they belong to
 * the shell. The offline end-to-end test checks that nothing else loads at start.
 */
const STARTUP_MODULES = [
  'src/app/event-log.ts',
  'src/features/focus/index.ts',
  'src/app/panes/Split.tsx',
  'src/features/tasks/route.tsx',
]

/**
 * Files loaded on demand without a script of their own (the faces notes and created themes may
 * use: stylesheets and their font files), by the package they come from.
 */
const LAZY_PACKAGES: { group: FileGroup; sources: RegExp }[] = [
  {
    group: 'fonts',
    sources:
      /@fontsource(?:-variable)?\/(?:fraunces|newsreader|bricolage-grotesque|nunito|quicksand|fredoka|comfortaa|cormorant-garamond|playfair-display|eb-garamond|dm-serif-display|caveat)\//u,
  },
]

/** Parts fetched on first use, in the order they claim shared files. */
const LAZY_GROUPS: { group: FileGroup; modules: RegExp }[] = [
  { group: 'python', modules: /src\/runner\/assets-py\.ts$/u },
  { group: 'code', modules: /(\/CodeEditor\.tsx|src\/runner\/assets-js\.ts)$/u },
  { group: 'drawings', modules: /src\/features\/drawings\/index\.ts$/u },
  { group: 'notes', modules: /src\/features\/notes\/index\.ts$/u },
]

interface ChunkFacts {
  imports: string[]
  dynamicImports: string[]
  facade: string | null
  entry: boolean
  code: string
  /** Stylesheets and files the chunk imports, as Vite records them. */
  linked: string[]
}

interface AssetFacts {
  /** The files a stylesheet points at (its fonts). */
  linked: string[]
  /** The source files the asset was made from. */
  sources: string[]
}

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? listFiles(path) : [path]
  })
}

function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Assigns each file of the bundle to a part of the app by following the import graph. */
function groupFiles(chunks: Map<string, ChunkFacts>, assets: Map<string, AssetFacts>) {
  const owner = new Map<string, FileGroup>()
  // Stylesheets are named in the code of the chunks that load others on demand (their preload
  // lists), so only files that are not stylesheets are found by name: a worker, the wasm.
  const namedInCode = [...assets.keys()]
    .filter((fileName) => !fileName.endsWith('.css'))
    .map((fileName) => ({ fileName, base: basename(fileName) }))

  const claimAsset = (fileName: string, group: FileGroup) => {
    if (owner.has(fileName)) return
    owner.set(fileName, group)
    for (const next of assets.get(fileName)?.linked ?? []) claimAsset(next, group)
  }
  const claim = (fileName: string, group: FileGroup, followDynamic: boolean) => {
    const chunk = chunks.get(fileName)
    if (chunk === undefined || owner.has(fileName)) return
    owner.set(fileName, group)
    for (const linked of chunk.linked) claimAsset(linked, group)
    for (const { fileName: asset, base } of namedInCode) {
      if (chunk.code.includes(base)) claimAsset(asset, group)
    }
    for (const next of chunk.imports) claim(next, group, followDynamic)
    if (followDynamic) for (const next of chunk.dynamicImports) claim(next, group, followDynamic)
  }
  const byFacade = (test: (facade: string) => boolean) =>
    [...chunks].filter(([, chunk]) => chunk.facade !== null && test(chunk.facade))

  for (const [fileName, chunk] of chunks) if (chunk.entry) claim(fileName, 'shell', false)
  for (const module of STARTUP_MODULES) {
    const path = join(root, module).split(sep).join('/')
    const found = byFacade((facade) => facade.split(sep).join('/') === path)
    if (found.length === 0) throw new Error(`service worker: no chunk for ${module}`)
    for (const [fileName] of found) claim(fileName, 'shell', false)
  }
  for (const { group, modules } of LAZY_GROUPS) {
    const found = byFacade((facade) => modules.test(facade.split(sep).join('/')))
    if (found.length === 0) throw new Error(`service worker: no chunk for the ${group} group`)
    for (const [fileName] of found) claim(fileName, group, true)
  }
  for (const { group, sources } of LAZY_PACKAGES) {
    const found = [...assets].filter(([, asset]) =>
      asset.sources.some((source) => sources.test(source.split(sep).join('/'))),
    )
    if (found.length === 0) throw new Error(`service worker: no files for the ${group} group`)
    for (const [fileName] of found) claimAsset(fileName, group)
  }
  return owner
}

function groupOf(path: string, owner: Map<string, FileGroup>): FileGroup {
  // The code runner's host document is named in the runner's code, which more than one part
  // loads; each of them needs it, so it is stored with the shell.
  if (path === RUNNER_HOST_FILE) return 'shell'
  const known = owner.get(path)
  if (known !== undefined) return known
  if (path === 'index.html' || path === 'manifest.webmanifest' || path.startsWith('icons/')) {
    return 'shell'
  }
  if (path.startsWith('excalidraw/')) return 'drawings'
  return 'other'
}

function report(files: BuildFile[]): string {
  const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(2)} MB`
  const lines = new Map<FileGroup, { count: number; bytes: number }>()
  for (const file of files) {
    const line = lines.get(file.group) ?? { count: 0, bytes: 0 }
    line.count += 1
    line.bytes += file.size
    lines.set(file.group, line)
  }
  return [...lines]
    .map(
      ([group, line]) =>
        `  ${group.padEnd(9)} ${String(line.count).padStart(4)} files ${mb(line.bytes)}`,
    )
    .join('\n')
}

export function serviceWorker(options: {
  version: string
  /** The worker's source; the migration test builds the released worker of an older version. */
  entry?: string
}): Plugin {
  let enabled = false
  let outDir = ''
  let minify = true
  const chunks = new Map<string, ChunkFacts>()
  const assets = new Map<string, AssetFacts>()

  return {
    name: 'study-dom-service-worker',
    apply: 'build',
    configResolved(config) {
      // Only the app's own build: the storage harness reuses this configuration with another root.
      enabled = resolve(config.root) === resolve(root)
      outDir = resolve(config.root, config.build.outDir)
      minify = config.build.minify !== false
    },
    generateBundle(_options, bundle) {
      if (!enabled) return
      chunks.clear()
      assets.clear()
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') {
          chunks.set(item.fileName, {
            imports: item.imports,
            dynamicImports: item.dynamicImports,
            facade: item.facadeModuleId,
            entry: item.isEntry,
            code: item.code,
            linked: [
              ...(item.viteMetadata?.importedCss ?? []),
              ...(item.viteMetadata?.importedAssets ?? []),
            ],
          })
        } else {
          assets.set(item.fileName, {
            linked: [...(item.viteMetadata?.importedAssets ?? [])],
            sources: [...item.originalFileNames],
          })
        }
      }
    },
    async closeBundle() {
      if (!enabled) return
      const entries = [...chunks].filter(([, chunk]) => chunk.entry).map(([fileName]) => fileName)
      const entry = entries[0]
      if (entries.length !== 1 || entry === undefined) {
        throw new Error('service worker: the app must have exactly one entry chunk')
      }
      const owner = groupFiles(chunks, assets)
      const files: BuildFile[] = listFiles(outDir)
        .map((path) => ({ path: relative(outDir, path).split(sep).join('/'), full: path }))
        .filter(({ path }) => path !== 'sw.js')
        .map(({ path, full }) => {
          const bytes = readFileSync(full)
          return { path, sha256: sha256(bytes), size: bytes.length, group: groupOf(path, owner) }
        })
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
      const buildId = sha256(
        `${options.version}\n${files.map((file) => `${file.path} ${file.sha256}`).join('\n')}`,
      ).slice(0, 16)
      const manifest: BuildManifest = { version: options.version, build: buildId, entry, files }

      const result = await build({
        configFile: false,
        logLevel: 'warn',
        publicDir: false,
        resolve: { alias: { '@': src } },
        define: { __BUILD_MANIFEST__: JSON.stringify(manifest) },
        build: {
          write: false,
          minify,
          sourcemap: false,
          reportCompressedSize: false,
          lib: { entry: options.entry ?? workerEntry, formats: ['iife'], name: 'studyDomWorker' },
        },
      })
      const outputs = (Array.isArray(result) ? result : [result]) as {
        output: { type: string; code?: string }[]
      }[]
      const code = outputs
        .flatMap((output) => output.output)
        .find((item) => item.type === 'chunk')?.code
      if (code === undefined) throw new Error('service worker: the worker did not bundle')
      writeFileSync(join(outDir, 'sw.js'), code)
      this.environment.logger.info(
        `\nservice worker: build ${buildId}, ${String(files.length)} files\n${report(files)}`,
      )
    },
  }
}
