import type { VaultPath } from '@/platform/types'
import {
  basename,
  createLinkResolver,
  deckMediaType,
  hasDeckMediaSignature,
  pathKey,
} from '@/vault'
import {
  splitExtension,
  writeZip,
  type ZipInput,
  archiveOf,
  draftPosts,
  filterPosts,
  labelCounts,
  labelKey,
  neighbours,
  pageOf,
  publishedPosts,
  type ArchiveYear,
  type Blog,
  type BlogPost,
  type LabelCount,
} from '@/vault/lazy'
import { bodyTree, escapeHtml, toHtml, type DocNode } from './html'
import { blogStrings, dayHeading, monthName } from './strings'

// "Exportar como site": the blog as static HTML in a .zip, built in the page. What goes in is
// decided here and nowhere else (K5): the published posts (never a draft), the pages that list
// them, one stylesheet, and the images those posts show; nothing else of the vault (no other
// note, no .studydom, no frontmatter key beyond what a page shows). Every text is escaped, raw
// HTML in a note is shown as text, and no page has a script. Links are relative, so the site
// works from any folder or host.

const t = blogStrings.site

/**
 * The largest image the site takes. Its types are the vault's image types but SVG, which could run
 * a script when opened on its own from the site.
 */
const SITE_IMAGE_MAX_BYTES = 8 * 1024 * 1024

export interface SiteInput {
  blog: Blog
  /** Every file of the vault, for links and images as the notes resolve them. */
  files: readonly VaultPath[]
  /** The notes' Markdown codec: a body to its document. */
  parse: (markdown: string) => DocNode
  readBytes: (path: VaultPath) => Promise<Uint8Array>
  /** The site's stylesheet, whole. */
  stylesheet: string
  now: Date
}

export interface SiteReport {
  posts: number
  images: number
  /** Images a post shows that could not go in (missing, too large, wrong type or content). */
  skippedImages: number
  drafts: number
}

export interface Site {
  /** The blog's name. */
  title: string
  files: ZipInput[]
  report: SiteReport
}

/** 'Olá, Mundo!' to 'ola-mundo': ASCII letters and digits, '-' between, at most 60. */
export function slugOf(text: string, fallback: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 60)
    .replace(/-+$/u, '')
  return slug === '' ? fallback : slug
}

/** Unique names in one folder, compared without case: 'a', 'a-2', 'a-3'. */
function namer(): (stem: string, ext: string) => string {
  const taken = new Set<string>()
  return (stem, ext) => {
    for (let n = 1; ; n++) {
      const name = `${stem}${n === 1 ? '' : `-${String(n)}`}${ext}`
      if (!taken.has(name.toLowerCase())) {
        taken.add(name.toLowerCase())
        return name
      }
    }
  }
}

/** A site page's place, relative to the site's root, and what leads back to the root from it. */
interface Place {
  path: string
  up: string
}

const root = (path: string): Place => ({ path, up: '' })
const inFolder = (path: string): Place => ({ path, up: '../' })

interface Model {
  blog: Blog
  posts: BlogPost[]
  postPage: Map<string, string>
  labelPage: Map<string, string>
  labels: LabelCount[]
  archive: ArchiveYear[]
  /** The body of each post as HTML, its links written for a page one folder down. */
  bodies: Map<string, string>
}

function postUrl(model: Model, post: BlogPost, place: Place): string {
  return place.up + (model.postPage.get(pathKey(post.path)) ?? 'index.html')
}

function labelUrl(model: Model, label: string, place: Place): string {
  return place.up + (model.labelPage.get(labelKey(label)) ?? 'index.html')
}

const monthUrl = (month: string, place: Place) => `${place.up}archive/${month}.html`
const homeUrl = (page: number, place: Place) =>
  place.up + (page === 1 ? 'index.html' : `page-${String(page)}.html`)

