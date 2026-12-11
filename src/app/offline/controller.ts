import {
  WORKER_SCRIPT,
  type FileGroup,
  type HelloReply,
  type MissingNotice,
  type PageRequest,
  type StatusReply,
} from '@/service-worker/protocol'
import { NO_UPDATE, nextUpdateState, type UpdateEvent, type UpdateState } from './update'

// The page's side of the service worker: registers it, notices new versions, runs the update
// across every open tab, and asks the worker about (and for) the files kept for offline use.
// Without a worker (development, tests, a browser or window that refuses it) the app works the
// same, only without offline use and update notices.

export type OfflineSupport = 'off' | 'starting' | 'on' | 'failed'

export interface DownloadProgress {
  status: 'running' | 'done' | 'cancelled' | 'failed'
  loaded: number
  total: number
}

export interface OfflineSnapshot {
  support: OfflineSupport
  update: UpdateState
  /** The version of the build waiting to take over, when known. */
  newVersion: string | null
  /** The last part of the app the worker could not give this page (not cached, no network). */
  missing: FileGroup | null
  /** What the worker has cached, as of the last refresh. */
  storage: StatusReply | null
  download: DownloadProgress | null
}

export interface OfflineController {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => OfflineSnapshot
  applyUpdate: () => Promise<void>
  refreshStorage: () => Promise<void>
  downloadAll: () => Promise<void>
  cancelDownload: () => void
  /** Removes every cached file except this version's shell. Resolves false if it could not. */
  clearCache: () => Promise<boolean>
}

export interface OfflineOptions {
  /** Saves every pending edit of this page; false when text stays unsaved. */
  flush: () => Promise<boolean>
  /** The URL of the page's entry script: which build this page runs. */
  entryUrl: string
  /** The app's address (document.baseURI): the worker's scope. */
  base: string
}

/**
 * The tabs of the app talk on a channel named after the app's folder. The app's pages of v0.26.0
 * and earlier (served from the site's root folder, before the app moved to app/) use
 * 'study-dom-app' and act on what they hear there; the retiring worker at that address uses it to
 * have them save before it carries them over. This app's tabs must neither hear nor answer that.
 */
function channelName(scope: string): string {
  return `study-dom-app:${new URL(scope).pathname}`
}
/** How often an open app asks for a new version. */
const CHECK_EVERY_MS = 30 * 60_000
/** Tabs answer an update request within this time, then report once their edits are saved. */
const ACK_WINDOW_MS = 500
const SAVE_TIMEOUT_MS = 15_000
/** How long a page waits, after it starts, before letting older builds' caches go. */
const CLEANUP_DELAY_MS = 3000
const PARALLEL_DOWNLOADS = 4
/**
 * How long, after the first worker takes a page over, the page still tells it about requests it had
 * begun before: they finish outside the worker.
 */
const LATE_FILES_MS = 5 * 60_000

type TabMessage =
  | { type: 'prepare'; id: string }
  | { type: 'ack'; id: string; tab: string }
  | { type: 'ready'; id: string; tab: string; ok: boolean }
  | { type: 'cancel'; id: string }
  | { type: 'go'; id: string }
  | { type: 'who'; id: string }
  | { type: 'here'; id: string; entry: string }

function randomId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/** The path of a URL under the app's folder (`assets/x.js`), or null outside it. */
export function pathUnder(url: string, base: string): string | null {
  try {
    const folder = new URL('./', base)
    const parsed = new URL(url, base)
    if (parsed.origin !== folder.origin || !parsed.pathname.startsWith(folder.pathname)) {
      return null
    }
    return decodeURIComponent(parsed.pathname.slice(folder.pathname.length))
  } catch {
    return null
  }
}

const INACTIVE: OfflineSnapshot = {
  support: 'off',
  update: NO_UPDATE,
  newVersion: null,
  missing: null,
  storage: null,
  download: null,
}

/** The controller of an app without a service worker (development, tests). */
export const inactiveOffline: OfflineController = {
  subscribe: () => () => undefined,
  getSnapshot: () => INACTIVE,
  applyUpdate: () => Promise.resolve(),
  refreshStorage: () => Promise.resolve(),
  downloadAll: () => Promise.resolve(),
  cancelDownload: () => undefined,
  clearCache: () => Promise.resolve(false),
}

