import type { Page, Response } from '@playwright/test'
import type { AppFixture } from '../app/fixtures'
import { expect, test } from './fixture'
import { blankPath } from '../app/static-server'
import { bytes, syntheticNotes, type Files } from './data'
import {
  RUNS,
  cachedEntries,
  dropIndexCache,
  installProbes,
  perfState,
  record,
  summarize,
  vaultId,
  waitForIndexReady,
  writeFiles,
  type PerfState,
} from './probes'

// Opening the app, from the build served as on GitHub Pages:
// - first visit: an origin that never saw the app (no service worker, nothing stored);
// - with an empty vault, 300 notes and 2,000 notes, cold (the index cache dropped, so every note
//   is read again) and warm (the cache of the last opening).
// Times are from the start of the navigation (performance.now() of the new page).

const greeting = /^Bo(m dia|a tarde|a noite)\./

async function createVault(app: AppFixture): Promise<void> {
  await app.open()
  await app.page.getByRole('button', { name: 'Começar' }).click()
  await expect(app.page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
}

/** The first frame where Início no longer shows "Lendo …" placeholders. */
async function homeSettled(page: Page): Promise<number> {
  const handle = await page.waitForFunction(
    () =>
      new Promise<number>((resolve) => {
        const tick = () => {
          const main = document.querySelector('main')
          const text = main?.textContent ?? ''
          if (main !== null && text !== '' && !text.includes('Lendo ')) {
            resolve(performance.now())
            return
          }
          requestAnimationFrame(tick)
        }
        tick()
      }),
    undefined,
    { timeout: 300_000 },
  )
  return await handle.jsonValue()
}

interface Load {
  fcp: number
  firstScreen: number
  tree: number
  /** The first file tree row in the DOM. */
  treeRows: number
  indexReady: number
  homeSettled: number
  /** Main-thread tasks over 50 ms until the index was ready (chromium only). */
  longTaskMs: number
  longTaskMax: number
  /** Index status events the page received (each one can re-render the screens listening). */
  indexEvents: number
  /** Main-thread time deserializing the index worker's messages until Início settled. */
  decodeMs: number
}

/** The last load's index events and calls, rounded, as evidence of where the time goes. */
let lastTimeline: unknown = null

async function measureLoad(app: AppFixture): Promise<Load> {
  const { page } = app
  await page.goto(app.server.url)
  const indexReady = await waitForIndexReady(page)
  const settled = await homeSettled(page)
  // The sidebar's rows can come after Início settles; NaN if they never do.
  await page
    .waitForFunction(
      () => (window as unknown as { __perf?: PerfState }).__perf?.marks['treeRows'],
      undefined,
      { timeout: 30_000, polling: 50 },
    )
    .catch(() => undefined)
  const state: PerfState = await perfState(page)
  const r = (value: number) => Math.round(value)
  lastTimeline = {
    marks: Object.fromEntries(Object.entries(state.marks).map(([key, value]) => [key, r(value)])),
    events: state.index.map((event) => [r(event.at), event.phase, event.indexed, event.total]),
    calls: state.calls.map((call) => [call.method, r(call.at), r(call.ms), r(call.decodeMs)]),
  }
  const until = Math.max(indexReady, settled)
  const tasks = state.longtasks.filter((task) => task.at <= until)
  return {
    fcp: state.marks['first-contentful-paint'] ?? Number.NaN,
    firstScreen: state.marks['firstScreen'] ?? Number.NaN,
    tree: state.marks['treeReady'] ?? Number.NaN,
    treeRows: state.marks['treeRows'] ?? Number.NaN,
    indexReady,
    homeSettled: settled,
    longTaskMs: tasks.reduce((sum, task) => sum + task.ms, 0),
    longTaskMax: tasks.reduce((max, task) => Math.max(max, task.ms), 0),
    indexEvents: state.index.length,
    decodeMs: Math.round(state.decodeMs),
  }
}

function summarizeLoads(loads: Load[]) {
  const keys = Object.keys(loads[0] ?? {}) as (keyof Load)[]
  return Object.fromEntries(keys.map((key) => [key, summarize(loads.map((load) => load[key]))]))
}

async function measureVault(app: AppFixture, name: string, files: Files, browser: string) {
  const { page } = app
  await installProbes(page)
  await createVault(app)
  const id = await vaultId(page)
  await writeFiles(page, files)
  const notes = Object.keys(files).filter((path) => path.endsWith('.md')).length

  // Warm-up: the service worker takes over, the index reads the vault and saves its cache.
  await page.goto(app.server.url)
  await waitForIndexReady(page)
  await expect
    .poll(() => cachedEntries(page, id), { timeout: 120_000 })
    .toBeGreaterThanOrEqual(notes)
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)

  const cold: Load[] = []
  let coldTimeline: unknown = null
  for (let run = 0; run < RUNS; run++) {
    await dropIndexCache(app)
    cold.push(await measureLoad(app))
    coldTimeline = lastTimeline
    // The next cold run must not find this run's cache being written: wait for it, then drop it.
    await expect
      .poll(() => cachedEntries(page, id), { timeout: 120_000 })
      .toBeGreaterThanOrEqual(notes)
  }
  const warm: Load[] = []
  for (let run = 0; run < RUNS; run++) {
    await page.goto(`${app.server.origin}${blankPath}`)
    warm.push(await measureLoad(app))
  }
  const result = {
    notes,
    files: Object.keys(files).length,
    vaultMb: Math.round((bytes(files) / 1024 / 1024) * 100) / 100,
    cold: summarizeLoads(cold),
    warm: summarizeLoads(warm),
    raw: { cold, warm },
    timeline: { cold: coldTimeline, warm: lastTimeline },
  }
  record(`opening-${browser}`, name, result)
  console.log(name, JSON.stringify({ cold: result.cold, warm: result.warm }))
}