function postHtml(model: Model, post: BlogPost, place: Place, heading: 'h1' | 'h3'): string {
  const { settings } = model.blog
  const title = escapeHtml(post.title)
  const titleHtml =
    heading === 'h1'
      ? `<h1 class="bl-post-title">${title}</h1>`
      : `<h3 class="bl-post-title"><a href="${escapeHtml(postUrl(model, post, place))}">${title}</a></h3>`
  // Bodies are written for a page one folder down; the root's pages take one '../' off.
  const body = (model.bodies.get(pathKey(post.path)) ?? '').replaceAll(
    '="../',
    place.up === '' ? '="' : '="../',
  )
  const labels =
    post.labels.length === 0
      ? ''
      : `<p class="bl-post-labels">${escapeHtml(t.labelsHeading)} ${post.labels
          .map(
            (label) =>
              `<a href="${escapeHtml(labelUrl(model, label, place))}" rel="tag">${escapeHtml(label)}</a>`,
          )
          .join(', ')}</p>`
  return `<article class="bl-post">${titleHtml}<div class="bl-post-body">${body}</div><footer class="bl-post-footer"><p class="bl-post-byline">${escapeHtml(t.postedBy(settings.author, post.time))}</p>${labels}</footer></article>`
}

/** Posts under their day's heading, newest first, as the main column shows them. */
function daysHtml(model: Model, posts: readonly BlogPost[], place: Place): string {
  let out = ''
  let day: string | null = null
  for (const post of posts) {
    if (post.date !== day) {
      if (day !== null) out += '</section>'
      day = post.date
      out += `<section class="bl-day"><h2 class="bl-day-heading"><time datetime="${escapeHtml(post.date)}">${escapeHtml(dayHeading(post.date))}</time></h2>`
    }
    out += postHtml(model, post, place, 'h3')
  }
  return day === null ? '' : `${out}</section>`
}

function sidebarHtml(model: Model, place: Place, openMonth: string | null): string {
  const { settings } = model.blog
  const about =
    settings.about === '' && settings.author === ''
      ? ''
      : `<section class="bl-box"><h2 class="bl-box-title">${escapeHtml(t.about)}</h2>${
          settings.author === ''
            ? ''
            : `<p class="bl-about-author">${escapeHtml(blogStrings.sidebar.author(settings.author))}</p>`
        }${model.bodies.get('\u0000about') ?? ''}</section>`
  const newestYear = model.archive[0]?.year
  const years = model.archive
    .map((year) => {
      const open = openMonth === null ? year.year === newestYear : openMonth.startsWith(year.year)
      const months = year.months
        .map((month) => {
          const posts = month.posts
            .map((item) => {
              const post = model.posts.find((candidate) => candidate.path === item.path)
              return post === undefined
                ? ''
                : `<li><a href="${escapeHtml(postUrl(model, post, place))}">${escapeHtml(item.title)}</a></li>`
            })
            .join('')
          const monthOpen =
            openMonth === null ? month === year.months[0] && open : openMonth === month.month
          return `<li><details${monthOpen ? ' open' : ''}><summary><a href="${escapeHtml(monthUrl(month.month, place))}">${escapeHtml(monthName(month.month))}</a> <span class="bl-count">(${String(month.count)})</span></summary><ul class="bl-archive-posts">${posts}</ul></details></li>`
        })
        .join('')
      return `<li><details${open ? ' open' : ''}><summary>${escapeHtml(year.year)} <span class="bl-count">(${String(year.count)})</span></summary><ul class="bl-archive-months">${months}</ul></details></li>`
    })
    .join('')
  const labels = model.labels
    .map(
      (label) =>
        `<li><a href="${escapeHtml(labelUrl(model, label.label, place))}" rel="tag">${escapeHtml(label.label)}</a> <span class="bl-count">(${String(label.count)})</span></li>`,
    )
    .join('')
  return `<aside class="bl-sidebar">${about}<section class="bl-box"><h2 class="bl-box-title">${escapeHtml(t.archive)}</h2><ul class="bl-archive">${years}</ul></section>${
    labels === ''
      ? ''
      : `<section class="bl-box"><h2 class="bl-box-title">${escapeHtml(t.labels)}</h2><ul class="bl-labels">${labels}</ul></section>`
  }</aside>`
}

