// The retiring worker. Until v0.26.0 the app lived at the site's root and registered a service
// worker from this address (scope: the site's root folder) that kept the app in caches named
// `study-dom-app-<build>` and answered the root address with the app from them. The app now lives
// in app/ with a worker of its own; the site took the root. Browsers look for a new version of
// that old worker whenever a page under its folder opens (the site, or the app at app/), and they
// get this script, which:
// 1. takes over at once and unregisters the old registration: from then on the root address is
//    the site's, answered by the network;
// 2. deletes the old worker's caches, and only those (the app's worker in app/ names its caches
//    after its folder, `study-dom-app:/study-dom/app/:<build>`, and keeps them);
// 3. carries the app's pages of the old version still open (the app at the root address, maybe
//    served from those caches a moment ago) to the app at app/, at the same route: first every one
//    of them saves its edits (the old version's own "prepare" step of its update), and only when
//    all saved are they moved. One that cannot save stays, says so, and offers "Atualizar".
// It answers no requests. build/assemble-pages.ts fills in the two quoted placeholders.
// It can be removed once nobody still has the old worker: see docs/architecture.md.

const APP_BASE = '__APP_BASE__'
const APP_ROUTE = new RegExp('__APP_ROUTE__')
/** Names of the caches of the app's worker up to v0.26.0 (src/service-worker/caches.ts then). */
const OLD_CACHE = /^study-dom-app-[0-9a-f]{8,64}$/u
/** The channel the app's tabs of v0.26.0 and earlier talk on (src/app/offline/controller.ts). */
const OLD_CHANNEL = 'study-dom-app'
/** As in that version: tabs answer within this time, then report once their edits are saved. */
const ACK_WINDOW_MS = 500
const SAVE_TIMEOUT_MS = 15_000
/** A tab that could not save is asked again this often, for this long. */
const RETRY_MS = 5_000
const GIVE_UP_MS = 2 * 60_000

const scope = new URL(self.registration.scope)

/** This worker is the active one (or becoming it): only then may it move the pages it controls. */
function isActive(orActivating = false) {
  if (self.serviceWorker !== undefined) {
    const { state } = self.serviceWorker
    return state === 'activated' || (orActivating && state === 'activating')
  }
  const { active, installing, waiting } = self.registration
  return active !== null && installing === null && waiting === null
}

let markActive = () => undefined
/**
 * Settles once this worker is active. The old pages may speak to it before (they greet a new
 * worker as soon as it is installed), and moving a page is refused until then ("This service
 * worker is not the client's active service worker", seen in Chromium). A worker woken again
 * later is already active and gets no activate event.
 */
const active = new Promise((resolve) => {
  markActive = resolve
  if (isActive()) resolve()
})

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  // Not awaited: activation needs nothing from it, and new pages stop coming under this
  // registration as soon as the browser runs it.
  self.registration.unregister().catch(() => undefined)
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (OLD_CACHE.test(name)) await caches.delete(name)
      }
      markActive()
      // The old pages it now controls, and those that spoke while it waited to take over (see the
      // message listener). Not part of the activation: that would hold it until every tab saved.
      void carry()
    })(),
  )
})

/** A page of the app of the old version: the root address (the old worker answered it with the app). */
function isOldAppPage(client) {
  if (client.frameType !== 'top-level') return false
  const url = new URL(client.url)
  return (
    url.origin === scope.origin &&
    (url.pathname === scope.pathname || url.pathname === `${scope.pathname}index.html`)
  )
}

/** Where a page of the old version goes: the app, at the same route when it is one of the app's. */
function destination(pageUrl) {
  const hash = new URL(pageUrl).hash
  return new URL(APP_BASE + (APP_ROUTE.test(hash) ? hash : ''), pageUrl).href
}

function randomId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/**
 * Asks every open tab of the old version to save its edits, as that version does before it
 * updates (its "prepare" message). True when every tab that answered saved.
 */
