import { describe, expect, it } from 'vitest'
import { buildSite, siteZip } from '@/features/blog/site'
import { siteStylesheet } from '@/features/blog/site-style'
import { parseMarkdown } from '@/features/notes/markdown/codec'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { readBlog } from '@/vault/lazy'
import { GIF, PNG } from '@/vault/testing/deck-sample'
import { extractBytes, readZipEntries } from '@/vault/zip'

// K5: the exported site holds the published posts, the pages that list them, one stylesheet and
// the images those posts show; nothing else of the vault. Built here from a vault that has
// drafts, a post with no `draft` key, other notes, unreferenced images and the app's own folder,
// through the notes' real Markdown codec.

const DRAFT_TEXT = 'TEXTO-DO-RASCUNHO-ZZ'
const DRAFT_TITLE = 'Título secreto do rascunho'
const UNMARKED_TEXT = 'POST-SEM-CHAVE-DRAFT'
const PRIVATE_NOTE = 'NOTA-PRIVADA-QQ'
const HIDDEN_KEY = 'VALOR-FRONTMATTER-OCULTO'
const APP_DATA = 'DADO-DO-APP-WW'
const DRAFT_LABEL = 'Marcador-só-do-rascunho'

const SECRETS = [
  DRAFT_TEXT,
  DRAFT_TITLE,
  UNMARKED_TEXT,
  PRIVATE_NOTE,
  HIDDEN_KEY,
  APP_DATA,
  DRAFT_LABEL,
]

async function seed(fs: VaultFS) {
  await fs.write(
    'blog/blog.md',
    '---\ntype: blog\ntitle: "Caderno sintético"\ndescription: "Notas de teste"\nauthor: "Autora Teste"\n---\nEscrevo sobre **testes**.\n',
  )
  await fs.write(
    'blog/2026-12-01.md',
    [
      '---',
      'type: post',
      'created: 2026-12-01T09:15:00',
      'title: "Primeiro post <b>"',
      'date: 2026-12-01',
      'labels: ["Rust", "Web"]',
      'draft: false',
      `segredo: ${HIDDEN_KEY}`,
      '---',
      'Olá, mundo. ![[foto.png]]',
      '',
      '<script>alert(1)</script>',
      '',
      '[perigo](javascript:alert(1)) e [site](https://example.com/a?b=1&c=2)',
      '',
      '![externa](https://example.com/x.png)',
      '',
      'Links: [[Rascunho]], [[Notas privadas]] e [[2026-12-02]].',
      '',
    ].join('\n'),
  )
  await fs.write(
    'blog/2026-12-02.md',
    '---\ntype: post\ntitle: Segundo\ndate: 2026-12-02\nlabels: [Web]\ndraft: false\n---\n# Seção\n\n![](../attachments/grafico.gif)\n',
  )
  await fs.write(
    'blog/Rascunho.md',
    `---\ntype: post\ntitle: "${DRAFT_TITLE}"\ndate: 2026-12-03\nlabels: ["${DRAFT_LABEL}"]\ndraft: true\n---\n${DRAFT_TEXT} ![[so-no-rascunho.png]]\n`,
  )
  await fs.write(
    'blog/Sem chave.md',
    `---\ntype: post\ntitle: Sem chave\ndate: 2026-11-01\n---\n${UNMARKED_TEXT}\n`,
  )
  await fs.write('notes/Notas privadas.md', `${PRIVATE_NOTE}\n`)
  await fs.write('attachments/foto.png', PNG)
  await fs.write('attachments/grafico.gif', GIF)
  await fs.write('attachments/nao-usada.png', PNG)
  await fs.write('attachments/so-no-rascunho.png', PNG)
  await fs.write('.studydom/settings.json', `{"x":"${APP_DATA}"}`)
}

async function exported() {
  const fs = createMemoryVaultFS()
  await seed(fs)
  const entries = await fs.list('', { recursive: true })
  const site = await buildSite({
    blog: await readBlog(fs),
    files: entries.filter((entry) => entry.kind === 'file').map((entry) => entry.path),
    parse: parseMarkdown,
    readBytes: async (path) => (await fs.readBytes(path)).bytes,
    stylesheet: siteStylesheet('light'),
    now: new Date(2026, 11, 4, 10, 0),
  })
  return site
}

