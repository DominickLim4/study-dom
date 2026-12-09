import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  assemblePages,
  headSnippet,
  injectHeadSnippet,
  legacyManifest,
  retiringWorker,
} from './assemble-pages.ts'

let work = ''

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

const APP_MANIFEST = JSON.stringify({
  id: './',
  name: 'study-dom',
  start_url: './',
  scope: './',
  display: 'standalone',
  icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
})

function makeApp(): string {
  const app = join(work, 'dist')
  write(join(app, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"></head></html>')
  write(join(app, 'sw.js'), '/* the app worker */')
  write(join(app, 'manifest.webmanifest'), APP_MANIFEST)
  write(join(app, 'assets', 'index-a.js'), 'app()')
  return app
}

function makeSite(extra: Record<string, string> = {}): string {
  const site = join(work, 'site-dist')
  const page = (title: string) =>
    `<!doctype html><html lang="pt-BR"><head>\n<meta charset="utf-8">\n<title>${title}</title></head><body></body></html>`
  write(join(site, 'index.html'), page('Início'))
  write(join(site, '404.html'), page('Não encontrada'))
  write(join(site, 'precos', 'index.html'), page('Preços'))
  write(join(site, 'icons', 'icon.svg'), '<svg/>')
  for (const [path, text] of Object.entries(extra)) write(join(site, path), text)
  return site
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'pages-'))
})

afterEach(() => {
  rmSync(work, { recursive: true, force: true })
})

describe('assembling the published folder', () => {
  it('puts the site at the root, the app in app/ and the root pieces beside the site', () => {
    const out = join(work, 'out')
    const result = assemblePages({ app: makeApp(), site: makeSite(), out })

    expect(result.pages).toEqual(['404.html', 'index.html'])
    expect(readFileSync(join(out, 'app', 'assets', 'index-a.js'), 'utf8')).toBe('app()')
    expect(readFileSync(join(out, 'app', 'sw.js'), 'utf8')).toBe('/* the app worker */')
    expect(readFileSync(join(out, 'icons', 'icon.svg'), 'utf8')).toBe('<svg/>')
    expect(readFileSync(join(out, 'sw.js'), 'utf8')).toBe(retiringWorker())
    expect(JSON.parse(readFileSync(join(out, 'manifest.webmanifest'), 'utf8'))).toMatchObject({
      id: './',
      start_url: '/study-dom/app/',
      scope: '/study-dom/app/',
      icons: [{ src: '/study-dom/app/icons/icon-192.png' }],
    })
    // The script goes into the site's root pages only, right after the charset declaration.
    const index = readFileSync(join(out, 'index.html'), 'utf8')
    expect(index).toContain(`<meta charset="utf-8"><script>${headSnippet()}</script>\n<title>`)
    expect(readFileSync(join(out, '404.html'), 'utf8')).toContain(headSnippet())
    expect(readFileSync(join(out, 'precos', 'index.html'), 'utf8')).not.toContain('<script>')
    expect(readFileSync(join(out, 'app', 'index.html'), 'utf8')).not.toContain('<script>')
  })

  it('fails loudly, and writes nothing, when the site was not built', () => {
    const out = join(work, 'out')
    expect(() => assemblePages({ app: makeApp(), site: join(work, 'nowhere'), out })).toThrow(
      /index\.html is missing\. Build the site first/u,
    )
    const site = makeSite()
    rmSync(join(site, '404.html'))
    expect(() => assemblePages({ app: makeApp(), site, out })).toThrow(/404\.html is missing/u)
    expect(() => readdirSync(out)).toThrow()
  })

  it('fails when the app was not built', () => {
    expect(() =>
      assemblePages({ app: join(work, 'dist'), site: makeSite(), out: join(work, 'out') }),
    ).toThrow(/Build the app first/u)
  })

  it("refuses a site that has, at its root, what belongs to the app's addresses", () => {
    for (const name of ['app/index.html', 'sw.js', 'manifest.webmanifest']) {
      rmSync(join(work, 'site-dist'), { recursive: true, force: true })
      const site = makeSite({ [name]: 'x' })
      expect(() => assemblePages({ app: makeApp(), site, out: join(work, 'out') }), name).toThrow(
        /belong to the app/u,
      )
    }
  })

  it('empties only an output folder it made itself', () => {
    const app = makeApp()
    const site = makeSite()
    const out = join(work, 'out')
    write(join(out, 'keep.txt'), 'someone else’s')
    expect(() => assemblePages({ app, site, out })).toThrow(/was not made by this script/u)
    expect(readFileSync(join(out, 'keep.txt'), 'utf8')).toBe('someone else’s')

    rmSync(out, { recursive: true })
    assemblePages({ app, site, out })
    write(join(out, 'stale.txt'), 'from the last run')
    assemblePages({ app, site, out })
    expect(readdirSync(out)).not.toContain('stale.txt')
  })

  it('refuses an output folder that overlaps an input', () => {
    const app = makeApp()
    const site = makeSite()
    expect(() => assemblePages({ app, site, out: site })).toThrow(/overlaps/u)
    expect(() => assemblePages({ app, site, out: join(app, 'pages') })).toThrow(/overlaps/u)
    expect(() => assemblePages({ app, site, out: work })).toThrow(/overlaps/u)
    expect(() => assemblePages({ app, site, out: dirname(dirname(import.meta.dirname)) })).toThrow(
      /contains the repository/u,
    )
  })
})

