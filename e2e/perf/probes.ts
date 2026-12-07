import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import type { AppFixture } from '../app/fixtures'
import { blankPath } from '../app/static-server'
import type { Files } from './data'

// Measuring probes for the performance specs (npm run perf). They watch the built app from the
// outside: an init script wraps the index worker's messages, notes when the first screen shows,
// keeps long tasks and event timings, and (when asked) counts React commits through the
// devtools hook. The app's code is not changed.

const STORAGE_FOLDER = 'study-dom'
const INDEX_DATABASE = 'study-dom-index'
export const RESULTS_DIR = fileURLToPath(new URL('../../test-results/perf', import.meta.url))

export interface ProbeOptions {
  /** Counts React commits and the components each one rendered (slows rendering a little). */
  react?: boolean
}

export interface IndexCall {
  method: string
  at: number
  ms: number
  /** Time to deserialize the answer on the page's main thread. */
  decodeMs: number
}

export interface PerfState {
  marks: Record<string, number>
  /** Main-thread time spent deserializing the index worker's messages. */
  decodeMs: number
  index: { at: number; phase: string; indexed: number; total: number; changed: number }[]
  calls: IndexCall[]
  longtasks: { at: number; ms: number }[]
  /** Times the main thread was held over 50 ms (a 20 ms timer that fired late). */
  gaps: { at: number; ms: number }[]
  events: { name: string; at: number; ms: number; input: number; work: number; present: number }[]
  keys: { key: string; at: number; frame: number }[]
  /** Every key press, as it happens (`keys` gets it only after the next frame). */
  keydowns: { key: string; at: number }[]
  commits: { at: number; rendered: number }[]
}

