import {
  buildOfCache,
  cacheName,
  cacheStatus,
  clearablePaths,
  otherBuildCaches,
  toHex,
} from './caches'
import {
  HASH_HEADER,
  type BuildFile,
  type BuildManifest,
  type DoneReply,
  type HelloReply,
  type MissingNotice,
  type PageRequest,
  type StatusReply,
} from './protocol'
import { pathInScope, routeRequest, type RequestRoute } from './routing'

// The app's service worker. It answers only for the app's own files (same origin, under its own
// folder) and keeps them in one cache per build, each file checked against the hash the build
// recorded. It never reads or writes the person's data: the vault (origin private file system),
// IndexedDB and localStorage are not touched here.
//
// - Opening the app gets this build's index.html; the files it names come from this build's cache.
// - What the first screen needs is stored when the worker installs. The rest is stored the first
//   time it is fetched (or all at once, when the page asks for every missing file).
// - A new build installs beside the running one and waits. It takes over only when a page asks it
//   to (the person accepted the update, after every open tab saved its edits), or when no page of
//   the app is open any more.
// - Caches of older builds stay until a page of this build says no open page needs them.

declare const self: ServiceWorkerGlobalScope
/** Written in by the build (see build/service-worker.ts). */
declare const __BUILD_MANIFEST__: BuildManifest

const manifest = __BUILD_MANIFEST__
const scope = self.registration.scope
const ownCache = cacheName(scope, manifest.build)
const byPath = new Map<string, BuildFile>(manifest.files.map((file) => [file.path, file]))
const known = new Set(byPath.keys())

/** How many files are fetched at once while installing or storing a batch. */
const PARALLEL = 6

function urlOf(path: string): string {
  return new URL(path, scope).href
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', bytes))
}

/** A response to keep: only the type and the hash it was checked against. */
function storable(bytes: ArrayBuffer, file: BuildFile, type: string | null): Response {
  const headers = new Headers({ [HASH_HEADER]: file.sha256 })
  if (type !== null) headers.set('content-type', type)
  return new Response(bytes, { status: 200, headers })
}

/**
 * Fetches a file of this build and stores it if, and only if, its bytes are the build's. The site's
 * HTTP cache and CDN may still hold another build's copy of a file without a hash in its name
 * (index.html, Excalidraw's fonts), so a mismatch is asked again past every cache.
 */
async function fetchAndStore(cache: Cache, file: BuildFile): Promise<boolean> {
  for (const mode of ['no-cache', 'reload'] as const) {
    const response = await fetch(urlOf(file.path), { cache: mode, credentials: 'same-origin' })
    if (!response.ok) return false
    const bytes = await response.arrayBuffer()
    if ((await sha256(bytes)) !== file.sha256) continue
    await cache.put(urlOf(file.path), storable(bytes, file, response.headers.get('content-type')))
    return true
  }
  return false
}

async function inBatches<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const lanes = Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]
      if (item !== undefined) await work(item)
    }
  })
  await Promise.all(lanes)
}

async function appCaches(): Promise<string[]> {
  return (await caches.keys()).filter((name) => buildOfCache(name, scope) !== null)
}

async function cachedPaths(cache: Cache): Promise<Set<string>> {
  const paths = new Set<string>()
  for (const request of await cache.keys()) {
    const path = pathInScope(request.url, scope)
    if (path !== null) paths.add(path)
  }
  return paths
}

/**
 * Copies from older builds' caches every file this build has with the same path and bytes, so an
 * update keeps what was already downloaded (Python, the fonts) without fetching it again.
 */
async function carryOver(cache: Cache): Promise<void> {
  const have = await cachedPaths(cache)
  for (const name of otherBuildCaches(await appCaches(), scope, manifest.build)) {
    const older = await caches.open(name)
    for (const request of await older.keys()) {
      const path = pathInScope(request.url, scope)
      if (path === null || have.has(path)) continue
      const file = byPath.get(path)
      const response = await older.match(request)
      if (file === undefined || response?.headers.get(HASH_HEADER) !== file.sha256) continue
      await cache.put(urlOf(path), response)
      have.add(path)
    }
  }
}

async function precache(): Promise<void> {
  const cache = await caches.open(ownCache)
  await carryOver(cache)
  const have = await cachedPaths(cache)
  const needed = manifest.files.filter((file) => file.group === 'shell' && !have.has(file.path))
  await inBatches(needed, async (file) => {
    if (!(await fetchAndStore(cache, file))) {
      // The install fails and is tried again at the next update check; the running version stays.
      throw new Error(`${file.path} could not be fetched as this build has it`)
    }
  })
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      await precache()
      // The first worker has nothing to replace: it starts right away. A new build waits.
      if (self.registration.active === null) await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  // Pages opened before the first worker existed come under it, so what they fetch from now on
  // is stored too.
  event.waitUntil(self.clients.claim())
})

// ---- answering requests ---------------------------------------------------------------------