describe('the script in the head', () => {
  it('goes first in the head when there is no charset declaration', () => {
    expect(injectHeadSnippet('<html><head data-x="1"><title>t</title></head></html>', 'p')).toBe(
      `<html><head data-x="1"><script>${headSnippet()}</script><title>t</title></head></html>`,
    )
  })

  it('does not take a charset declaration of the body', () => {
    const html = '<head><title>t</title></head><body><meta charset="utf-8"></body>'
    expect(injectHeadSnippet(html, 'p').indexOf('<script>')).toBe('<head>'.length)
  })

  it('refuses a page without a head, and one with a policy that would block it', () => {
    expect(() => injectHeadSnippet('<p>no head</p>', 'odd.html')).toThrow(
      /odd\.html has no <head>/u,
    )
    expect(() =>
      injectHeadSnippet(
        `<head><meta http-equiv="Content-Security-Policy" content="script-src 'self'"></head>`,
        'csp.html',
      ),
    ).toThrow(/csp\.html declares a Content-Security-Policy; allow .*'sha256-/u)
  })
})

describe("the app's manifest at its old address", () => {
  it("points at the app's new address and keeps the app's identity", () => {
    const moved = JSON.parse(legacyManifest(APP_MANIFEST)) as Record<string, unknown>
    expect(moved).toEqual({
      id: './',
      name: 'study-dom',
      start_url: '/study-dom/app/',
      scope: '/study-dom/app/',
      display: 'standalone',
      icons: [{ src: '/study-dom/app/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    })
  })

  it('keeps the same identity as the manifest the app serves (resolved as browsers do)', () => {
    // The id is parsed against the origin of start_url (Web App Manifest, "processing the id
    // member"), so the old address, the legacy manifest and the app's own manifest agree.
    const origin = 'https://user.github.io'
    const idOf = (manifestUrl: string, text: string) => {
      const manifest = JSON.parse(text) as { id: string; start_url: string }
      const start = new URL(manifest.start_url, manifestUrl)
      return new URL(manifest.id, start.origin).href
    }
    const appManifest = idOf(`${origin}/study-dom/app/manifest.webmanifest`, APP_MANIFEST)
    expect(idOf(`${origin}/study-dom/manifest.webmanifest`, APP_MANIFEST)).toBe(appManifest)
    expect(idOf(`${origin}/study-dom/manifest.webmanifest`, legacyManifest(APP_MANIFEST))).toBe(
      appManifest,
    )
  })
})