/** Runs in the page before any of its scripts. */
function probe(options: ProbeOptions): void {
  const perf: PerfState = {
    marks: {},
    decodeMs: 0,
    index: [],
    calls: [],
    longtasks: [],
    gaps: [],
    events: [],
    keys: [],
    keydowns: [],
    commits: [],
  }
  ;(window as unknown as { __perf: PerfState }).__perf = perf

  // The index worker: its status events and how long each call takes.
  const NativeWorker = window.Worker
  class WatchedWorker extends NativeWorker {
    constructor(url: string | URL, init?: WorkerOptions) {
      super(url, init)
      if (!String(url).includes('index.worker')) return
      perf.marks['indexWorker'] ??= performance.now()
      const pending = new Map<number, { method: string; at: number }>()
      const post = this.postMessage.bind(this) as (message: unknown, transfer?: unknown) => void
      this.postMessage = ((message: unknown, transfer?: unknown) => {
        const call = message as { kind?: string; id?: number; method?: string }
        if (call.kind === 'call' && typeof call.id === 'number') {
          pending.set(call.id, { method: String(call.method), at: performance.now() })
        }
        post(message, transfer)
      }) as Worker['postMessage']
      this.addEventListener('message', (event: MessageEvent) => {
        const now = performance.now()
        // The first read of `data` deserializes the message on the page's main thread.
        const data = event.data as {
          kind?: string
          id?: number
          changed?: unknown[]
          status?: { phase: string; indexed?: number; total?: number }
        }
        const decodeMs = performance.now() - now
        perf.decodeMs += decodeMs
        if (data.kind === 'event' && data.status !== undefined) {
          perf.index.push({
            at: now,
            phase: data.status.phase,
            indexed: data.status.indexed ?? 0,
            total: data.status.total ?? 0,
            changed: data.changed?.length ?? 0,
          })
          if (data.status.phase === 'ready') perf.marks['indexReady'] ??= now
        } else if ((data.kind === 'result' || data.kind === 'failure') && data.id !== undefined) {
          const started = pending.get(data.id)
          if (started === undefined) return
          pending.delete(data.id)
          perf.calls.push({
            method: started.method,
            at: started.at,
            ms: now - started.at,
            decodeMs,
          })
          if (started.method === 'tree') perf.marks['treeReady'] ??= now
        }
      })
    }
  }
  window.Worker = WatchedWorker

  // The first frame with a filled <h1>: the first screen someone can use.
  const watchScreen = () => {
    const heading = document.querySelector('h1')
    if (heading !== null && heading.textContent.trim() !== '') {
      perf.marks['firstScreen'] = performance.now()
      return
    }
    requestAnimationFrame(watchScreen)
  }
  requestAnimationFrame(watchScreen)

  // The first row of the file tree in the DOM (the `tree` mark is only the index's answer).
  const rows = new MutationObserver(() => {
    if (document.querySelector('[role="tree"] [role="treeitem"]') === null) return
    perf.marks['treeRows'] = performance.now()
    rows.disconnect()
  })
  rows.observe(document, { childList: true, subtree: true })

  // Times the main thread was held: a 20 ms timer that fires over 50 ms late (Firefox has no
  // long-task entries; this works in every browser). A timer, not animation frames: a frame loop
  // would make the browser paint all the time and change the key-to-frame times.
  let lastTick = performance.now()
  const watchThread = () => {
    const now = performance.now()
    if (now - lastTick > 70) perf.gaps.push({ at: lastTick, ms: now - lastTick })
    lastTick = now
    setTimeout(watchThread, 20)
  }
  setTimeout(watchThread, 20)

  const observe = (type: string, take: (entry: PerformanceEntry) => void, extra = {}) => {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) take(entry)
      }).observe({ type, buffered: true, ...extra })
    } catch {
      // This browser does not report that kind of entry.
    }
  }
  observe('longtask', (entry) => {
    perf.longtasks.push({ at: entry.startTime, ms: entry.duration })
  })
  observe('paint', (entry) => {
    perf.marks[entry.name] = entry.startTime
  })
  observe(
    'event',
    (entry) => {
      const timing = entry as PerformanceEventTiming
      perf.events.push({
        name: timing.name,
        at: timing.startTime,
        ms: timing.duration,
        input: timing.processingStart - timing.startTime,
        work: timing.processingEnd - timing.processingStart,
        present: timing.startTime + timing.duration - timing.processingEnd,
      })
    },
    { durationThreshold: 16 },
  )

  // Key press to the frame after it: the time from the event to the end of the next frame.
  window.addEventListener(
    'keydown',
    (event) => {
      const at = event.timeStamp
      perf.keydowns.push({ key: event.key, at })
      requestAnimationFrame(() => {
        const channel = new MessageChannel()
        channel.port1.onmessage = () => {
          perf.keys.push({ key: event.key, at, frame: performance.now() - at })
        }
        channel.port2.postMessage(0)
      })
    },
    true,
  )

  let reactAsked = options.react === true
  try {
    reactAsked ||= sessionStorage.getItem('perf-react') === '1'
  } catch {
    // A page without storage (about:blank).
  }
  if (reactAsked) {
    interface Fiber {
      tag: number
      flags: number
      child: Fiber | null
      sibling: Fiber | null
      alternate: Fiber | null
    }
    // Function, class, forwardRef, memo and simple memo components.
    const COMPONENT_TAGS = new Set([0, 1, 11, 14, 15])
    const PERFORMED_WORK = 1
    const countRendered = (next: Fiber, previous: Fiber | null): number => {
      let rendered =
        COMPONENT_TAGS.has(next.tag) &&
        (previous === null || (next.flags & PERFORMED_WORK) === PERFORMED_WORK)
          ? 1
          : 0
      // A subtree React did not visit keeps the very same children: nothing in it rendered.
      if (previous !== null && next.child === previous.child) return rendered
      for (let child = next.child; child !== null; child = child.sibling) {
        rendered += countRendered(child, child.alternate)
      }
      return rendered
    }
    ;(
      window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown }
    ).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      renderers: new Map(),
      inject: () => 1,
      onScheduleFiberRoot: () => undefined,
      onCommitFiberUnmount: () => undefined,
      onPostCommitFiberRoot: () => undefined,
      onCommitFiberRoot: (_id: number, root: { current: Fiber }) => {
        const current = root.current
        perf.commits.push({
          at: performance.now(),
          rendered: countRendered(current, current.alternate),
        })
      },
      checkDCE: () => undefined,
    }
  }
}

export async function installProbes(page: Page, options: ProbeOptions = {}): Promise<void> {
  await page.addInitScript(probe, options)
}

export async function perfState(page: Page): Promise<PerfState> {
  return page.evaluate(() => (window as unknown as { __perf: PerfState }).__perf)
}

/** Clears what the probes collected so far (not the marks of the page load). */
export async function resetProbes(page: Page): Promise<void> {
  await page.evaluate(() => {
    const perf = (window as unknown as { __perf: PerfState }).__perf
    perf.calls = []
    perf.longtasks = []
    perf.gaps = []
    perf.events = []
    perf.keys = []
    perf.keydowns = []
    perf.commits = []
  })
}

export async function waitForIndexReady(page: Page, timeout = 300_000): Promise<number> {
  const handle = await page.waitForFunction(
    () => (window as unknown as { __perf?: PerfState }).__perf?.marks['indexReady'],
    undefined,
    { timeout, polling: 50 },
  )
  return Number(await handle.jsonValue())
}

export async function waitForFirstScreen(page: Page, timeout = 60_000): Promise<number> {
  const handle = await page.waitForFunction(
    () => (window as unknown as { __perf?: PerfState }).__perf?.marks['firstScreen'],
    undefined,
    { timeout, polling: 50 },
  )
  return Number(await handle.jsonValue())
}

/** The id of the vault the app opened (its .studydom/vault.json). */
export async function vaultId(page: Page): Promise<string> {
  return page.evaluate(async (folder) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
    const id = (await (await (await root.getFileHandle('current')).getFile()).text()).trim()
    const vault = await (await root.getDirectoryHandle('vaults')).getDirectoryHandle(id)
    const meta = await (await vault.getDirectoryHandle('.studydom')).getFileHandle('vault.json')
    return (JSON.parse(await (await meta.getFile()).text()) as { vaultId: string }).vaultId
  }, STORAGE_FOLDER)
}

