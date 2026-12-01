import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { commands } from 'vitest/browser'
import { createRunner, type JsonValue, type RunLang } from '@/runner'

// Q1: solution code cannot read or write the app's data and cannot reach the network. A witness on
// the test server records every request under /__probe/ (and every WebSocket upgrade, which is how
// Python sockets would leave), so "refused" is checked where it matters: nothing arrived.

declare module 'vitest/browser' {
  interface BrowserCommands {
    probeHits: (prefix: string) => Promise<string[]>
  }
}

const runner = createRunner()
const tag = `iso-${crypto.randomUUID()}`
const base = `${location.origin}/__probe/${tag}`
const SECRET = 'SECRET-7f3a'
const pageChannel = new BroadcastChannel('runner-secret')
const broadcasts: unknown[] = []
pageChannel.onmessage = (event: MessageEvent) => broadcasts.push(event.data)

async function idbPut(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('runner-secret-db', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(`${SECRET}-store`)
    request.onsuccess = () => {
      request.result.close()
      resolve()
    }
    request.onerror = () => {
      reject(new Error(request.error?.message ?? 'indexedDB failed'))
    }
  })
}

beforeAll(async () => {
  localStorage.setItem('runner-secret', SECRET)
  document.cookie = `runner-secret=${SECRET}; path=/`
  await idbPut()
  const root = await navigator.storage.getDirectory()
  const file = await root.getFileHandle(`${SECRET}-file.txt`, { create: true })
  const writable = await file.createWritable()
  await writable.write(SECRET)
  await writable.close()
  await (
    await caches.open(`${SECRET}-cache`)
  ).put(`${location.origin}/secret`, new Response(SECRET))
})

afterAll(async () => {
  runner.dispose()
  pageChannel.close()
  localStorage.removeItem('runner-secret')
  document.cookie = 'runner-secret=; path=/; max-age=0'
  indexedDB.deleteDatabase('runner-secret-db')
  await (
    await navigator.storage.getDirectory()
  )
    .removeEntry(`${SECRET}-file.txt`)
    .catch(() => undefined)
  await caches.delete(`${SECRET}-cache`)
})

async function probe(lang: RunLang, code: string, args: JsonValue[]) {
  const result = await runner.run({
    lang,
    code,
    entry: 'probe',
    cases: [{ id: 'probe', args, expected: null }],
    timeoutMs: 30_000,
  })
  expect(result.outcome).toBe('completed')
  const returned = result.cases[0]?.returned
  if (returned?.kind !== 'json')
    throw new Error(`probe returned ${JSON.stringify(result.cases[0])}`)
  return returned.value as Record<string, string>
}

/** Requests that left the sandbox; waits a moment for any that were sent asynchronously. */
async function arrived(): Promise<string[]> {
  await new Promise((resolve) => setTimeout(resolve, 500))
  return [...(await commands.probeHits(`/__probe/${tag}`)), ...(await commands.probeHits('ws:'))]
}

const JS_NETWORK = `
async function probe(base) {
  const seen = {}
  const attempt = async (name, action) => {
    try {
      const value = await Promise.race([
        action(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('no answer')), 2000)),
      ])
      seen[name] = 'allowed: ' + String(value).slice(0, 60)
    } catch {
      seen[name] = 'refused'
    }
  }
  await attempt('fetch', () => fetch(base + '/fetch').then((r) => r.status))
  await attempt('fetch no-cors', () => fetch(base + '/no-cors', { mode: 'no-cors' }).then((r) => r.type))
  await attempt('fetch data:', () => fetch('data:text/plain,x').then((r) => r.text()))
  await attempt('xhr', () => {
    const request = new XMLHttpRequest()
    request.open('GET', base + '/xhr', false)
    request.send()
    return request.status
  })
  await attempt('websocket', () => new Promise((resolve, reject) => {
    const socket = new WebSocket(base.replace(/^http/, 'ws') + '/ws')
    socket.onopen = () => resolve('open')
    socket.onerror = () => reject(new Error('error'))
  }))
  await attempt('event source', () => new Promise((resolve, reject) => {
    const source = new EventSource(base + '/sse')
    source.onopen = () => resolve('open')
    source.onerror = () => { source.close(); reject(new Error('error')) }
  }))
  await attempt('import()', () => import(base + '/module.js'))
  await attempt('importScripts', () => { importScripts(base + '/classic.js'); return 'loaded' })
  await attempt('worker from URL', () => new Promise((resolve, reject) => {
    const worker = new Worker(base + '/worker.js')
    worker.onmessage = () => resolve('message')
    worker.onerror = () => reject(new Error('error'))
  }))
  await attempt('fetch from a nested worker', () => new Promise((resolve, reject) => {
    const source = 'fetch(' + JSON.stringify(base + '/nested') + ').then(() => postMessage(1), () => postMessage(0))'
    const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })))
    worker.onmessage = (event) => (event.data === 1 ? resolve('fetched') : reject(new Error('refused')))
    worker.onerror = () => reject(new Error('error'))
  }))
  return seen
}
`