test.describe('opening', () => {
  test('first visit: nothing stored, no service worker @firefox', async ({ app, browserName }) => {
    const { page, context } = app
    await installProbes(page)
    const runs: Record<string, number>[] = []
    const downloads: { url: string; bytes: number; worker: boolean; at: number }[][] = []
    for (let run = 0; run < RUNS; run++) {
      // Forget everything the last run left: service worker, its caches, the vault.
      await page.goto(`${app.server.origin}${blankPath}`)
      await page.evaluate(async () => {
        for (const registration of await navigator.serviceWorker.getRegistrations()) {
          await registration.unregister()
        }
        for (const key of await caches.keys()) await caches.delete(key)
        try {
          await (
            await navigator.storage.getDirectory()
          ).removeEntry('study-dom', {
            recursive: true,
          })
        } catch {
          // Nothing stored yet.
        }
      })
      const seen: { url: string; bytes: number; worker: boolean; at: number }[] = []
      const started = Date.now()
      const onResponse = (response: Response) => {
        const length = Number(response.headers()['content-length'] ?? '0')
        seen.push({
          url: new URL(response.url()).pathname,
          bytes: length,
          worker: response.request().serviceWorker() !== null,
          at: Date.now() - started,
        })
      }
      context.on('response', onResponse)
      await page.goto(app.server.url)
      const start = page.getByRole('button', { name: 'Começar' })
      await start.waitFor()
      const state = await perfState(page)
      const clickAt = await page.evaluate(() => performance.now())
      await start.click()
      await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
      const homeAt = await page.evaluate(() => performance.now())
      await waitForIndexReady(page)
      // The service worker caches the shell in the background.
      await page.waitForTimeout(3000)
      context.off('response', onResponse)
      downloads.push(seen)
      runs.push({
        fcp: state.marks['first-contentful-paint'] ?? Number.NaN,
        firstScreen: state.marks['firstScreen'] ?? Number.NaN,
        createVaultToHome: homeAt - clickAt,
        pageBytes: seen.filter((item) => !item.worker).reduce((sum, item) => sum + item.bytes, 0),
        pageRequests: seen.filter((item) => !item.worker).length,
        workerBytes: seen.filter((item) => item.worker).reduce((sum, item) => sum + item.bytes, 0),
        workerRequests: seen.filter((item) => item.worker).length,
      })
    }
    const keys = Object.keys(runs[0] ?? {})
    const summary = Object.fromEntries(
      keys.map((key) => [key, summarize(runs.map((run) => run[key] ?? Number.NaN))]),
    )
    record(`opening-${browserName}`, 'first-visit', {
      summary,
      runs,
      requests: (downloads[0] ?? []).filter((item) => !item.worker),
    })
    console.log('first visit', JSON.stringify(summary))
  })

  test('empty vault @firefox', async ({ app, browserName }) => {
    await measureVault(app, 'empty', {}, browserName)
  })

  test('300 notes @firefox', async ({ app, browserName }) => {
    await measureVault(app, '300', syntheticNotes(300), browserName)
  })

  test('2000 notes @firefox', async ({ app, browserName }) => {
    await measureVault(app, '2000', syntheticNotes(2000), browserName)
  })
})
