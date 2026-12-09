/**
 * Link check over the built site: every internal href, src and srcset in dist/**.html must point
 * at a file that exists under the base path, and every #anchor at an id on the target page.
 * External links are listed, not fetched (the check runs offline). The app (APP_URL) lives
 * outside this build and is listed with them.
 *
 * Usage: npm run build && npm run check:links
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const raw = process.env.SITE_BASE || '/study-dom/'
const base = `/${raw.replace(/^\/+|\/+$/g, '')}/`.replace('//', '/')
const appUrl = process.env.PUBLIC_APP_URL || '/study-dom/app/'

const html = []
;(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (p.endsWith('.html')) html.push(p)
  }
})(dist)

const ids = new Map()
const idsOf = (file) => {
  if (!ids.has(file)) {
    const text = readFileSync(file, 'utf8')
    ids.set(file, new Set([...text.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])))
  }
  return ids.get(file)
}

/** The file a site path is served from, as GitHub Pages would. */
function fileFor(path) {
  if (!path.startsWith(base)) return null
  const rel = decodeURIComponent(path.slice(base.length))
  const target = join(dist, rel)
  if (rel === '' || rel.endsWith('/')) return existsSync(join(target, 'index.html')) ? join(target, 'index.html') : null
  return existsSync(target) && statSync(target).isFile() ? target : null
}

const broken = []
const external = new Set()
let checked = 0
for (const file of html) {
  const text = readFileSync(file, 'utf8')
  const page = '/' + relative(dist, file).replace(/index\.html$/, '')
  const refs = [
    ...[...text.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]),
    ...[...text.matchAll(/\ssrcset="([^"]+)"/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+/)[0])),
  ]
  for (const ref of refs) {
    if (/^(https?:|mailto:)/.test(ref)) {
      external.add(ref)
      continue
    }
    if (ref.startsWith(appUrl)) {
      external.add(ref)
      continue
    }
    checked++
    const [path, hash] = ref.split('#')
    if (path === '' && hash) {
      if (!idsOf(file).has(hash)) broken.push(`${page}: âncora #${hash} não existe na página`)
      continue
    }
    if (!path.startsWith('/')) {
      broken.push(`${page}: link relativo ${ref} (use href() com a base)`)
      continue
    }
    if (!path.startsWith(base)) {
      broken.push(`${page}: ${ref} está fora da base ${base}`)
      continue
    }
    const target = fileFor(path)
    if (!target) {
      broken.push(`${page}: ${ref} não existe em dist/`)
      continue
    }
    if (hash && !idsOf(target).has(hash)) broken.push(`${page}: ${ref} aponta para uma âncora que não existe`)
  }
}

console.log(`${html.length} páginas, ${checked} links internos conferidos.`)
console.log(`Fora do site (não buscados): ${[...external].sort().join(', ')}`)
if (broken.length) {
  console.error(`\n${broken.length} link(s) quebrado(s):\n` + broken.join('\n'))
  process.exit(1)
}
console.log('Nenhum link quebrado.')
