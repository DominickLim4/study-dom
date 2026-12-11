import type { Place } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { normalizePath, pathKey } from '@/vault'
import { HOME, type BlogHomeView, type BlogView } from './services'

// Where the blog sends the person, as places, and how its addresses read below '#/blog': the home
// ('?marcador=…&mes=AAAA-MM&pagina=N', in this order, the first page left out) or a post
// ('/post/<its path below blog/>'). Light: the first load carries it.

export const BLOG_ID = 'blog'

/** The blog's folder: its posts and blog/blog.md. */
export const BLOG_FOLDER = 'blog'

/** The segment before a post's path: '#/blog/post/<path below blog/>'. */
export const POST_SEGMENT = 'post'

const LABEL_PARAM = 'marcador'
const MONTH_PARAM = 'mes'
const PAGE_PARAM = 'pagina'
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/u
const MAX_LABEL_LENGTH = 60
const MAX_PAGE = 10_000

/** Where the blog is shown: its home (filtered, a page of it) or one post. */
export type BlogLocation = BlogView

export const BLOG_HOME: BlogLocation = { kind: 'home', ...HOME }

/** The home from the part after '?': what is not a label, a month or a page is left out. */
function homeOf(query: string): BlogLocation {
  const params = new URLSearchParams(query)
  const label = params.get(LABEL_PARAM)?.trim() ?? ''
  const month = params.get(MONTH_PARAM) ?? ''
  const page = Number(params.get(PAGE_PARAM) ?? '1')
  return {
    kind: 'home',
    label: label === '' || label.length > MAX_LABEL_LENGTH ? null : label,
    month: MONTH.test(month) ? month : null,
    page: Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1,
  }
}

/** A note of blog/ from the segments below it; null for anything else (a path out of blog/). */
export function postPath(below: readonly string[]): VaultPath | null {
  if (below.length === 0) return null
  try {
    const path = normalizePath(`${BLOG_FOLDER}/${below.join('/')}`)
    return pathKey(path).startsWith(`${BLOG_FOLDER}/`) && /\.md$/iu.test(path) ? path : null
  } catch {
    return null
  }
}

/** Never throws: anything it does not understand is the home. */
export function parseBlog(path: readonly string[], query: string): BlogLocation {
  if (path.length === 0) return homeOf(query)
  if (path[0] !== POST_SEGMENT) return BLOG_HOME
  const post = postPath(path.slice(1))
  return post === null ? BLOG_HOME : { kind: 'post', path: post }
}

export function formatBlog(location: BlogLocation): { path: string[]; query: string } {
  if (location.kind === 'post') {
    return { path: [POST_SEGMENT, ...location.path.split('/').slice(1)], query: '' }
  }
  const params = new URLSearchParams()
  if (location.label !== null) params.set(LABEL_PARAM, location.label)
  if (location.month !== null) params.set(MONTH_PARAM, location.month)
  if (location.page > 1) params.set(PAGE_PARAM, String(location.page))
  return { path: [], query: params.toString() }
}

function placeOf(location: BlogLocation): Place {
  const { path, query } = formatBlog(location)
  return { name: 'module', module: BLOG_ID, path, query }
}

/** The blog's home, filtered by a label or a month, at a page; its plain home without one. */
export function homePlace(view: BlogHomeView = HOME): Place {
  return placeOf({ kind: 'home', ...view })
}

export function postPlace(path: VaultPath): Place {
  return placeOf({ kind: 'post', path })
}
