import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { APP_BASE, APP_FOLDER, APP_ROUTE_SOURCE } from './pages.ts'

// Writes the folder GitHub Pages publishes: the site (site/dist, built on its own) at the root, the
// app (dist/) in app/, and the pieces that carry the people who used the app at the root address,
// before it moved, to its new one (deploy/root/):
// - sw.js: the retiring worker, at the address of the app's old worker (see the file);
// - manifest.webmanifest: the app's manifest at its old address, with the app's new addresses;
// - a script put inline at the top of the <head> of each of the site's root pages, that sends the
//   app's old addresses (a route of the app in the fragment, the installed app) to the app.
//
// npm run assemble:pages -- [--app dist] [--site site/dist] [--out pages-dist]

const root = fileURLToPath(new URL('..', import.meta.url))
const deployRoot = join(root, 'deploy', 'root')

/** Written into the output folder: the proof that emptying it on the next run is safe. */
const MARKER = '.study-dom-pages'

/** Names at the site's root that the assembly writes itself. */
const ROOT_PIECES = ['sw.js', 'manifest.webmanifest', APP_FOLDER, MARKER]

function fill(template: string): string {
  const placeholders: Record<string, string> = {
    "'__APP_BASE__'": JSON.stringify(APP_BASE),
    "'__APP_ROUTE__'": JSON.stringify(APP_ROUTE_SOURCE),
  }
  let text = template
  for (const [placeholder, value] of Object.entries(placeholders)) {
    if (!text.includes(placeholder)) throw new Error(`pages: ${placeholder} missing in a template`)
    text = text.replaceAll(placeholder, value)
  }
  return text
}

/** The retiring worker, ready to serve at the old worker's address. */
export function retiringWorker(): string {
  return fill(readFileSync(join(deployRoot, 'sw.js'), 'utf8'))
}