function ask<T>(
  worker: ServiceWorker,
  request: PageRequest,
  timeoutMs = 10_000,
): Promise<T | null> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    const timer = setTimeout(() => {
      port1.close()
      resolve(null)
    }, timeoutMs)
    port1.onmessage = (event: MessageEvent<unknown>) => {
      clearTimeout(timer)
      port1.close()
      resolve(event.data as T | null)
    }
    worker.postMessage(request, [port2])
  })
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function activated(worker: ServiceWorker): Promise<void> {
  if (worker.state === 'activated') return Promise.resolve()
  return new Promise((resolve) => {
    const listener = () => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        worker.removeEventListener('statechange', listener)
        resolve()
      }
    }
    worker.addEventListener('statechange', listener)
  })
}

/**
 * Asks every worker registered for a folder that encloses the app's (the site's root, where the
 * app lived before it moved to app/) to look for a new version of itself. What the site serves
 * there now is a worker that retires the old registration and its caches; browsers look for it
 * when a page of that folder opens, and this makes it happen also for someone who only opens the
 * app at its new address. An update check changes nothing when the script is the same.
 */
async function updateEnclosingWorkers(container: ServiceWorkerContainer, scope: string) {
  try {
    for (const other of await container.getRegistrations()) {
      if (other.scope !== scope && scope.startsWith(other.scope)) {
        other.update().catch(() => undefined)
      }
    }
  } catch {
    // Nothing to ask, or the browser refuses: the old worker still retires on a visit to its folder.
  }
}