/** Writes many files into the open vault behind the app's back, eight at a time. */
export async function writeFiles(page: Page, files: Files): Promise<void> {
  const entries = Object.entries(files)
  for (let start = 0; start < entries.length; start += 400) {
    await page.evaluate(
      async ([folder, batch]) => {
        const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)
        const id = (await (await (await root.getFileHandle('current')).getFile()).text()).trim()
        const vault = await (await root.getDirectoryHandle('vaults')).getDirectoryHandle(id)
        const dirs = new Map<string, Promise<FileSystemDirectoryHandle>>()
        const dirOf = (path: string): Promise<FileSystemDirectoryHandle> => {
          if (path === '') return Promise.resolve(vault)
          let found = dirs.get(path)
          if (found === undefined) {
            const at = path.lastIndexOf('/')
            const parent = at === -1 ? '' : path.slice(0, at)
            const name = path.slice(at + 1)
            found = dirOf(parent).then((dir) => dir.getDirectoryHandle(name, { create: true }))
            dirs.set(path, found)
          }
          return found
        }
        let next = 0
        await Promise.all(
          Array.from({ length: 8 }, async () => {
            for (let entry = batch[next++]; entry !== undefined; entry = batch[next++]) {
              const [path, text] = entry
              const at = path.lastIndexOf('/')
              const dir = await dirOf(at === -1 ? '' : path.slice(0, at))
              const handle = await dir.getFileHandle(path.slice(at + 1), { create: true })
              const writable = await handle.createWritable()
              await writable.write(text)
              await writable.close()
            }
          }),
        )
      },
      [STORAGE_FOLDER, entries.slice(start, start + 400)] as const,
    )
  }
}

/** Drops the index cache, from a page outside the app (the app keeps the database open). */
export async function dropIndexCache(app: AppFixture): Promise<void> {
  await app.page.goto(`${app.server.origin}${blankPath}`)
  await app.page.evaluate(async (database) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(database)
      request.onsuccess = () => {
        resolve()
      }
      request.onerror = () => {
        reject(new Error('could not drop the index cache'))
      }
      request.onblocked = () => {
        // Another page of the origin still has it open; it goes once that page is gone.
      }
    })
  }, INDEX_DATABASE)
}

/** How many notes the saved index cache holds for `id` (0 when there is none yet). */
export async function cachedEntries(page: Page, id: string): Promise<number> {
  return page.evaluate(
    async ([database, key]) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(database)
        request.onsuccess = () => {
          resolve(request.result)
        }
        request.onerror = () => {
          reject(new Error('no cache'))
        }
      })
      try {
        if (!db.objectStoreNames.contains('indexes')) return 0
        const value = await new Promise<unknown>((resolve, reject) => {
          const request = db.transaction('indexes').objectStore('indexes').get(key)
          request.onsuccess = () => {
            resolve(request.result)
          }
          request.onerror = () => {
            reject(new Error('read failed'))
          }
        })
        const entries = (value as { entries?: Record<string, unknown> } | undefined)?.entries
        return entries === undefined ? 0 : Object.keys(entries).length
      } finally {
        db.close()
      }
    },
    [INDEX_DATABASE, id] as const,
  )
}

// ---- numbers -----------------------------------------------------------------------------------

export interface Summary {
  median: number
  sd: number
  min: number
  max: number
  n: number
}

export function summarize(values: readonly number[]): Summary {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b)
  const n = sorted.length
  if (n === 0) return { median: Number.NaN, sd: Number.NaN, min: Number.NaN, max: Number.NaN, n }
  const middle = Math.floor(n / 2)
  const median =
    n % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
  const mean = sorted.reduce((sum, value) => sum + value, 0) / n
  const sd = n < 2 ? 0 : Math.sqrt(sorted.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1))
  const round = (value: number) => Math.round(value * 10) / 10
  return {
    median: round(median),
    sd: round(sd),
    min: round(sorted[0] ?? 0),
    max: round(sorted[n - 1] ?? 0),
    n,
  }
}

export function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return (
    Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0) * 10) / 10
  )
}

/** Merges `data` into test-results/perf/<file>.json under `key`. */
export function record(file: string, key: string, data: unknown): void {
  mkdirSync(RESULTS_DIR, { recursive: true })
  const path = join(RESULTS_DIR, `${file}.json`)
  let current: Record<string, unknown> = {}
  try {
    current = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  } catch {
    // First result of this file.
  }
  current[key] = data
  writeFileSync(path, `${JSON.stringify(current, null, 2)}\n`)
}

/** The repetitions of each measurement (PERF_RUNS overrides; default 5). */
export const RUNS = Number(process.env['PERF_RUNS'] ?? '5')