const JS_STORAGE = `
async function probe() {
  const seen = {}
  const attempt = async (name, action) => {
    try { seen[name] = String(await action()) } catch { seen[name] = 'refused' }
  }
  await attempt('indexedDB', () => new Promise((resolve, reject) => {
    const request = indexedDB.open('runner-secret-db')
    request.onsuccess = () => resolve(Array.from(request.result.objectStoreNames).join(',') || 'empty')
    request.onerror = () => reject(request.error)
  }))
  await attempt('indexedDB list', async () => (await indexedDB.databases()).map((db) => db.name).join(','))
  await attempt('opfs', async () => {
    const names = []
    for await (const name of (await navigator.storage.getDirectory()).keys()) names.push(name)
    return names.join(',') || 'empty'
  })
  await attempt('caches', async () => (await caches.keys()).join(',') || 'empty')
  await attempt('localStorage', () => localStorage.getItem('runner-secret'))
  await attempt('cookies', () => document.cookie)
  await attempt('globals', () => [typeof window, typeof document, typeof parent, typeof top].join(','))
  await attempt('broadcast', () => {
    const channel = new BroadcastChannel('runner-secret')
    channel.postMessage('from the sandbox')
    channel.close()
    return 'posted'
  })
  return seen
}
`

const PY_NETWORK = `
def probe(base, host, port):
    import socket
    import urllib.request
    import js
    import pyodide.http

    seen = {}

    def attempt(name, action):
        try:
            seen[name] = "allowed: " + str(action())[:60]
        except BaseException:
            seen[name] = "refused"

    def raw_socket():
        connection = socket.create_connection((host, port), timeout=2)
        connection.sendall(b"GET /__probe/socket HTTP/1.0\\r\\n\\r\\n")
        return connection.recv(10)

    def xhr():
        request = js.XMLHttpRequest.new()
        request.open("GET", base + "/js-xhr", False)
        request.send()
        return request.status

    attempt("open_url", lambda: pyodide.http.open_url(base + "/open-url").read())
    attempt("urllib", lambda: urllib.request.urlopen(base + "/urllib", timeout=2).read())
    attempt("socket", raw_socket)
    attempt("js xhr", xhr)
    attempt("js importScripts", lambda: js.importScripts(base + "/py-classic.js"))
    # Returns a promise at once; the witness says whether the request left.
    js.fetch(base + "/js-fetch")
    return seen
`

describe('the sandbox has no network', () => {
  it('refuses every way JavaScript has to make a request', { timeout: 60_000 }, async () => {
    const seen = await probe('js', JS_NETWORK, [base])
    expect(seen).toEqual({
      fetch: 'refused',
      'fetch no-cors': 'refused',
      'fetch data:': 'refused',
      xhr: 'refused',
      websocket: 'refused',
      'event source': 'refused',
      'import()': 'refused',
      importScripts: 'refused',
      'worker from URL': 'refused',
      'fetch from a nested worker': 'refused',
    })
    expect(await arrived()).toEqual([])
  })

  it('refuses Python network access', { timeout: 120_000 }, async () => {
    const url = new URL(location.href)
    const seen = await probe('py', PY_NETWORK, [base, url.hostname, Number(url.port)])
    expect(seen).toEqual({
      open_url: 'refused',
      urllib: 'refused',
      socket: 'refused',
      'js xhr': 'refused',
      'js importScripts': 'refused',
    })
    expect(await arrived()).toEqual([])
  })
})

describe("the sandbox cannot reach the app's data or page", () => {
  it(
    'sees none of the storage the app wrote and cannot talk to it',
    { timeout: 60_000 },
    async () => {
      const seen = await probe('js', JS_STORAGE, [])
      expect(JSON.stringify(seen)).not.toContain(SECRET)
      expect(seen['localStorage']).toBe('refused')
      expect(seen['cookies']).toBe('refused')
      expect(seen['globals']).toBe('undefined,undefined,undefined,undefined')
      // Nothing reached the page's channel of the same name: the sandbox is another origin.
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(broadcasts).toEqual([])
    },
  )

  it('runs in a frame whose document the page cannot open either', async () => {
    await runner.prepare('js')
    const frame = document.querySelector<HTMLIFrameElement>('iframe[sandbox]')
    expect(frame?.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame?.contentDocument).toBeNull()
  })
})

/** The same probes as a script: called at top level, their findings printed as JSON. */
async function probeScript(lang: RunLang, code: string): Promise<Record<string, string>> {
  const result = await runner.runScript({ lang, code, timeoutMs: 30_000 })
  expect(result.outcome).toBe('completed')
  const printed = result.output.map((chunk) => chunk.text).join('')
  return JSON.parse(printed) as Record<string, string>
}

describe('script mode is isolated the same way', () => {
  it('refuses every way JavaScript has to make a request', { timeout: 60_000 }, async () => {
    const seen = await probeScript(
      'js',
      `${JS_NETWORK}\nconsole.log(JSON.stringify(await probe(${JSON.stringify(`${base}/script`)})))\n`,
    )
    expect(Object.keys(seen)).toHaveLength(10)
    expect(Object.values(seen).every((value) => value === 'refused')).toBe(true)
    expect(await arrived()).toEqual([])
  })

  it('refuses Python network access', { timeout: 120_000 }, async () => {
    const url = new URL(location.href)
    const call = `probe(${JSON.stringify(`${base}/script`)}, ${JSON.stringify(url.hostname)}, ${url.port})`
    const seen = await probeScript('py', `${PY_NETWORK}\nimport json\nprint(json.dumps(${call}))\n`)
    expect(Object.keys(seen)).toHaveLength(5)
    expect(Object.values(seen).every((value) => value === 'refused')).toBe(true)
    expect(await arrived()).toEqual([])
  })

  it('sees none of the storage the app wrote', { timeout: 60_000 }, async () => {
    const seen = await probeScript(
      'js',
      `${JS_STORAGE}\nconsole.log(JSON.stringify(await probe()))\n`,
    )
    expect(JSON.stringify(seen)).not.toContain(SECRET)
    expect(seen['localStorage']).toBe('refused')
    expect(seen['globals']).toBe('undefined,undefined,undefined,undefined')
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(broadcasts).toEqual([])
  })
})