function pageHtml(
  model: Model,
  place: Place,
  title: string,
  main: string,
  openMonth: string | null = null,
  nameTag: 'h1' | 'p' = 'h1',
): string {
  const { settings } = model.blog
  const description =
    settings.description === ''
      ? ''
      : `<p class="bl-description">${escapeHtml(settings.description)}</p>`
  const head = [
    '<!DOCTYPE html>',
    '<html lang="pt-BR">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    // The site has no script; this keeps it so even if a page were changed by hand.
    `<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">`,
    '<meta name="referrer" content="no-referrer">',
    `<title>${escapeHtml(title)}</title>`,
    `<link rel="stylesheet" href="${place.up}style.css">`,
    '</head>',
  ].join('\n')
  return `${head}\n<body class="bl-site"><div class="bl"><header class="bl-header"><${nameTag} class="bl-name"><a href="${place.up}index.html">${escapeHtml(settings.title)}</a></${nameTag}>${description}</header><div class="bl-columns"><main class="bl-main">${main}</main>${sidebarHtml(model, place, openMonth)}</div></div></body>\n</html>\n`
}

function pagerHtml(newer: string | null, older: string | null, home: string | null): string {
  const link = (href: string | null, cls: string, text: string) =>
    href === null ? '' : `<a class="${cls}" href="${escapeHtml(href)}">${escapeHtml(text)}</a>`
  const inner = `${link(newer, 'bl-newer', t.newer)}${link(home, 'bl-home', t.home)}${link(older, 'bl-older', t.older)}`
  return inner === '' ? '' : `<nav class="bl-pager">${inner}</nav>`
}

const encoder = new TextEncoder()