async function tellMissing(clientId: string, file: BuildFile): Promise<void> {
  const notice: MissingNotice = { type: 'missing', path: file.path, group: file.group }
  const client = clientId === '' ? undefined : await self.clients.get(clientId)
  if (client?.type === 'window') {
    client.postMessage(notice)
    return
  }
  // A request of a worker (the index) or of an unknown client: every page of the app hears it.
  for (const page of await self.clients.matchAll({ type: 'window' })) page.postMessage(notice)
}

async function fromOtherBuilds(url: string): Promise<Response | undefined> {
  for (const name of otherBuildCaches(await appCaches(), scope, manifest.build)) {
    const hit = await (await caches.open(name)).match(url)
    if (hit !== undefined) return hit
  }
  return undefined
}

async function storeChecked(
  cache: Cache,
  file: BuildFile,
  body: ReadableStream<Uint8Array>,
  type: string | null,
): Promise<void> {
  const bytes = await new Response(body).arrayBuffer()
  if ((await sha256(bytes)) !== file.sha256) return
  await cache.put(urlOf(file.path), storable(bytes, file, type))
}

async function serveFile(
  event: FetchEvent,
  route: Extract<RequestRoute, { kind: 'file' }>,
): Promise<Response> {
  const cache = await caches.open(ownCache)
  const url = urlOf(route.path)
  const hit = await cache.match(url)
  if (hit !== undefined) return hit

  const file = byPath.get(route.path)
  if (!route.known || file === undefined) {
    // A hashed file of another build: the page asking for it has not reloaded since an update.
    return (await fromOtherBuilds(url)) ?? fetch(event.request)
  }

  let response: Response
  try {
    response = await fetch(url, { credentials: 'same-origin' })
  } catch {
    void tellMissing(event.clientId, file)
    return Response.error()
  }
  if (!response.ok || response.body === null) return response
  // The page gets the bytes as they arrive (Python's download shows its progress); a copy is
  // stored once it is complete and matches the build's hash.
  const [toPage, toStore] = response.body.tee()
  const type = response.headers.get('content-type')
  event.waitUntil(storeChecked(cache, file, toStore, type).catch(() => undefined))
  return new Response(toPage, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

async function serveShell(event: FetchEvent): Promise<Response> {
  const hit = await (await caches.open(ownCache)).match(urlOf('index.html'))
  return hit ?? fetch(event.request)
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const route = routeRequest(
    {
      method: request.method,
      url: request.url,
      mode: request.mode,
      range: request.headers.has('range'),
    },
    scope,
    known,
  )
  if (route.kind === 'shell') event.respondWith(serveShell(event))
  else if (route.kind === 'file') event.respondWith(serveFile(event, route))
})

// ---- messages from the app's pages ----------------------------------------------------------

/** While a newer worker is installing or waiting, its cache must stay: nothing is deleted then. */
function newerWorkerPending(): boolean {
  return self.registration.installing !== null || self.registration.waiting !== null
}

async function status(): Promise<StatusReply> {
  const cache = await caches.open(ownCache)
  const others = otherBuildCaches(await appCaches(), scope, manifest.build)
  return cacheStatus(manifest, await cachedPaths(cache), others.length)
}

async function warm(paths: readonly string[]): Promise<void> {
  const cache = await caches.open(ownCache)
  const have = await cachedPaths(cache)
  const files = paths
    .filter((path) => !have.has(path))
    .map((path) => byPath.get(path))
    .filter((file) => file !== undefined)
  await inBatches(files, async (file) => {
    await fetchAndStore(cache, file).catch(() => false)
  })
}

async function deleteOtherBuilds(): Promise<void> {
  if (newerWorkerPending()) return
  for (const name of otherBuildCaches(await appCaches(), scope, manifest.build))
    await caches.delete(name)
}

async function clear(): Promise<void> {
  await deleteOtherBuilds()
  const cache = await caches.open(ownCache)
  for (const path of clearablePaths(manifest, await cachedPaths(cache))) {
    await cache.delete(urlOf(path))
  }
}

async function answer(request: PageRequest): Promise<HelloReply | StatusReply | DoneReply> {
  switch (request.type) {
    case 'hello':
      return {
        type: 'hello',
        version: manifest.version,
        build: manifest.build,
        entry: manifest.entry,
      }
    case 'status':
      return status()
    case 'warm':
      await warm(request.paths)
      return { type: 'done' }
    case 'cleanup':
      await deleteOtherBuilds()
      return { type: 'done' }
    case 'clear':
      await clear()
      return { type: 'done' }
    case 'activate':
      await self.skipWaiting()
      return { type: 'done' }
    case 'claim':
      await self.clients.claim()
      return { type: 'done' }
  }
}

self.addEventListener('message', (event) => {
  const request = event.data as PageRequest | null
  const port = event.ports[0]
  if (request === null || typeof request !== 'object' || typeof request.type !== 'string') return
  event.waitUntil(
    answer(request).then(
      (reply) => port?.postMessage(reply),
      () => port?.postMessage(null),
    ),
  )
})