export function startOffline(options: OfflineOptions): OfflineController {
  const listeners = new Set<() => void>()
  let snapshot: OfflineSnapshot = { ...INACTIVE, support: 'starting' }
  const set = (patch: Partial<OfflineSnapshot>) => {
    snapshot = { ...snapshot, ...patch }
    for (const listener of listeners) listener()
  }
  const dispatch = (event: UpdateEvent) => {
    set({ update: nextUpdateState(snapshot.update, event) })
  }

  const entry = pathUnder(options.entryUrl, options.base)
  const scope = new URL('./', options.base).href
  const workerUrl = new URL(WORKER_SCRIPT, options.base).href
  const tab = randomId()
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName(scope)) : null
  const container = 'serviceWorker' in navigator ? navigator.serviceWorker : null
  /**
   * The worker controlling this page, when it is the app's own. A page can be controlled by the
   * worker of an enclosing folder (the app's worker from before it moved to app/, until it retires,
   * on the first visit to the new address): that one is not a version of this app, and nothing is
   * asked of it.
   */
  const ownController = (): ServiceWorker | null => {
    const controller = container?.controller ?? null
    return controller?.scriptURL === workerUrl ? controller : null
  }
  let registration: ServiceWorkerRegistration | null = null
  /** Another tab accepted an update: when the new version takes over, this page reloads too. */
  let acceptedElsewhere = false
  let downloading: AbortController | null = null
  let lastCheck = 0

  const check = () => {
    lastCheck = Date.now()
    registration?.update().catch(() => undefined)
  }

  async function reloadAfterSaving(): Promise<void> {
    dispatch({ type: 'taken-over' })
    const saved = await options.flush().catch(() => false)
    if (!saved) {
      dispatch({ type: 'unsaved', where: 'here' })
      return
    }
    dispatch({ type: 'go' })
    location.reload()
  }

  // ---- other tabs -----------------------------------------------------------------------------

  const post = (message: TabMessage) => {
    channel?.postMessage(message)
  }

  /** Asks every other open tab to save its edits. True when all of them did. */
  function prepareOtherTabs(id: string): Promise<boolean> {
    if (channel === null) return Promise.resolve(true)
    const target = channel
    return new Promise((resolve) => {
      const answered = new Set<string>()
      const saved = new Map<string, boolean>()
      let counting = true
      const finish = (ok: boolean) => {
        target.removeEventListener('message', listener)
        clearTimeout(ackTimer)
        clearTimeout(saveTimer)
        resolve(ok)
      }
      const settle = () => {
        if (!counting && [...answered].every((other) => saved.has(other))) {
          finish([...saved.values()].every(Boolean))
        }
      }
      const listener = (event: MessageEvent<TabMessage>) => {
        const message = event.data
        if (message.id !== id) return
        if (message.type === 'ack') answered.add(message.tab)
        if (message.type === 'ready') {
          answered.add(message.tab)
          saved.set(message.tab, message.ok)
          settle()
        }
      }
      target.addEventListener('message', listener)
      post({ type: 'prepare', id })
      const ackTimer = setTimeout(() => {
        counting = false
        settle()
      }, ACK_WINDOW_MS)
      const saveTimer = setTimeout(() => {
        finish(false)
      }, SAVE_TIMEOUT_MS)
    })
  }

  /** The entry scripts of the other open tabs: which builds they run. */
  function otherTabsEntries(): Promise<string[]> {
    if (channel === null) return Promise.resolve([])
    const target = channel
    const id = randomId()
    const entries: string[] = []
    return new Promise((resolve) => {
      const listener = (event: MessageEvent<TabMessage>) => {
        const message = event.data
        if (message.type === 'here' && message.id === id) entries.push(message.entry)
      }
      target.addEventListener('message', listener)
      post({ type: 'who', id })
      setTimeout(() => {
        target.removeEventListener('message', listener)
        resolve(entries)
      }, ACK_WINDOW_MS)
    })
  }

  channel?.addEventListener('message', (event: MessageEvent<TabMessage>) => {
    const message = event.data
    switch (message.type) {
      case 'prepare':
        acceptedElsewhere = true
        post({ type: 'ack', id: message.id, tab })
        void options
          .flush()
          .catch(() => false)
          .then((ok) => {
            post({ type: 'ready', id: message.id, tab, ok })
            if (!ok) {
              // The update waits for this tab: say so here, where the unsaved text is.
              dispatch({ type: 'found', how: 'activate' })
              dispatch({ type: 'accept' })
              dispatch({ type: 'unsaved', where: 'here' })
            }
          })
        break
      case 'cancel':
        acceptedElsewhere = false
        break
      case 'go':
        acceptedElsewhere = true
        // A page the worker does not control (opened with a forced reload) hears no takeover.
        if (ownController() === null) {
          const waiting = registration?.waiting
          if (waiting !== null && waiting !== undefined) {
            void activated(waiting).then(reloadAfterSaving)
          }
        }
        break
      case 'who':
        if (entry !== null) post({ type: 'here', id: message.id, entry })
        break
      case 'ack':
      case 'ready':
      case 'here':
        break
    }
  })

  // ---- the worker -----------------------------------------------------------------------------

  async function consider(worker: ServiceWorker | null): Promise<void> {
    // A worker installed while another runs is a new version, waiting for the person.
    if (worker === null || registration?.active === null || worker !== registration?.waiting) {
      return
    }
    worker.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && registration?.waiting === null) {
        set({ newVersion: null })
        dispatch({ type: 'lost' })
      }
    })
    const hello = await ask<HelloReply>(worker, { type: 'hello' })
    set({ newVersion: hello?.version ?? null })
    dispatch({ type: 'found', how: 'activate' })
  }

  /**
   * Stores what this page fetched before the worker controlled it (its first visit), and what it
   * was still fetching then: those requests end outside the worker, after the takeover.
   */
  function warm(worker: ServiceWorker, takenOver: number): void {
    const send = (entries: PerformanceEntryList) => {
      const paths = entries
        .filter((entry) => entry.startTime < takenOver)
        .map((entry) => pathUnder(entry.name, options.base))
        .filter((path) => path !== null)
      if (paths.length > 0) void ask(worker, { type: 'warm', paths }, 120_000)
    }
    send(performance.getEntriesByType('resource'))
    if (typeof PerformanceObserver !== 'function') return
    const late = new PerformanceObserver((list) => {
      send(list.getEntries())
    })
    late.observe({ type: 'resource' })
    setTimeout(() => {
      late.disconnect()
    }, LATE_FILES_MS)
  }

  async function onControllerChange(): Promise<void> {
    const takenOver = performance.now()
    const controller = ownController()
    if (controller === null) return
    const accepted =
      acceptedElsewhere ||
      snapshot.update.status === 'applying' ||
      snapshot.update.status === 'reloading'
    const hello = await ask<HelloReply>(controller, { type: 'hello' })
    if (hello !== null && hello.entry === entry) {
      // The first worker took over the page that installed it.
      if (!accepted) warm(controller, takenOver)
      return
    }
    if (accepted) await reloadAfterSaving()
    else dispatch({ type: 'found', how: 'reload' })
  }

  /**
   * A page that started loading while the first worker installed, and arrived after the worker
   * took over the pages open then, is left out: the takeover reaches only pages already running,
   * and nothing brings it in later. It asks the active worker to take it too, when that worker is
   * this page's build; a worker of another build waits for a reload, as before.
   */
  async function joinActiveWorker(current: ServiceWorkerRegistration): Promise<void> {
    const active = current.active
    if (active === null) return
    await activated(active)
    if (ownController() !== null || active.state !== 'activated') return
    const hello = await ask<HelloReply>(active, { type: 'hello' })
    if (hello?.entry === entry && ownController() === null) await ask(active, { type: 'claim' })
  }

  async function start(): Promise<void> {
    if (container === null || !window.isSecureContext) {
      set({ support: 'off' })
      return
    }
    container.addEventListener('controllerchange', () => {
      void onControllerChange()
    })
    container.addEventListener('message', (event: MessageEvent<unknown>) => {
      const notice = event.data as MissingNotice | null
      if (notice?.type === 'missing') set({ missing: notice.group })
    })
    container.startMessages()
    try {
      registration = await container.register(workerUrl, { scope, updateViaCache: 'none' })
    } catch {
      // A private window, a browser that refuses service workers: the app works as without one.
      set({ support: 'failed' })
      return
    }
    set({ support: 'on' })
    const current = registration
    current.addEventListener('updatefound', () => {
      const installing = current.installing
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed') void consider(current.waiting)
      })
    })
    void consider(current.waiting)
    check()
    setInterval(check, CHECK_EVERY_MS)
    void updateEnclosingWorkers(container, scope)

    const controller = ownController()
    if (controller !== null) {
      const hello = await ask<HelloReply>(controller, { type: 'hello' })
      if (hello !== null && hello.entry !== entry) dispatch({ type: 'found', how: 'reload' })
      else if (hello !== null) {
        await delay(CLEANUP_DELAY_MS)
        const others = await otherTabsEntries()
        if (others.every((other) => other === entry)) await ask(controller, { type: 'cleanup' })
      }
    } else {
      await joinActiveWorker(current)
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > CHECK_EVERY_MS / 2) {
      check()
    }
  })
  window.addEventListener('online', () => {
    set({ missing: null })
    check()
  })

  async function refreshStorage(): Promise<void> {
    const controller = ownController()
    if (controller === null) {
      set({ storage: null })
      return
    }
    set({ storage: await ask<StatusReply>(controller, { type: 'status' }) })
  }

  async function applyUpdate(): Promise<void> {
    const state = snapshot.update
    if (state.status !== 'available' && state.status !== 'blocked') return
    dispatch({ type: 'accept' })
    if (!(await options.flush().catch(() => false))) {
      dispatch({ type: 'unsaved', where: 'here' })
      return
    }
    const waiting = registration?.waiting ?? null
    if (state.how === 'reload' || waiting === null) {
      dispatch({ type: 'go' })
      location.reload()
      return
    }
    const id = randomId()
    if (!(await prepareOtherTabs(id))) {
      post({ type: 'cancel', id })
      dispatch({ type: 'unsaved', where: 'elsewhere' })
      return
    }
    dispatch({ type: 'go' })
    post({ type: 'go', id })
    waiting.postMessage({ type: 'activate' } satisfies PageRequest)
    // The takeover reloads this page (see onControllerChange). A page the worker does not
    // control hears no takeover, so it reloads once the new version is active.
    await activated(waiting)
    await delay(3000)
    if (snapshot.update.status === 'reloading') await reloadAfterSaving()
  }

  async function downloadAll(): Promise<void> {
    const controller = ownController()
    if (downloading !== null || controller === null) return
    const abort = new AbortController()
    downloading = abort
    const status = await ask<StatusReply>(controller, { type: 'status' })
    const queue = [...(status?.missing ?? [])]
    const total = queue.reduce((sum, file) => sum + file.size, 0)
    let loaded = 0
    let failed = status === null
    set({ download: { status: 'running', loaded, total } })
    // A function, not the property: it changes while a download is awaited.
    const cancelled = () => abort.signal.aborted
    const lane = async () => {
      for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
        if (cancelled() || failed) return
        try {
          const response = await fetch(new URL(file.path, options.base), { signal: abort.signal })
          if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
          // Read to the end: the worker stores the file as it passes through.
          await response.arrayBuffer()
          loaded += file.size
          if (!cancelled()) set({ download: { status: 'running', loaded, total } })
        } catch {
          if (!cancelled()) failed = true
        }
      }
    }
    await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, lane))
    downloading = null
    const ending = abort.signal.aborted ? 'cancelled' : failed ? 'failed' : 'done'
    set({ download: { status: ending, loaded, total } })
    // The worker finishes storing the last files just after the page has read them.
    await delay(500)
    await refreshStorage()
  }

  void start()

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    applyUpdate,
    refreshStorage,
    downloadAll,
    cancelDownload() {
      downloading?.abort()
    },
    async clearCache() {
      const controller = ownController()
      if (controller === null) return false
      downloading?.abort()
      const reply = await ask(controller, { type: 'clear' }, 60_000)
      set({ download: null })
      await refreshStorage()
      return reply !== null
    },
  }
}