/** The redirecting script, without its comments, as it goes inline into the site's pages. */
export function headSnippet(): string {
  const code = readFileSync(join(deployRoot, 'head-redirect.js'), 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .trim()
  return fill(code)
}

/** The script's hash, as a Content-Security-Policy would have to allow it. */
export function headSnippetHash(): string {
  return `'sha256-${createHash('sha256').update(headSnippet()).digest('base64')}'`
}

/**
 * Puts the script first in the page's <head>, right after its charset declaration when there is
 * one (that must come within the first bytes), so it runs before anything loads or paints.
 */
export function injectHeadSnippet(html: string, page: string): string {
  if (/http-equiv\s*=\s*["']?content-security-policy/iu.test(html)) {
    throw new Error(
      `pages: ${page} declares a Content-Security-Policy; allow the app's redirect script in its script-src with ${headSnippetHash()} and teach build/assemble-pages.ts to accept it`,
    )
  }
  const head = /<head(?:\s[^>]*)?>/iu.exec(html)
  if (head === null) throw new Error(`pages: ${page} has no <head>`)
  const afterHead = head.index + head[0].length
  const charset = /<meta\s[^>]*charset[^>]*>/iu.exec(html.slice(afterHead))
  const headEnd = html.search(/<\/head>/iu)
  const at =
    charset !== null && (headEnd === -1 || afterHead + charset.index < headEnd)
      ? afterHead + charset.index + charset[0].length
      : afterHead
  return `${html.slice(0, at)}<script>${headSnippet()}</script>${html.slice(at)}`
}

interface WebManifest {
  start_url?: string
  scope?: string
  icons?: { src: string }[]
  [member: string]: unknown
}

/**
 * The app's manifest as served at its old address (the site's root): its addresses made absolute,
 * so they point at the app in app/. `id` is kept as the app writes it: browsers resolve it against
 * the origin of start_url, not the manifest's address, so the installed app keeps its identity and
 * a browser that reads the manifest again here, or at its new address, updates the same app.
 */
export function legacyManifest(appManifest: string): string {
  const manifest = JSON.parse(appManifest) as WebManifest
  const base = new URL(`${APP_BASE}manifest.webmanifest`, 'https://pages.invalid')
  const absolute = (value: string) => new URL(value, base).pathname
  const moved: WebManifest = { ...manifest }
  if (manifest.start_url !== undefined) moved.start_url = absolute(manifest.start_url)
  if (manifest.scope !== undefined) moved.scope = absolute(manifest.scope)
  if (manifest.icons !== undefined) {
    moved.icons = manifest.icons.map((icon) => ({ ...icon, src: absolute(icon.src) }))
  }
  return `${JSON.stringify(moved, null, 2)}\n`
}

function requireFile(dir: string, name: string, hint: string): void {
  if (!existsSync(join(dir, name))) throw new Error(`pages: ${join(dir, name)} is missing. ${hint}`)
}

/** Empties the output folder, but only one this script made (it holds the marker) or a new one. */
function prepareOut(out: string, inputs: string[]): void {
  for (const input of inputs) {
    if (out === input || input.startsWith(out + sep) || out.startsWith(input + sep)) {
      throw new Error(`pages: the output folder ${out} overlaps ${input}`)
    }
  }
  // Inside the repository is fine (pages-dist/); the repository itself or a folder above it is not.
  if (out === root || root.startsWith(out + sep)) {
    throw new Error(`pages: the output folder ${out} contains the repository`)
  }
  if (existsSync(out)) {
    const entries = readdirSync(out)
    if (entries.length > 0 && !entries.includes(MARKER)) {
      throw new Error(`pages: ${out} exists and was not made by this script; not emptying it`)
    }
    rmSync(out, { recursive: true, force: true })
  }
  mkdirSync(out, { recursive: true })
}

export interface AssembleOptions {
  /** The app's build (npm run build). */
  app: string
  /** The site's build (site/dist). */
  site: string
  out: string
}

export interface AssembleResult {
  /** The site's root pages the redirecting script went into. */
  pages: string[]
}

export function assemblePages(options: AssembleOptions): AssembleResult {
  const app = resolve(options.app)
  const site = resolve(options.site)
  const out = resolve(options.out)
  const appHint = 'Build the app first: npm run build.'
  requireFile(app, 'index.html', appHint)
  requireFile(app, 'sw.js', appHint)
  requireFile(app, 'manifest.webmanifest', appHint)
  // Without the site the root would be empty: the old address would answer nothing.
  const siteHint = 'Build the site first: cd site && npm ci && npm run build.'
  requireFile(site, 'index.html', siteHint)
  requireFile(site, '404.html', siteHint)
  const taken = readdirSync(site).filter((name) => ROOT_PIECES.includes(name))
  if (taken.length > 0) {
    throw new Error(`pages: the site has ${taken.join(', ')} at its root, which belong to the app`)
  }

  prepareOut(out, [app, site])
  cpSync(site, out, { recursive: true })
  cpSync(app, join(out, APP_FOLDER), { recursive: true })
  writeFileSync(join(out, 'sw.js'), retiringWorker())
  writeFileSync(
    join(out, 'manifest.webmanifest'),
    legacyManifest(readFileSync(join(app, 'manifest.webmanifest'), 'utf8')),
  )
  const pages = readdirSync(out, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => entry.name)
    .sort()
  for (const page of pages) {
    const path = join(out, page)
    writeFileSync(path, injectHeadSnippet(readFileSync(path, 'utf8'), page))
  }
  writeFileSync(join(out, MARKER), 'Made by build/assemble-pages.ts; emptied on each run.\n')
  return { pages }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      app: { type: 'string', default: 'dist' },
      site: { type: 'string', default: join('site', 'dist') },
      out: { type: 'string', default: 'pages-dist' },
    },
  })
  const result = assemblePages({ app: values.app, site: values.site, out: values.out })
  console.log(
    `pages: ${values.out} — site at the root, app in ${APP_FOLDER}/, redirect script in ${result.pages.join(', ')}`,
  )
}
