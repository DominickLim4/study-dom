import { runInNewContext } from 'node:vm'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { defineModule, installModules } from '@/kernel'
import { routeHref, type Route } from '@/app/router'
import { headSnippet, retiringWorker } from './assemble-pages.ts'
import { APP_BASE, PAGES_BASE } from './pages.ts'

// The pieces at the site's root that carry the people who used the app there (until v0.26.0) to
// its new address: the script inline in the site's root pages, and the retiring worker. Both run
// here as they are published (templates filled in), against stand-ins for the browser.

const ORIGIN = 'https://user.github.io'

/** Every kind of route the app makes (src/app/router.ts), with the awkward values it allows. */
const ROUTES: Route[] = [
  { name: 'home' },
  { name: 'settings', section: 'aparencia' },
  { name: 'notes', resume: true },
  { name: 'notes', resume: false },
  { name: 'note', path: 'notes/Ação & reação #1.md' },
  { name: 'trash' },
  { name: 'file', path: 'notes/imagens/foto 1.png' },
  { name: 'drawing', path: 'desenhos/Grafo.excalidraw' },
  { name: 'module', module: 'tasks-teste', path: [], query: '' },
  { name: 'module', module: 'tasks-teste', path: ['hoje'], query: '' },
  { name: 'module', module: 'problems-teste', path: [], query: '' },
  { name: 'module', module: 'problems-teste', path: [], query: 'topico=grafos&dificuldade=easy' },
  { name: 'module', module: 'problems-teste', path: ['two-sum'], query: '' },
  { name: 'courses' },
  { name: 'courses', category: '' },
  { name: 'courses', category: 'Backend/Python' },
  { name: 'course', dir: 'courses/rust', lesson: 'Aula 1', module: 'Básico', write: true },
  { name: 'module', module: 'tracks-teste', path: [], query: '' },
  { name: 'module', module: 'tracks-teste', path: ['Sub', 'Árvores & grafos.md'], query: '' },
  { name: 'review', start: false },
  { name: 'review', start: true },
  { name: 'study' },
  { name: 'module', module: 'leituras-teste', path: [], query: '' },
  { name: 'module', module: 'leituras-teste', path: ['notes', 'Livro 1.md'], query: 'a=b&c' },
  { name: 'health' },
  { name: 'decks', category: 'flashcards' },
  { name: 'decks', category: 'flashcards/Idiomas/Inglês' },
  { name: 'deck', dir: 'flashcards/Idiomas/Verbos' },
  { name: 'module', module: 'blog-teste', path: [], query: '' },
  { name: 'module', module: 'blog-teste', path: [], query: 'marcador=rust&mes=2026-12&pagina=2' },
  { name: 'module', module: 'blog-teste', path: ['post', 'Primeiro post.md'], query: '' },
  { name: 'profile' },
]

/** What the inline script does on a page: the address it moves to, or null when it stays. */
function runSnippet(
  url: string,
  options: { standalone?: boolean; iosStandalone?: boolean; noMatchMedia?: boolean } = {},
): string | null {
  const location = new URL(url)
  let moved: string | null = null
  runInNewContext(headSnippet(), {
    location: {
      hash: location.hash,
      replace: (target: string) => {
        moved = new URL(target, url).href
      },
    },
    window: options.noMatchMedia
      ? {}
      : {
          matchMedia: (query: string) => ({
            matches: options.standalone === true && query.includes('standalone'),
          }),
        },
    navigator: options.iosStandalone === true ? { standalone: true } : {},
  })
  return moved
}