/** Builds the site from the blog: the zip's files and what went in. */
export async function buildSite(input: SiteInput): Promise<Site> {
  const { blog, now } = input
  const posts = publishedPosts(blog.posts)
  const mtime = now.getTime()
  const files: ZipInput[] = []
  const add = (path: string, text: string) => {
    files.push({ path, bytes: encoder.encode(text), mtime })
  }

  const postName = namer()
  const postPage = new Map<string, string>()
  for (const post of posts) {
    postPage.set(
      pathKey(post.path),
      `posts/${postName(`${post.date}-${slugOf(post.title, 'post')}`, '.html')}`,
    )
  }
  const labels = labelCounts(posts)
  const labelName = namer()
  const labelPage = new Map<string, string>()
  for (const label of labels) {
    labelPage.set(
      labelKey(label.label),
      `labels/${labelName(slugOf(label.label, 'marcador'), '.html')}`,
    )
  }

  // Images: only those the published posts show, each read and checked, under images/.
  const resolver = createLinkResolver(input.files)
  const imageName = namer()
  const images = new Map<string, { name: string; path: VaultPath } | null>()
  const wanted = (target: string, from: string): string | null => {
    const resolved = resolver.resolve(target, from)
    if (resolved === null) {
      images.set(`\u0000${target}`, null)
      return null
    }
    const type = deckMediaType(resolved.path)
    if (type === null || type === 'image/svg+xml') {
      images.set(`\u0000${target}`, null)
      return null
    }
    const key = pathKey(resolved.path)
    let found = images.get(key)
    if (found === undefined) {
      const { stem, ext } = splitExtension(basename(resolved.path))
      found = { name: imageName(slugOf(stem, 'imagem'), ext.toLowerCase()), path: resolved.path }
      images.set(key, found)
    }
    return found === null ? null : `../images/${found.name}`
  }
  const model: Model = {
    blog,
    posts,
    postPage,
    labelPage,
    labels,
    archive: archiveOf(posts),
    bodies: new Map(),
  }
  const links = {
    image: wanted,
    note: (target: string, from: string) => {
      const resolved = resolver.resolve(target, from)
      if (resolved === null) return null
      const page = postPage.get(pathKey(resolved.path))
      return page === undefined ? null : `../${page}`
    },
  }
  for (const post of posts) {
    model.bodies.set(pathKey(post.path), toHtml(bodyTree(input.parse(post.body), post.path, links)))
  }
  if (blog.settings.about !== '') {
    // The "Sobre" text: as a post's body, but with no image and no link into the vault.
    const none = { image: () => null, note: () => null }
    const about = toHtml(bodyTree(input.parse(blog.settings.about), 'blog/blog.md', none))
    model.bodies.set('\u0000about', `<div class="bl-about">${about}</div>`)
  }

  // Read the images; one that is missing, too large or not what its name says stays out, and its
  // <img> goes with it.
  let skippedImages = [...images.values()].filter((image) => image === null).length
  const included = new Set<string>()
  for (const [key, image] of images) {
    if (image === null) continue
    const bytes = await input.readBytes(image.path).catch(() => null)
    if (
      bytes === null ||
      bytes.length > SITE_IMAGE_MAX_BYTES ||
      !hasDeckMediaSignature(image.path, bytes)
    ) {
      images.set(key, null)
      skippedImages++
      continue
    }
    included.add(image.name)
    files.push({ path: `images/${image.name}`, bytes, mtime })
  }
  for (const [key, body] of model.bodies) {
    model.bodies.set(
      key,
      body.replace(/<img src="\.\.\/images\/([^"]+)"[^>]*>/gu, (tag, name: string) =>
        included.has(name) ? tag : '',
      ),
    )
  }

  // Pages.
  const title = blog.settings.title
  const first = pageOf(posts, 1)
  for (let page = 1; page <= first.pages; page++) {
    const shown = pageOf(posts, page)
    const place = root(page === 1 ? 'index.html' : `page-${String(page)}.html`)
    const main =
      posts.length === 0
        ? `<p class="bl-empty">${escapeHtml(blogStrings.noPosts)}</p>`
        : daysHtml(model, shown.posts, place) +
          pagerHtml(
            page === 1 ? null : homeUrl(page - 1, place),
            page === shown.pages ? null : homeUrl(page + 1, place),
            page === 1 ? null : homeUrl(1, place),
          )
    add(place.path, pageHtml(model, place, page === 1 ? title : `${title} · ${String(page)}`, main))
  }
  for (const post of posts) {
    const place = inFolder(postPage.get(pathKey(post.path)) ?? '')
    const { newer, older } = neighbours(posts, post.path)
    const main =
      `<section class="bl-day"><h2 class="bl-day-heading"><time datetime="${escapeHtml(post.date)}">${escapeHtml(dayHeading(post.date))}</time></h2>${postHtml(model, post, place, 'h1')}</section>` +
      `<nav class="bl-pager">${
        newer === null
          ? ''
          : `<a class="bl-newer" href="${escapeHtml(postUrl(model, newer, place))}">${escapeHtml(t.newerPost)}</a>`
      }<a class="bl-home" href="${homeUrl(1, place)}">${escapeHtml(t.home)}</a>${
        older === null
          ? ''
          : `<a class="bl-older" href="${escapeHtml(postUrl(model, older, place))}">${escapeHtml(t.olderPost)}</a>`
      }</nav>`
    // On a post's page the post's title is the page's heading; the blog's name is not.
    add(
      place.path,
      pageHtml(model, place, `${post.title} · ${title}`, main, post.date.slice(0, 7), 'p'),
    )
  }
  for (const label of labels) {
    const place = inFolder(labelPage.get(labelKey(label.label)) ?? '')
    const shown = filterPosts(posts, { label: label.label })
    const main = `<h2 class="bl-filter">${escapeHtml(t.labelPage(label.label))}</h2>${daysHtml(model, shown, place)}${pagerHtml(null, null, homeUrl(1, place))}`
    add(place.path, pageHtml(model, place, `${label.label} · ${title}`, main))
  }
  for (const year of model.archive) {
    for (const month of year.months) {
      const place = inFolder(`archive/${month.month}.html`)
      const shown = filterPosts(posts, { month: month.month })
      const main = `<h2 class="bl-filter">${escapeHtml(t.monthPage(month.month))}</h2>${daysHtml(model, shown, place)}${pagerHtml(null, null, homeUrl(1, place))}`
      add(
        place.path,
        pageHtml(model, place, `${t.monthPage(month.month)} · ${title}`, main, month.month),
      )
    }
  }
  add('style.css', input.stylesheet)

  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return {
    title: blog.settings.title,
    files,
    report: {
      posts: posts.length,
      images: included.size,
      skippedImages,
      drafts: draftPosts(blog.posts).length,
    },
  }
}

/** The site as a .zip. */
export function siteZip(site: Site): Uint8Array<ArrayBuffer> {
  return writeZip(site.files)
}

/** The zip's file name: 'blog-2026-12-02.zip'. */
export function siteFileName(title: string, now: Date): string {
  const day = `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return `${slugOf(title, 'blog')}-${day}.zip`
}
