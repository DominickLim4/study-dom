import { ulid } from 'ulid'
import { isVaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { isCalendarDate, localDate } from './dates'
import { DELIMITER } from './frontmatter-block'
import { frontmatterYamlOf, setFrontmatterYaml } from './frontmatter-edit'
import { frontmatterFields, ownField } from './indexer/frontmatter'
import { createWithUniqueName } from './names'
import { joinFrontmatter, splitFrontmatter } from './notes'
import { pathKey } from './paths'

// The personal blog: posts are notes in blog/ whose frontmatter says `type: post`, with a `title`,
// a `date` (AAAA-MM-DD), `labels` (a list of texts) and `draft` (yes or no); the blog's own name,
// description and author are the frontmatter of blog/blog.md (`type: blog`), and its body is the
// "Sobre" text. Everything read here is untrusted: a value of the wrong shape is ignored, never
// trusted, and a post is public only when its file says `draft: false` in so many words.

export const BLOG_DIR = 'blog'
export const BLOG_SETTINGS_PATH = 'blog/blog.md'
export const POST_TYPE = 'post'
export const BLOG_TYPE = 'blog'

/** Above this a file of blog/ is not read (the index's own limit for a note). */
const MAX_POST_BYTES = 2 * 1024 * 1024
export const BLOG_LIMITS = {
  title: 200,
  description: 500,
  author: 100,
  label: 60,
  labels: 20,
} as const

export interface BlogSettings {
  /** The blog's name, in its header. */
  title: string
  description: string
  /** Shown on each post: "Postado por <author>". Empty: the line says only the time. */
  author: string
  /** The body of blog.md: the "Sobre" box, in Markdown. */
  about: string
}

export const DEFAULT_BLOG_SETTINGS: BlogSettings = {
  title: 'Meu blog',
  description: '',
  author: '',
  about: '',
}

export interface BlogPost {
  path: VaultPath
  /** The frontmatter `title`, or the file name without '.md'. */
  title: string
  /** 'AAAA-MM-DD': the frontmatter `date`, else the day the note was created, else of its file. */
  date: string
  /** 'HH:MM' in local time, from the note's `created`; null when unknown. */
  time: string | null
  labels: string[]
  /** Only `draft: false` publishes; anything else (missing, wrong type) keeps the post a draft. */
  draft: boolean
  /** The Markdown body, after the frontmatter. */
  body: string
}

export interface Blog {
  settings: BlogSettings
  /** Whether blog/blog.md exists (the blog was set up). */
  configured: boolean
  /** Every post, newest first. */
  posts: BlogPost[]
}

/** The fields of a note's frontmatter, read only from its own keys; null when unreadable. */
function frontmatterOf(raw: string | null): ((key: string) => unknown) | null {
  const fields = frontmatterFields(raw)
  if ('problem' in fields) return null
  return (key) => ownField(fields.data, key)
}

/** One line of text: control characters and runs of spaces become one space, cut to `max`. */
function oneLine(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f\s]+/gu, ' ').trim()
  if (text === '') return null
  // Cut by UTF-16 units, never inside a surrogate pair.
  return text.length <= max ? text : text.slice(0, max).replace(/[\uD800-\uDBFF]$/u, '')
}

/** The key two labels are the same by: case and Unicode form ignored. */
export function labelKey(label: string): string {
  return label.normalize('NFC').toLocaleLowerCase('pt-BR')
}