// A module's route ('#/<segment>/<path>?<query>'), as Leituras' are: a stand-in written as the
// shell writes any module's (the module itself is not needed to carry its address).
const standIn = defineModule<{ path: readonly string[]; query: string }>({
  id: 'leituras-teste',
  label: 'Leituras',
  route: {
    location: {
      slug: 'leituras',
      parse: (path, query) => ({ path, query }),
      format: (location) => location,
    },
    load: () => Promise.reject(new Error('not loaded here')),
    texts: { loading: '', loadFailed: '' },
  },
})
// The blog's, the same way.
const blogStandIn = defineModule<{ path: readonly string[]; query: string }>({
  id: 'blog-teste',
  label: 'Blog',
  route: {
    location: {
      slug: 'blog',
      parse: (path, query) => ({ path, query }),
      format: (location) => location,
    },
    load: () => Promise.reject(new Error('not loaded here')),
    texts: { loading: '', loadFailed: '' },
  },
})
const problemsStandIn = defineModule<{ path: readonly string[]; query: string }>({
  id: 'problems-teste',
  label: 'Problemas',
  route: {
    location: {
      slug: 'problems',
      parse: (path, query) => ({ path, query }),
      format: (location) => location,
    },
    load: () => Promise.reject(new Error('not loaded here')),
    texts: { loading: '', loadFailed: '' },
  },
})
const tracksStandIn = defineModule<{ path: readonly string[]; query: string }>({
  id: 'tracks-teste',
  label: 'Roadmaps',
  route: {
    location: {
      slug: 'tracks',
      parse: (path, query) => ({ path, query }),
      format: (location) => location,
    },
    load: () => Promise.reject(new Error('not loaded here')),
    texts: { loading: '', loadFailed: '' },
  },
})
const tasksStandIn = defineModule<{ path: readonly string[]; query: string }>({
  id: 'tasks-teste',
  label: 'Tarefas',
  route: {
    location: {
      slug: 'tasks',
      parse: (path, query) => ({ path, query }),
      format: (location) => location,
    },
    load: () => Promise.reject(new Error('not loaded here')),
    texts: { loading: '', loadFailed: '' },
  },
})
let stop: () => void = () => undefined
beforeAll(() => {
  stop = installModules([standIn, blogStandIn, problemsStandIn, tracksStandIn, tasksStandIn])
})
afterAll(() => {
  stop()
})

const SITE = `${ORIGIN}${PAGES_BASE}`
const APP = `${ORIGIN}${APP_BASE}`

describe("the script in the site's root pages", () => {
  it('carries every route of the app, as the app writes it, to the app at the same route', () => {
    for (const route of ROUTES) {
      const hash = routeHref(route)
      expect(runSnippet(`${SITE}${hash}`), hash).toBe(`${APP}${hash}`)
      expect(runSnippet(`${SITE}index.html${hash}`), hash).toBe(`${APP}${hash}`)
    }
  })

  it('leaves the site alone for anything that is not a route of the app', () => {
    for (const hash of [
      '',
      '#',
      '#precos',
      '#/precos',
      '#/notesx',
      '#/unknown/notes',
      '#//evil.example/',
      '#notes/x.md',
      '#%2Fnotes',
      '# /notes',
      '#javascript:alert(1)',
    ]) {
      expect(runSnippet(`${SITE}${hash}`), hash).toBeNull()
    }
  })

  it('sends the app installed from the old address (its own window) to the app', () => {
    expect(runSnippet(SITE, { standalone: true })).toBe(APP)
    expect(runSnippet(`${SITE}#precos`, { standalone: true })).toBe(APP)
    expect(runSnippet(`${SITE}#/notes/a.md`, { standalone: true })).toBe(`${APP}#/notes/a.md`)
    expect(runSnippet(SITE, { iosStandalone: true })).toBe(APP)
  })

  it('stays on the site in a browser without matchMedia, unless the address is a route', () => {
    expect(runSnippet(SITE, { noMatchMedia: true })).toBeNull()
    expect(runSnippet(`${SITE}#/review`, { noMatchMedia: true })).toBe(`${APP}#/review`)
  })

  it('never leaves the app: whatever follows a route, it stays in the fragment', () => {
    for (const tail of [
      '//evil.example',
      '/../../x',
      '?a=1#b',
      '/\\evil.example',
      '/%0a%0d',
      '/<script>',
    ]) {
      const hash = `#/notes${tail}`
      const moved = runSnippet(`${SITE}${hash}`)
      expect(moved, hash).not.toBeNull()
      const target = new URL(moved ?? '')
      expect(target.origin).toBe(ORIGIN)
      expect(target.pathname).toBe(APP_BASE)
      expect(target.search).toBe('')
    }
  })

  it('is small and loads nothing', () => {
    const code = headSnippet()
    expect(code.length).toBeLessThan(600)
    expect(code).not.toMatch(/import|fetch|http|src=/u)
    expect(code).not.toContain('__APP_')
  })
})

// ---- the retiring worker --------------------------------------------------------------------

interface FakeClient {
  id: string
  url: string
  frameType: 'top-level' | 'nested'
  navigate: (url: string) => Promise<FakeClient>
}

/** How the open tabs of the old version answer its "prepare": whether each one saved. */
type Tabs = boolean[]

