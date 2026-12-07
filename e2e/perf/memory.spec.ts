import type { CDPSession, Page } from '@playwright/test'
import { expect, test } from './fixture'
import { syntheticNotes } from './data'
import { RUNS, installProbes, record, summarize, waitForIndexReady, writeFiles } from './probes'
import { createVault, greeting, noteHash, timeTo } from './steps'

// Memory (Chromium, through the DevTools protocol), with a vault of 2,000 notes: after opening it,
// after opening 30 notes one after another, and after going back to Início; the same cycle again
// RUNS times, to see whether what the notes take is given back. Every reading follows a full
// garbage collection. The index worker's heap is read through its own DevTools session.

test.skip(({ browserName }) => browserName !== 'chromium', 'DevTools protocol: Chromium only')

interface Reading {
  pageHeapMb: number
  workerHeapMb: number
  domNodes: number
  listeners: number
  tabs: number
  treeRows: number
}

const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10

/** A session on the index worker, through the page's session (Target.sendMessageToTarget). */
async function workerSession(cdp: CDPSession) {
  const attached = new Map<string, string>()
  const pending = new Map<number, (value: unknown) => void>()
  let next = 1
  cdp.on('Target.attachedToTarget', (event) => {
    if (event.targetInfo.type === 'worker') attached.set(event.sessionId, event.targetInfo.url)
  })
  cdp.on('Target.receivedMessageFromTarget', (event) => {
    const message = JSON.parse(event.message) as { id?: number; result?: unknown }
    if (message.id !== undefined) pending.get(message.id)?.(message.result)
  })
  await cdp.send('Target.setAutoAttach', {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: false,
  })
  await expect
    .poll(() => [...attached.values()].some((url) => url.includes('index.worker')))
    .toBe(true)
  const sessionId = [...attached].find(([, url]) => url.includes('index.worker'))?.[0] ?? ''
  const send = (method: string) =>
    new Promise<unknown>((resolve) => {
      const id = next++
      pending.set(id, resolve)
      void cdp.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method }),
      })
    })
  return {
    heap: async () => {
      await send('HeapProfiler.collectGarbage')
      const usage = (await send('Runtime.getHeapUsage')) as { usedSize: number }
      return usage.usedSize
    },
  }
}

test('memory with 2,000 notes', async ({ app, browserName }) => {
  const { page } = app
  await installProbes(page)
  await createVault(app)
  const notes = syntheticNotes(2000)
  await writeFiles(page, notes)
  await page.goto(app.server.url)
  await waitForIndexReady(page)
  await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
  await page.waitForTimeout(3000)

  const cdp = await app.context.newCDPSession(page)
  await cdp.send('Performance.enable')
  const worker = await workerSession(cdp).catch(() => null)
  const read = async (target: Page): Promise<Reading> => {
    await cdp.send('HeapProfiler.collectGarbage')
    await cdp.send('HeapProfiler.collectGarbage')
    const usage = await cdp.send('Runtime.getHeapUsage')
    const { metrics } = await cdp.send('Performance.getMetrics')
    const metric = (name: string) => metrics.find((item) => item.name === name)?.value ?? 0
    return {
      pageHeapMb: mb(usage.usedSize),
      workerHeapMb: worker === null ? Number.NaN : mb(await worker.heap()),
      domNodes: await target.evaluate(() => document.getElementsByTagName('*').length),
      listeners: metric('JSEventListeners'),
      tabs: await target.locator('[role="tab"]').count(),
      treeRows: await target.locator('[role="treeitem"]').count(),
    }
  }

  // 30 notes of all sizes, the same ones every cycle.
  const paths = Object.keys(notes)
    .sort()
    .filter((_, index) => index % 67 === 0)
    .slice(0, 30)
  const goHome = async () => {
    await page.evaluate(() => {
      location.hash = '#/'
    })
    await expect(page.getByRole('heading', { level: 1, name: greeting })).toBeVisible()
    await page.waitForTimeout(2000)
  }

  const readings: { step: string; reading: Reading }[] = []
  readings.push({ step: 'vault open (Início)', reading: await read(page) })
  const openTimes: number[] = []
  for (let cycle = 0; cycle < RUNS; cycle++) {
    for (const path of paths) {
      const title = (path.split('/').pop() ?? '').replace(/\.md$/u, '')
      openTimes.push(
        await timeTo(
          page,
          noteHash(path),
          `document.querySelector('[aria-label="Texto da nota ${title}"]') !== null`,
        ),
      )
      await page.waitForTimeout(300)
    }
    readings.push({
      step: `cycle ${String(cycle + 1)}: 30 notes opened`,
      reading: await read(page),
    })
    await goHome()
    readings.push({ step: `cycle ${String(cycle + 1)}: back on Início`, reading: await read(page) })
  }
  const result = {
    notes: paths.length,
    readings,
    openNote: summarize(openTimes),
    homeHeapMb: summarize(
      readings
        .filter((item) => item.step.endsWith('Início'))
        .map((item) => item.reading.pageHeapMb),
    ),
  }
  record(`memory-${browserName}`, '2000', result)
  console.log(JSON.stringify(result, null, 1))
})
