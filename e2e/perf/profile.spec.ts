import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CDPSession } from '@playwright/test'
import { profile, summarizeProfile } from './cpu'
import { bigNote, shortNote, syntheticNotes, titlesOf } from './data'
import { expect, test } from './fixture'
import {
  RESULTS_DIR,
  dropIndexCache,
  installProbes,
  record,
  waitForIndexReady,
  writeFiles,
} from './probes'
import { createVault, greeting, noteHash, noteShown, timeTo } from './steps'

// Where the time goes, for the slowest measurements of npm run perf: CPU profiles of a build
// without minification (function names kept), main thread and index worker.
// `npm run perf:profile` (builds node_modules/.cache/perf-dist-nomin, then runs this file).

const NOMIN = fileURLToPath(new URL('../../node_modules/.cache/perf-dist-nomin', import.meta.url))

test.skip(({ browserName }) => browserName !== 'chromium', 'DevTools protocol: Chromium only')

const A = { path: 'notes/Longa A.md', title: 'Longa A', marker: 'A' }
const SHORT = { path: 'notes/Curta.md', title: 'Curta', marker: 'C' }

interface Profile {
  nodes: { id: number; callFrame: never; children?: number[] }[]
  samples: number[]
  timeDeltas: number[]
  startTime: number
  endTime: number
}

/** Profiles the index worker from its first line: attached paused, profiler on, then resumed. */
async function workerProfiler(cdp: CDPSession) {
  const sessions: string[] = []
  const pending = new Map<number, (value: unknown) => void>()
  let next = 1
  const send = (sessionId: string, method: string, params: object = {}) =>
    new Promise<unknown>((resolve) => {
      const id = next++
      pending.set(id, resolve)
      void cdp.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method, params }),
      })
    })
  cdp.on('Target.receivedMessageFromTarget', (event) => {
    const message = JSON.parse(event.message) as { id?: number; result?: unknown }
    if (message.id !== undefined) pending.get(message.id)?.(message.result)
  })
  cdp.on('Target.attachedToTarget', (event) => {
    void (async () => {
      if (event.targetInfo.type === 'worker' && event.targetInfo.url.includes('index.worker')) {
        sessions.push(event.sessionId)
        await send(event.sessionId, 'Profiler.enable')
        await send(event.sessionId, 'Profiler.setSamplingInterval', { interval: 200 })
        await send(event.sessionId, 'Profiler.start')
      }
      await send(event.sessionId, 'Runtime.runIfWaitingForDebugger')
    })()
  })
  await cdp.send('Target.setAutoAttach', {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: false,
  })
  return {
    stop: async (): Promise<Profile | null> => {
      const sessionId = sessions[sessions.length - 1]
      if (sessionId === undefined) return null
      const result = (await send(sessionId, 'Profiler.stop')) as { profile: Profile }
      return result.profile
    },
  }
}

test('OPFS listing of 2,000 notes: one getFile at a time against many', async ({ app }) => {
  const { page } = app
  await createVault(app)
  await writeFiles(page, syntheticNotes(2000))
  const runs: { sequentialMs: number; parallelMs: number; files: number }[] = []
  for (let run = 0; run < 5; run++) {
    runs.push(
      await page.evaluate(async () => {
        const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('study-dom')
        const id = (await (await (await root.getFileHandle('current')).getFile()).text()).trim()
        const vault = await (await root.getDirectoryHandle('vaults')).getDirectoryHandle(id)
        type Dir = FileSystemDirectoryHandle & {
          entries(): AsyncIterable<[string, FileSystemHandle]>
        }
        // As the adapter lists: a stat (getFile) per file, one after the other.
        let files = 0
        let started = performance.now()
        const sequential = async (dir: Dir): Promise<void> => {
          for await (const [, child] of dir.entries()) {
            if (child.kind === 'directory') await sequential(child)
            else {
              await child.getFile()
              files++
            }
          }
        }
        await sequential(vault)
        const sequentialMs = performance.now() - started
        // The same listing, the stats asked for all at once.
        started = performance.now()
        const handles: FileSystemFileHandle[] = []
        const walk = async (dir: Dir): Promise<void> => {
          const dirs: Dir[] = []
          for await (const [, child] of dir.entries()) {
            if (child.kind === 'directory') dirs.push(child)
            else handles.push(child)
          }
          await Promise.all(dirs.map(walk))
        }
        await walk(vault)
        await Promise.all(handles.map((handle) => handle.getFile()))
        const parallelMs = performance.now() - started
        return { sequentialMs: Math.round(sequentialMs), parallelMs: Math.round(parallelMs), files }
      }),
    )
  }
  record('profiles-chromium', 'opfs-listing', runs)
  console.log(JSON.stringify(runs))
})

