import { WORKER_SCRIPT } from './protocol'

// Which requests the worker answers, and how. Pure: the worker passes in what it knows about the
// request, its scope and its build's files.

export interface RequestFacts {
  method: string
  url: string
  /** `navigate` for a page load. */
  mode: string
  /** The request asks for part of a file (media). */
  range: boolean
}

export type RequestRoute =
  /** Not the worker's business: the browser handles it as if there were no worker. */
  | { kind: 'ignore' }
  /** Opening the app: this build's index.html. */
  | { kind: 'shell' }
  /**
   * A file of the app. `known` when it belongs to this build; an unknown one under `assets/` is a
   * hashed file of another build, asked for by a page that has not reloaded yet.
   */
  | { kind: 'file'; path: string; known: boolean }

/** Folder of the build's hashed files: a name there never changes its bytes. */
const HASHED_DIR = 'assets/'

/**
 * Only GET requests for the app's own files, on its own origin and under its own folder (the
 * worker's scope), are answered; anything else (other origins, other paths of the same site, the
 * worker's script, partial requests) goes to the network untouched.
 */
export function routeRequest(
  request: RequestFacts,
  scope: string,
  files: ReadonlySet<string>,
): RequestRoute {
  if (request.method !== 'GET' || request.range) return { kind: 'ignore' }
  let url: URL
  let base: URL
  try {
    url = new URL(request.url)
    base = new URL(scope)
  } catch {
    return { kind: 'ignore' }
  }
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
    return { kind: 'ignore' }
  }
  let path: string
  try {
    path = decodeURIComponent(url.pathname.slice(base.pathname.length))
  } catch {
    return { kind: 'ignore' }
  }

  if (request.mode === 'navigate') {
    if (path === '' || path === 'index.html') return { kind: 'shell' }
    // Another page of this build, opened in a frame of the app: the code runner's host document.
    if (path.endsWith('.html') && files.has(path)) return { kind: 'file', path, known: true }
    return { kind: 'ignore' }
  }
  if (path === WORKER_SCRIPT) return { kind: 'ignore' }
  if (files.has(path)) return { kind: 'file', path, known: true }
  if (path.startsWith(HASHED_DIR) && !path.includes('/', HASHED_DIR.length)) {
    return { kind: 'file', path, known: false }
  }
  return { kind: 'ignore' }
}

/** The path of a cached request's URL relative to the scope, or null when it is outside it. */
export function pathInScope(url: string, scope: string): string | null {
  try {
    const parsed = new URL(url)
    const base = new URL(scope)
    if (parsed.origin !== base.origin || !parsed.pathname.startsWith(base.pathname)) return null
    return decodeURIComponent(parsed.pathname.slice(base.pathname.length))
  } catch {
    return null
  }
}