/** Labels as written: texts only, trimmed, the first spelling of each kept, at most BLOG_LIMITS. */
export function cleanLabels(value: unknown): string[] {
  const items = Array.isArray(value)
    ? (value as unknown[])
    : typeof value === 'string'
      ? [value]
      : []
  const seen = new Set<string>()
  const labels: string[] = []
  for (const item of items) {
    const label = oneLine(item, BLOG_LIMITS.label)
    if (label === null || seen.has(labelKey(label))) continue
    seen.add(labelKey(label))
    labels.push(label)
    if (labels.length === BLOG_LIMITS.labels) break
  }
  return labels
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function createdAt(value: unknown): Date | null {
  if (typeof value !== 'string' && !(value instanceof Date)) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export interface PostFields {
  title: string | null
  date: string | null
  created: Date | null
  time: string | null
  labels: string[]
  draft: boolean
}

/** The fields of a post as its frontmatter has them; null when the note is not a post. */
export function postFields(frontmatterRaw: string | null): PostFields | null {
  const field = frontmatterOf(frontmatterRaw)
  if (field === null || field('type') !== POST_TYPE) return null
  const created = createdAt(field('created'))
  const written = field('date')
  return {
    title: oneLine(field('title'), BLOG_LIMITS.title),
    date: typeof written === 'string' && isCalendarDate(written) ? written : null,
    created,
    time: created === null ? null : `${pad(created.getHours())}:${pad(created.getMinutes())}`,
    labels: cleanLabels(field('labels')),
    draft: field('draft') !== false,
  }
}

function fileTitle(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')
}

/** The post a note's text holds, or null when it is not a post. */
export function parsePost(path: VaultPath, text: string, mtime = 0): BlogPost | null {
  const { frontmatterRaw, body } = splitFrontmatter(text)
  const fields = postFields(frontmatterRaw)
  if (fields === null) return null
  const { created, ...rest } = fields
  return {
    ...rest,
    path,
    title: fields.title ?? fileTitle(path),
    date: fields.date ?? localDate(created ?? new Date(mtime)),
    body,
  }
}

/** The blog's settings from the text of blog.md; the defaults for what it does not say. */
export function parseBlogSettings(text: string): BlogSettings {
  const { frontmatterRaw, body } = splitFrontmatter(text)
  const field = frontmatterOf(frontmatterRaw) ?? (() => undefined)
  return {
    title: oneLine(field('title'), BLOG_LIMITS.title) ?? DEFAULT_BLOG_SETTINGS.title,
    description: oneLine(field('description'), BLOG_LIMITS.description) ?? '',
    author: oneLine(field('author'), BLOG_LIMITS.author) ?? '',
    about: body.trim(),
  }
}

/** Newest first: by date, then time, then path (a stable order for the same moment). */
export function comparePosts(a: BlogPost, b: BlogPost): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1
  const at = a.time ?? ''
  const bt = b.time ?? ''
  if (at !== bt) return at < bt ? 1 : -1
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
}

/** Whether `path` is in blog/ (any depth). */
export function isInBlogDir(path: VaultPath): boolean {
  return pathKey(path).startsWith(`${BLOG_DIR}/`)
}

/** Whether a change of `paths` may change the blog. */
export function affectsBlog(paths: readonly VaultPath[]): boolean {
  return paths.some((path) => path === '' || isInBlogDir(path))
}

/** Reads the blog: blog.md and every post under blog/. A file that cannot be read is skipped. */
export async function readBlog(fs: VaultFS): Promise<Blog> {
  let entries
  try {
    entries = await fs.list(BLOG_DIR, { recursive: true })
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) {
      return { settings: DEFAULT_BLOG_SETTINGS, configured: false, posts: [] }
    }
    throw error
  }
  let settings = DEFAULT_BLOG_SETTINGS
  let configured = false
  const posts: BlogPost[] = []
  const files = entries.filter(
    (entry) => entry.kind === 'file' && /\.md$/iu.test(entry.path) && entry.size <= MAX_POST_BYTES,
  )
  await Promise.all(
    files.map(async (entry) => {
      let text: string
      try {
        text = (await fs.readText(entry.path)).text
      } catch {
        return
      }
      if (pathKey(entry.path) === pathKey(BLOG_SETTINGS_PATH)) {
        settings = parseBlogSettings(text)
        configured = true
        return
      }
      const post = parsePost(entry.path, text, entry.mtime)
      if (post !== null) posts.push(post)
    }),
  )
  posts.sort(comparePosts)
  return { settings, configured, posts }
}

// ---- views of the posts ---------------------------------------------------------------------

export const publishedPosts = (posts: readonly BlogPost[]): BlogPost[] =>
  posts.filter((post) => !post.draft)

export const draftPosts = (posts: readonly BlogPost[]): BlogPost[] =>
  posts.filter((post) => post.draft)

export interface ArchiveMonth {
  /** 'AAAA-MM' */
  month: string
  count: number
  posts: { path: VaultPath; title: string }[]
}

export interface ArchiveYear {
  year: string
  count: number
  months: ArchiveMonth[]
}

/** Posts by year, then month, newest first, with counts (the posts given, in their order). */
export function archiveOf(posts: readonly BlogPost[]): ArchiveYear[] {
  const years: ArchiveYear[] = []
  for (const post of [...posts].sort(comparePosts)) {
    const year = post.date.slice(0, 4)
    const month = post.date.slice(0, 7)
    let y = years.at(-1)
    if (y?.year !== year) {
      y = { year, count: 0, months: [] }
      years.push(y)
    }
    let m = y.months.at(-1)
    if (m?.month !== month) {
      m = { month, count: 0, posts: [] }
      y.months.push(m)
    }
    y.count++
    m.count++
    m.posts.push({ path: post.path, title: post.title })
  }
  return years
}