test('profiles: big note, cold opening of 2,000 notes', async ({ app }) => {
  expect(existsSync(NOMIN), 'build without minification first (npm run perf:profile)').toBe(true)
  const { page, context, server } = app
  server.serve(NOMIN)
  await installProbes(page)
  await createVault(app)
  const notes = syntheticNotes(2000)
  await writeFiles(page, {
    ...notes,
    [A.path]: bigNote(50_000, A.marker, 11, titlesOf(notes)),
    [SHORT.path]: shortNote(SHORT.marker),
  })
  await page.goto(server.url)
  await waitForIndexReady(page)
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  await page.waitForTimeout(3000)
  const cdp = await context.newCDPSession(page)
  const results: Record<string, unknown> = {}

  results['open-big-note'] = await profile(cdp, 'open-big-note', async () => {
    await timeTo(page, noteHash(A.path), noteShown(A.title, A.marker))
    await page.waitForTimeout(1500)
  })
  const paragraph = page.locator(`[aria-label="Texto da nota ${A.title}"] > p`).nth(380)
  await paragraph.scrollIntoViewIfNeeded()
  await paragraph.click()
  results['type-big-note'] = await profile(cdp, 'type-big-note', async () => {
    await page.keyboard.type('digitando no meio da nota', { delay: 80 })
    await page.waitForTimeout(5000)
  })
  results['switch-big-to-short'] = await profile(cdp, 'switch-big-to-short', async () => {
    await timeTo(page, noteHash(SHORT.path), noteShown(SHORT.title, SHORT.marker))
    await page.waitForTimeout(1000)
  })

  // Cold opening: the page and the index worker, from the navigation to Início settled.
  await dropIndexCache(app)
  const worker = await workerProfiler(cdp)
  results['cold-open-2000-page'] = await profile(cdp, 'cold-open-2000-page', async () => {
    await page.goto(server.url)
    await waitForIndexReady(page)
    await expect(page.locator('main')).not.toContainText('Lendo ', { timeout: 60_000 })
  })
  const workerProfile = await worker.stop()
  if (workerProfile !== null) {
    writeFileSync(
      join(RESULTS_DIR, 'cold-open-2000-worker.cpuprofile'),
      JSON.stringify(workerProfile),
    )
    results['cold-open-2000-worker'] = summarizeProfile(workerProfile)
  }
  // Warm opening: the cache of that cold opening is saved; the same, from the cache.
  await page.waitForTimeout(5000)
  results['warm-open-2000-page'] = await profile(cdp, 'warm-open-2000-page', async () => {
    await page.goto(server.url)
    await waitForIndexReady(page)
    await expect(page.locator('main')).not.toContainText('Lendo ', { timeout: 60_000 })
  })
  const warmWorker = await worker.stop()
  if (warmWorker !== null) {
    writeFileSync(join(RESULTS_DIR, 'warm-open-2000-worker.cpuprofile'), JSON.stringify(warmWorker))
    results['warm-open-2000-worker'] = summarizeProfile(warmWorker)
  }
  record('profiles-chromium', 'summaries', results)
  console.log(JSON.stringify(results, null, 1))
})