function saveEverywhere(channel) {
  const id = randomId()
  return new Promise((resolve) => {
    const answered = new Set()
    const saved = new Map()
    let counting = true
    const finish = (ok) => {
      channel.removeEventListener('message', listener)
      clearTimeout(ackTimer)
      clearTimeout(saveTimer)
      if (!ok) channel.postMessage({ type: 'cancel', id })
      resolve(ok)
    }
    const settle = () => {
      if (!counting && [...answered].every((tab) => saved.has(tab))) {
        finish([...saved.values()].every(Boolean))
      }
    }
    const listener = (event) => {
      const message = event.data
      if (message === null || typeof message !== 'object' || message.id !== id) return
      if (message.type === 'ack') answered.add(message.tab)
      if (message.type === 'ready') {
        answered.add(message.tab)
        saved.set(message.tab, message.ok === true)
        settle()
      }
    }
    channel.addEventListener('message', listener)
    channel.postMessage({ type: 'prepare', id })
    const ackTimer = setTimeout(() => {
      counting = false
      settle()
    }, ACK_WINDOW_MS)
    const saveTimer = setTimeout(() => {
      finish(false)
    }, SAVE_TIMEOUT_MS)
  })
}

/**
 * Pages that spoke to this worker. While it takes over, the browser may not list yet the pages it
 * controls (seen in Chromium: `matchAll` empty for the hello a page sends when its worker
 * changes), so the page that sent a message is carried too.
 */
const speakers = new Map()

/** Moves the old version's open pages to the app once all of them saved. True when none is left. */
async function carryOnce() {
  const pages = new Map(speakers)
  speakers.clear()
  for (const client of await self.clients.matchAll({ type: 'window' })) pages.set(client.id, client)
  const old = [...pages.values()].filter(isOldAppPage)
  if (old.length === 0) return true
  const channel = new BroadcastChannel(OLD_CHANNEL)
  try {
    if (!(await saveEverywhere(channel))) {
      for (const page of old) if (!speakers.has(page.id)) speakers.set(page.id, page)
      return false
    }
  } finally {
    channel.close()
  }
  const moved = await Promise.all(
    old.map((page) =>
      page.navigate(destination(page.url)).then(
        () => true,
        () => false,
      ),
    ),
  )
  // A page that refused (not this worker's yet) is tried again; one that is gone is not.
  let left = 0
  for (const [index, page] of old.entries()) {
    if (moved[index] === true) continue
    if ((await self.clients.get(page.id)) === undefined) continue
    speakers.set(page.id, page)
    left += 1
  }
  return left === 0
}

let carrying = null

/**
 * Carries the old pages over, asking again for a while while some tab cannot save, and once more
 * when a page spoke during a round.
 */
function carry() {
  carrying ??= (async () => {
    await active
    const deadline = Date.now() + GIVE_UP_MS
    for (;;) {
      const done = await carryOnce()
      if (done && speakers.size === 0) return
      if (Date.now() >= deadline) return
      if (!done) await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
    }
  })().finally(() => {
    carrying = null
  })
  return carrying
}

// The old version's pages talk to the worker that controls them: they say hello when it changes
// (this worker taking over) and when they start. They get an answer at once (a build that is not
// theirs), and the carrying starts.
self.addEventListener('message', (event) => {
  const request = event.data
  const port = event.ports[0]
  if (request === null || typeof request !== 'object') return
  port?.postMessage(
    request.type === 'hello' ? { type: 'hello', version: '', build: '', entry: '' } : null,
  )
  const source = event.source
  if (source !== null && typeof source === 'object' && 'navigate' in source) {
    speakers.set(source.id, source)
  }
  if (isActive(true)) {
    event.waitUntil(carry())
  } else {
    // Still waiting: the old pages greet a worker as soon as it is installed. Chromium sometimes
    // leaves it waiting despite skipWaiting() during install (seen: still "installed" seconds
    // later, with the old pages open); asking again makes it take over. The message is not held
    // open until then: the carrying starts once it is activated.
    event.waitUntil(self.skipWaiting())
  }
})
