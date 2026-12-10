// Build size, measured (npm run perf, or `node scripts/perf/bundle.ts` alone): builds dist/ with
// the app's own configuration plus a plugin that only watches the chunks, then reports every
// JS and CSS file (raw and gzip), what the first load downloads (the entry and its static
// imports), what the service worker caches in the background (group "shell") and what is
// loaded on demand, and which packages weigh most in the first load.
// Writes test-results/perf/bundle.json and test-results/perf/bundle.md.

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build, type Plugin } from 'vite'

const root = fileURLToPath(new URL('../..', import.meta.url))
const dist = join(root, 'dist')
const out = join(root, 'test-results', 'perf')

interface ChunkFacts {
  fileName: string
  entry: boolean
  dynamicEntry: boolean
  facade: string | null
  imports: string[]
  dynamicImports: string[]
  css: string[]
  /** Module id → bytes it takes in the chunk after tree-shaking (before minification). */
  modules: Record<string, number>
}

const chunks = new Map<string, ChunkFacts>()

const capture: Plugin = {
  name: 'perf-capture',
  apply: 'build',
  enforce: 'post',
  generateBundle(_options, bundle) {
    const items = Object.values(bundle)
    if (!items.some((item) => item.type === 'chunk' && item.isEntry)) return
    if (!items.some((item) => item.fileName === 'index.html')) return
    chunks.clear()
    for (const item of items) {
      if (item.type !== 'chunk') continue
      const modules: Record<string, number> = {}
      for (const [id, info] of Object.entries(item.modules)) modules[id] = info.renderedLength
      chunks.set(item.fileName, {
        fileName: item.fileName,
        entry: item.isEntry,
        dynamicEntry: item.isDynamicEntry,
        facade: item.facadeModuleId,
        imports: item.imports,
        dynamicImports: item.dynamicImports,
        css: [...(item.viteMetadata?.importedCss ?? [])],
        modules,
      })
    }
  },
}

await build({
  configFile: join(root, 'vite.config.ts'),
  root,
  plugins: [capture],
  logLevel: 'warn',
})

// ---- files ---------------------------------------------------------------------------------------

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? listFiles(path) : [path]
  })
}

interface FileFacts {
  path: string
  raw: number
  gzip: number
  kind: 'js' | 'css' | 'font' | 'wasm' | 'other'
  /** initial: the first load; shell: cached in the background; else the on-demand group. */
  load: string
}