const decoder = new TextDecoder()

describe('Exportar como site (K5)', () => {
  it('holds exactly the published posts, their pages, the stylesheet and their images', async () => {
    const site = await exported()
    expect(site.files.map((file) => file.path)).toEqual([
      'archive/2026-12.html',
      'images/foto.png',
      'images/grafico.gif',
      'index.html',
      'labels/rust.html',
      'labels/web.html',
      'posts/2026-12-01-primeiro-post-b.html',
      'posts/2026-12-02-segundo.html',
      'style.css',
    ])
    expect(site.report).toEqual({ posts: 2, images: 2, skippedImages: 0, drafts: 2 })
    const image = site.files.find((file) => file.path === 'images/foto.png')
    expect(image?.bytes).toEqual(PNG)
  })

  it('has no draft, no other note, no app data and no unshown frontmatter in any byte', async () => {
    const site = await exported()
    const zip = siteZip(site)
    const names = readZipEntries(zip, 100).map((entry) => entry.path)
    expect(names).toEqual(site.files.map((file) => file.path))
    const contents = readZipEntries(zip, 100).map((entry) =>
      decoder.decode(extractBytes(zip, entry)),
    )
    const raw = decoder.decode(zip)
    for (const secret of SECRETS) {
      for (const text of [...contents, raw, names.join('\n')]) {
        expect(text).not.toContain(secret)
      }
    }
  })

  it('writes no script, no unsafe link and no raw HTML, with relative links that resolve', async () => {
    const site = await exported()
    const pages = new Map(
      site.files
        .filter((file) => file.path.endsWith('.html'))
        .map((file) => [file.path, decoder.decode(file.bytes)]),
    )
    const all = new Set(site.files.map((file) => file.path))
    for (const [path, html] of pages) {
      expect(html).not.toMatch(/<script/iu)
      expect(html).not.toMatch(/javascript:/iu)
      expect(html).not.toMatch(/\son[a-z]+=/iu)
      const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
      for (const match of html.matchAll(/(?:href|src)="([^"]*)"/gu)) {
        const target = (match[1] ?? '').replaceAll('&amp;', '&')
        if (/^(?:https?:|mailto:)/u.test(target)) continue
        expect(target).not.toMatch(/^\//u)
        const resolved = new URL(target, `https://site.invalid/${folder}`).pathname.slice(1)
        expect(all.has(decodeURIComponent(resolved)), `${path} → ${target}`).toBe(true)
      }
    }
    const post = pages.get('posts/2026-12-01-primeiro-post-b.html') ?? ''
    // Raw HTML in a note is text; the title is escaped.
    expect(post).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(post).toContain('Primeiro post &lt;b&gt;')
    // The external image is a link, never loaded; the unsafe link is plain text.
    expect(post).toContain(
      '<a href="https://example.com/x.png" rel="noopener noreferrer">imagem: externa</a>',
    )
    expect(post).toContain('perigo')
    // Links to a draft and to another note are plain text; to a published post, a relative link.
    expect(post).toContain(
      'Links: Rascunho, Notas privadas e <a href="../posts/2026-12-02-segundo.html">',
    )
    expect(post).toContain('<img src="../images/foto.png"')
    expect(post).toContain('Postado por Autora Teste às 09:15')
    expect(post).toContain("script-src 'none'")
    const index = pages.get('index.html') ?? ''
    expect(index).toContain('<img src="images/foto.png"')
    expect(index).toContain('href="posts/2026-12-02-segundo.html"')
    expect(index).toContain('Escrevo sobre <strong>testes</strong>.')
    // The archive and the labels count the published posts only.
    expect(index).toContain('2026 <span class="bl-count">(2)</span>')
    expect(index).toMatch(/>Web<\/a> <span class="bl-count">\(2\)<\/span>/u)
    expect(index).toMatch(/>Rust<\/a> <span class="bl-count">\(1\)<\/span>/u)
  })

  it('uses the chosen theme in its stylesheet', () => {
    expect(siteStylesheet('cerrado')).toContain('--sheet: #23201b;')
    expect(siteStylesheet('light')).toContain('--sheet: #ffffff;')
    expect(siteStylesheet('light')).toContain('.bl-columns')
  })
})