function loadWorker(options: {
  cacheNames: string[]
  clients: FakeClient[]
  tabs: () => Tabs
  /** The worker's own state when its script starts (a woken worker is already activated). */
  state?: string
}) {
  const listeners = new Map<string, (event: unknown) => void>()
  const deleted: string[] = []
  const posted: unknown[] = []
  let unregistered = false
  let skipped = false
  class FakeChannel {
    private readonly handlers = new Set<(event: { data: unknown }) => void>()
    constructor(readonly name: string) {}
    addEventListener(_type: string, handler: (event: { data: unknown }) => void) {
      this.handlers.add(handler)
    }
    removeEventListener(_type: string, handler: (event: { data: unknown }) => void) {
      this.handlers.delete(handler)
    }
    close() {
      this.handlers.clear()
    }
    postMessage(message: { type: string; id: string }) {
      posted.push({ channel: this.name, ...message })
      if (message.type !== 'prepare' || this.name !== 'study-dom-app') return
      options.tabs().forEach((ok, index) => {
        const tab = `tab-${String(index)}`
        setTimeout(() => {
          for (const handler of this.handlers)
            handler({ data: { type: 'ack', id: message.id, tab } })
        }, 10)
        setTimeout(() => {
          for (const handler of this.handlers) {
            handler({ data: { type: 'ready', id: message.id, tab, ok } })
          }
        }, 50)
      })
    }
  }
  const self = {
    serviceWorker: { state: options.state ?? 'activated' },
    registration: {
      scope: `${ORIGIN}${PAGES_BASE}`,
      unregister: () => {
        unregistered = true
        return Promise.resolve(true)
      },
    },
    skipWaiting: () => {
      skipped = true
      return Promise.resolve()
    },
    clients: {
      matchAll: () => Promise.resolve(options.clients),
      get: (id: string) => Promise.resolve(options.clients.find((entry) => entry.id === id)),
    },
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener)
    },
  }
  runInNewContext(retiringWorker(), {
    self,
    caches: {
      keys: () => Promise.resolve(options.cacheNames),
      delete: (name: string) => {
        deleted.push(name)
        return Promise.resolve(true)
      },
    },
    BroadcastChannel: FakeChannel,
    URL,
    Promise,
    Set,
    Map,
    Date,
    Math,
    setTimeout,
    clearTimeout,
  })
  const dispatch = async (type: string, event: Record<string, unknown> = {}) => {
    const pending: Promise<unknown>[] = []
    listeners.get(type)?.({
      ...event,
      waitUntil: (promise: Promise<unknown>) => {
        pending.push(promise)
      },
    })
    await Promise.all(pending)
  }
  return {
    listeners,
    deleted,
    posted,
    dispatch,
    get unregistered() {
      return unregistered
    },
    get skipped() {
      return skipped
    },
  }
}

let clientIds = 0

function client(url: string, frameType: FakeClient['frameType'] = 'top-level') {
  const visits: string[] = []
  const fake: FakeClient = {
    id: `client-${String(++clientIds)}`,
    url,
    frameType,
    navigate: (to) => {
      visits.push(to)
      return Promise.resolve(fake)
    },
  }
  return { fake, visits }
}