const swText = readFileSync(join(dist, 'sw.js'), 'utf8')
const swGroup = new Map<string, string>()
for (const match of swText.matchAll(
  /\{path:`([^`]+)`,sha256:`[0-9a-f]+`,size:\d+,group:`(\w+)`\}/gu,
)) {
  swGroup.set(match[1] ?? '', match[2] ?? '')
}

const html = readFileSync(join(dist, 'index.html'), 'utf8')
const linked = [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/gu)].map((match) => match[1] ?? '')
const entry = [...chunks.values()].find((chunk) => chunk.entry)
if (entry === undefined) throw new Error('no entry chunk')

/** The entry, everything it imports statically, and their stylesheets. */
const initial = new Set<string>()
const visit = (fileName: string) => {
  const chunk = chunks.get(fileName)
  if (chunk === undefined || initial.has(fileName)) return
  initial.add(fileName)
  for (const css of chunk.css) initial.add(css)
  for (const next of chunk.imports) visit(next)
}
visit(entry.fileName)
for (const path of linked) if (/\.(js|css)$/u.test(path)) initial.add(path)

const kindOf = (path: string): FileFacts['kind'] =>
  path.endsWith('.js') || path.endsWith('.mjs')
    ? 'js'
    : path.endsWith('.css')
      ? 'css'
      : /\.(woff2?|ttf|otf)$/u.test(path)
        ? 'font'
        : path.endsWith('.wasm')
          ? 'wasm'
          : 'other'

const files: FileFacts[] = listFiles(dist)
  .map((full) => {
    const path = relative(dist, full).split(sep).join('/')
    const bytes = readFileSync(full)
    const load = initial.has(path) ? 'initial' : (swGroup.get(path) ?? 'other')
    return { path, raw: bytes.length, gzip: gzipSync(bytes).length, kind: kindOf(path), load }
  })
  .sort((a, b) => b.raw - a.raw)

// ---- what weighs in the first load ------------------------------------------------------------

function ownerOf(id: string): string {
  const path = id.split(sep).join('/').replace(/\?.*$/u, '')
  const at = path.lastIndexOf('/node_modules/')
  if (at !== -1) {
    const parts = path.slice(at + '/node_modules/'.length).split('/')
    return parts[0]?.startsWith('@') === true ? `${parts[0]}/${parts[1] ?? ''}` : (parts[0] ?? '')
  }
  const srcAt = path.indexOf('/src/')
  if (srcAt !== -1) {
    const parts = path.slice(srcAt + 1).split('/')
    return parts.length > 3 ? parts.slice(0, 3).join('/') : parts.slice(0, 2).join('/')
  }
  return path.startsWith('\0') ? '(virtual)' : path
}

const weights = new Map<string, number>()
for (const fileName of initial) {
  const chunk = chunks.get(fileName)
  if (chunk === undefined) continue
  for (const [id, length] of Object.entries(chunk.modules)) {
    const owner = ownerOf(id)
    weights.set(owner, (weights.get(owner) ?? 0) + length)
  }
}
const packages = [...weights]
  .map(([name, bytes]) => ({ name, bytes }))
  .sort((a, b) => b.bytes - a.bytes)

/** For each chunk of the first load: what it holds, the biggest owners first. */
const contents = [...initial]
  .map((fileName) => chunks.get(fileName))
  .filter((chunk): chunk is ChunkFacts => chunk !== undefined)
  .map((chunk) => {
    const owners = new Map<string, number>()
    for (const [id, length] of Object.entries(chunk.modules)) {
      owners.set(ownerOf(id), (owners.get(ownerOf(id)) ?? 0) + length)
    }
    return {
      file: chunk.fileName,
      facade: chunk.facade === null ? null : relative(root, chunk.facade).split(sep).join('/'),
      owners: [...owners]
        .map(([name, bytes]) => ({ name, bytes }))
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 6),
    }
  })

// ---- report --------------------------------------------------------------------------------------

const sum = (list: FileFacts[], key: 'raw' | 'gzip') =>
  list.reduce((total, file) => total + file[key], 0)
const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`
const groups = new Map<string, FileFacts[]>()
for (const file of files) {
  const list = groups.get(file.load) ?? []
  list.push(file)
  groups.set(file.load, list)
}

const lines: string[] = []
lines.push('# Tamanho do build', '')
lines.push('## Por carga', '')
lines.push(
  '| Carga | Arquivos | JS bruto | JS gzip | CSS bruto | CSS gzip | Tudo bruto | Tudo gzip |',
)
lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
for (const [load, list] of [...groups].sort((a, b) => sum(b[1], 'raw') - sum(a[1], 'raw'))) {
  const js = list.filter((file) => file.kind === 'js')
  const css = list.filter((file) => file.kind === 'css')
  lines.push(
    `| ${load} | ${String(list.length)} | ${kb(sum(js, 'raw'))} | ${kb(sum(js, 'gzip'))} | ${kb(sum(css, 'raw'))} | ${kb(sum(css, 'gzip'))} | ${kb(sum(list, 'raw'))} | ${kb(sum(list, 'gzip'))} |`,
  )
}
lines.push('', '## Primeiro carregamento (entrada e importações estáticas)', '')
lines.push('| Arquivo | Bruto | gzip |', '| --- | ---: | ---: |')
for (const file of files.filter((item) => item.load === 'initial')) {
  lines.push(`| ${file.path} | ${kb(file.raw)} | ${kb(file.gzip)} |`)
}
lines.push('', '## O que pesa no primeiro carregamento (bytes antes de minificar)', '')
lines.push('| Pacote ou pasta | Bytes |', '| --- | ---: |')
for (const item of packages.slice(0, 30)) lines.push(`| ${item.name} | ${kb(item.bytes)} |`)
lines.push('', '## Conteúdo de cada pedaço do primeiro carregamento', '')
lines.push('| Pedaço | Módulo de entrada | Maiores donos (bytes antes de minificar) |')
lines.push('| --- | --- | --- |')
for (const item of contents) {
  const owners = item.owners.map((owner) => `${owner.name} ${kb(owner.bytes)}`).join(', ')
  lines.push(`| ${item.file} | ${item.facade ?? ''} | ${owners} |`)
}
lines.push('', '## Todos os pedaços JS e CSS', '')
lines.push('| Arquivo | Carga | Bruto | gzip |', '| --- | --- | ---: | ---: |')
for (const file of files.filter((item) => item.kind === 'js' || item.kind === 'css')) {
  lines.push(`| ${file.path} | ${file.load} | ${kb(file.raw)} | ${kb(file.gzip)} |`)
}

/** A module's path from the root, with '/' (virtual modules keep their id). */
function sourceOf(id: string): string {
  const path = id.replace(/\?.*$/u, '')
  return path.startsWith('\0') ? path : relative(root, path).split(sep).join('/')
}

/** Every chunk, whether the first load carries it, and its source modules (budget-check.ts). */
const builtChunks = [...chunks.values()].map((chunk) => ({
  file: chunk.fileName,
  initial: initial.has(chunk.fileName),
  modules: Object.keys(chunk.modules).map(sourceOf).sort(),
}))

mkdirSync(out, { recursive: true })
writeFileSync(
  join(out, 'bundle.json'),
  `${JSON.stringify({ initial: [...initial], files, packages, contents, chunks: builtChunks }, null, 2)}\n`,
)
writeFileSync(join(out, 'bundle.md'), `${lines.join('\n')}\n`)
console.log(lines.slice(0, 40).join('\n'))
console.log(`\n(full list in ${relative(root, join(out, 'bundle.md'))})`)