export interface LabelCount {
  label: string
  count: number
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** Each label with how many of `posts` carry it, by name; the first spelling met is shown. */
export function labelCounts(posts: readonly BlogPost[]): LabelCount[] {
  const counts = new Map<string, LabelCount>()
  for (const post of [...posts].sort(comparePosts)) {
    for (const label of post.labels) {
      const key = labelKey(label)
      const found = counts.get(key)
      if (found === undefined) counts.set(key, { label, count: 1 })
      else found.count++
    }
  }
  return [...counts.values()].sort((a, b) => collator.compare(a.label, b.label))
}

export interface PostFilter {
  label?: string | null
  /** 'AAAA-MM' */
  month?: string | null
}

export function filterPosts(posts: readonly BlogPost[], filter: PostFilter): BlogPost[] {
  const label = filter.label == null ? null : labelKey(filter.label)
  return posts.filter(
    (post) =>
      (label === null || post.labels.some((candidate) => labelKey(candidate) === label)) &&
      (filter.month == null || post.date.startsWith(`${filter.month}-`)),
  )
}

export interface PostPage {
  posts: BlogPost[]
  /** 1-based, clamped to the pages there are. */
  page: number
  pages: number
}

export const POSTS_PER_PAGE = 5

export function pageOf(posts: readonly BlogPost[], page: number, size = POSTS_PER_PAGE): PostPage {
  const pages = Math.max(1, Math.ceil(posts.length / size))
  const at = Math.min(Math.max(1, Math.floor(page)), pages)
  return { posts: posts.slice((at - 1) * size, at * size), page: at, pages }
}

/** The posts around `path` in `posts` (newest first): the newer one and the older one. */
export function neighbours(
  posts: readonly BlogPost[],
  path: VaultPath,
): { newer: BlogPost | null; older: BlogPost | null } {
  const at = posts.findIndex((post) => pathKey(post.path) === pathKey(path))
  if (at === -1) return { newer: null, older: null }
  return { newer: posts[at - 1] ?? null, older: posts[at + 1] ?? null }
}

// ---- writing --------------------------------------------------------------------------------

function postText(now: Date, title: string): string {
  return [
    DELIMITER,
    `type: ${POST_TYPE}`,
    `id: ${ulid(now.getTime())}`,
    `created: ${now.toISOString()}`,
    `title: ${JSON.stringify(title)}`,
    `date: ${localDate(now)}`,
    'labels: []',
    'draft: true',
    DELIMITER,
    '',
  ].join('\n')
}

/**
 * Creates a post in blog/, named after its day ('blog/AAAA-MM-DD.md', numbered when taken), as a
 * draft dated today. The blog's blog.md is created beside it the first time.
 */
export async function createPost(
  fs: VaultFS,
  title: string,
  now: Date = new Date(),
): Promise<VaultPath> {
  if ((await fs.stat(BLOG_SETTINGS_PATH)) === null) {
    await writeBlogSettings(fs, DEFAULT_BLOG_SETTINGS).catch((error: unknown) => {
      // Another tab made it meanwhile: theirs stays.
      if (!isVaultFsError(error, 'exists') && !isVaultFsError(error, 'changed')) throw error
    })
  }
  const text = postText(now, title)
  return createWithUniqueName(fs, BLOG_DIR, { stem: localDate(now), ext: '.md' }, async (path) => {
    await fs.write(path, text, { ifUnchanged: null })
    return path
  })
}

/**
 * Writes the blog's settings into blog/blog.md: its four keys, each on its own line, and the
 * "Sobre" text as the body. Any other key of the file stays as it is; a frontmatter that cannot be
 * edited line by line is refused. Conditional on the file being as read (or absent): a change
 * made meanwhile fails with 'changed' or 'exists' and nothing is written.
 */
export async function writeBlogSettings(fs: VaultFS, settings: BlogSettings): Promise<void> {
  let text = `${DELIMITER}\n${DELIMITER}\n`
  let base: Stat | null = null
  try {
    const read = await fs.readText(BLOG_SETTINGS_PATH)
    text = read.text
    base = read.stat
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
  const values: [string, string][] = [
    ['type', BLOG_TYPE],
    ['title', oneLine(settings.title, BLOG_LIMITS.title) ?? DEFAULT_BLOG_SETTINGS.title],
    ['description', oneLine(settings.description, BLOG_LIMITS.description) ?? ''],
    ['author', oneLine(settings.author, BLOG_LIMITS.author) ?? ''],
  ]
  for (const [key, value] of values) {
    const result = setFrontmatterYaml(text, key, frontmatterYamlOf(value))
    if (!result.ok) throw new BlogSettingsError(result.reason)
    text = result.text
  }
  const { frontmatterRaw } = splitFrontmatter(text)
  const about = settings.about.replace(/\r\n?/gu, '\n').trim()
  text = joinFrontmatter(frontmatterRaw, about === '' ? '' : `${about}\n`)
  await fs.write(BLOG_SETTINGS_PATH, text, { ifUnchanged: base })
}

/** blog.md has a frontmatter the app cannot edit line by line. */
export class BlogSettingsError extends Error {
  constructor(readonly reason: string) {
    super(`blog.md cannot be edited: ${reason}`)
    this.name = 'BlogSettingsError'
  }
}