describe('the retiring worker', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('takes over at once, unregisters, and deletes only the old worker’s caches', async () => {
    const worker = loadWorker({
      state: 'installing',
      cacheNames: [
        'study-dom-app-0123456789abcdef',
        'study-dom-app-fedcba9876543210',
        'study-dom-app:/study-dom/app/:0123456789abcdef',
        'study-dom-index',
        'someone-else',
        'study-dom-app-nothex',
      ],
      clients: [],
      tabs: () => [],
    })
    expect([...worker.listeners.keys()].sort()).toEqual(['activate', 'install', 'message'])
    await worker.dispatch('install')
    expect(worker.skipped).toBe(true)
    await worker.dispatch('activate')
    expect(worker.unregistered).toBe(true)
    expect(worker.deleted).toEqual([
      'study-dom-app-0123456789abcdef',
      'study-dom-app-fedcba9876543210',
    ])
  })

  it('answers the old pages at once and, once every tab saved, moves only them to the app', async () => {
    const atNote = client(`${SITE}#/notes/A%C3%A7%C3%A3o.md`)
    const atHome = client(`${SITE}index.html`)
    const odd = client(`${SITE}#precos`)
    const site = client(`${SITE}precos/`)
    const app = client(`${APP}#/notes/x.md`)
    const frame = client(`${SITE}#/review`, 'nested')
    const worker = loadWorker({
      cacheNames: [],
      clients: [atNote, atHome, odd, site, app, frame].map((entry) => entry.fake),
      tabs: () => [true, true],
    })
    const replies: unknown[] = []
    await worker.dispatch('message', {
      data: { type: 'hello' },
      ports: [{ postMessage: (reply: unknown) => replies.push(reply) }],
    })
    expect(replies).toEqual([{ type: 'hello', version: '', build: '', entry: '' }])
    expect(worker.posted).toEqual([
      expect.objectContaining({ channel: 'study-dom-app', type: 'prepare' }),
    ])
    expect(atNote.visits).toEqual([`${APP}#/notes/A%C3%A7%C3%A3o.md`])
    expect(atHome.visits).toEqual([APP])
    expect(odd.visits).toEqual([APP])
    expect(site.visits).toEqual([])
    expect(app.visits).toEqual([])
    expect(frame.visits).toEqual([])
  })

  it('moves no page before it is the active worker', async () => {
    // The old pages greet a new worker as soon as it is installed; the browser refuses to move a
    // page for a worker that is not active yet.
    vi.useFakeTimers()
    let activeNow = false
    let tooEarly = 0
    const visits: string[] = []
    const page: FakeClient = {
      id: 'early',
      url: `${SITE}#/review`,
      frameType: 'top-level',
      navigate: (to) => {
        if (!activeNow) {
          tooEarly += 1
          return Promise.reject(new TypeError('not the active worker'))
        }
        visits.push(to)
        return Promise.resolve(page)
      },
    }
    const worker = loadWorker({
      cacheNames: [],
      clients: [page],
      tabs: () => [],
      state: 'installed',
    })
    // The message is not held open until the worker is active: the browser waits for it to end
    // before it activates the worker.
    await worker.dispatch('message', { data: { type: 'hello' }, ports: [] })
    // And it asks again to take over (Chromium sometimes leaves it waiting after the install).
    expect(worker.skipped).toBe(true)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(visits).toEqual([])
    activeNow = true
    await worker.dispatch('activate')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(tooEarly).toBe(0)
    expect(visits).toEqual([`${APP}#/review`])
  })

  it('tries again a page that refused to move while it is still open', async () => {
    vi.useFakeTimers()
    let refusals = 1
    const visits: string[] = []
    const page: FakeClient = {
      id: 'refusing',
      url: `${SITE}#/review`,
      frameType: 'top-level',
      navigate: (to) => {
        if (refusals-- > 0) return Promise.reject(new TypeError('not the active worker'))
        visits.push(to)
        return Promise.resolve(page)
      },
    }
    const worker = loadWorker({ cacheNames: [], clients: [page], tabs: () => [] })
    const done = worker.dispatch('message', { data: { type: 'hello' }, ports: [] })
    await vi.advanceTimersByTimeAsync(6_000)
    await done
    expect(visits).toEqual([`${APP}#/review`])
  })

  it('carries the page that spoke even when the browser does not list it yet', async () => {
    // Chromium, while the worker takes over, may answer matchAll with nothing.
    const page = client(`${SITE}#/review`)
    const worker = loadWorker({ cacheNames: [], clients: [], tabs: () => [true] })
    await worker.dispatch('message', { data: { type: 'hello' }, ports: [], source: page.fake })
    expect(page.visits).toEqual([`${APP}#/review`])
  })

  it('moves nothing while a tab cannot save, and tries again', async () => {
    vi.useFakeTimers()
    const page = client(`${SITE}#/notes/x.md`)
    let saves = [true, false]
    const worker = loadWorker({ cacheNames: [], clients: [page.fake], tabs: () => saves })
    const done = worker.dispatch('message', { data: { type: 'status' }, ports: [] })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(page.visits).toEqual([])
    expect(worker.posted).toEqual([
      expect.objectContaining({ type: 'prepare' }),
      expect.objectContaining({ type: 'cancel' }),
    ])
    saves = [true, true]
    await vi.advanceTimersByTimeAsync(6_000)
    await done
    expect(page.visits).toEqual([`${APP}#/notes/x.md`])
  })

  it('gives up after a while when a tab never saves, leaving it where it is', async () => {
    vi.useFakeTimers()
    const page = client(SITE)
    const worker = loadWorker({ cacheNames: [], clients: [page.fake], tabs: () => [false] })
    const done = worker.dispatch('message', { data: { type: 'hello' }, ports: [] })
    await vi.advanceTimersByTimeAsync(3 * 60_000)
    await done
    expect(page.visits).toEqual([])
  })
})
