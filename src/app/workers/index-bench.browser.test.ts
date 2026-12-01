import { ulid } from 'ulid'
import { afterAll, describe, expect, it } from 'vitest'
import { commands, server } from 'vitest/browser'
import { createIndexCacheName, createIndexedDbIndexCache } from '@/platform/opfs/index-cache'
import { createOpfsPlatform } from '@/platform/opfs/opfs'
import { createVault, matchTitles, type VaultIndexHandle } from '@/vault'
import { syntheticVault } from '@/vault/testing/synthetic-vault'
import { createIndexClient } from './index-client'

// Measurements, not checks: `VITE_INDEX_BENCH=1 npx vitest run --project browser
// --browser.name=<engine> src/app/workers/index-bench.browser.test.ts`; results are written to
// .vitest/index-bench-<engine>.json.

const NOTES = 2000
const QUERIES = ['grafos', 'revisao', 'arv', 'complexidade tempo', 'dijkstra', 'heap pop', 'x']
const namespace = `bench-${ulid()}`

afterAll(async () => {
  const opfs = await navigator.storage.getDirectory()
  await opfs.removeEntry(namespace, { recursive: true }).catch(() => undefined)
  indexedDB.deleteDatabase(`${namespace}-local`)
  indexedDB.deleteDatabase(createIndexCacheName(namespace))
})

const round = (value: number) => Math.round(value * 10) / 10

async function timeUntilReady(index: VaultIndexHandle, started: number) {
  let treeMs = 0
  const tree = index.tree().then(() => {
    treeMs = performance.now() - started
  })
  await new Promise<void>((resolve, reject) => {
    const stop = index.subscribe((event) => {
      if (event.status.phase === 'ready') {
        stop()
        resolve()
      } else if (event.status.phase === 'error') {
        reject(new Error(event.status.error))
      }
    })
  })
  const readyMs = performance.now() - started
  await tree
  return { treeMs: round(treeMs), readyMs: round(readyMs) }
}

async function usage(): Promise<number> {
  return (await navigator.storage.estimate()).usage ?? 0
}

describe.runIf(import.meta.env['VITE_INDEX_BENCH'] === '1')(
  'index benchmark (worker over OPFS)',
  () => {
    it(`indexes a synthetic vault of ${String(NOTES)} notes`, { timeout: 900_000 }, async () => {
      const vault = syntheticVault(NOTES)
      const platform = createOpfsPlatform({ namespace })
      const fs = await platform.restoreVault()
      if (fs === null) throw new Error('no vault')
      const { info } = await createVault(fs)
      const files = Object.entries(vault.files)

      let started = performance.now()
      let next = 0
      await Promise.all(
        Array.from({ length: 8 }, async () => {
          for (let entry = files[next++]; entry !== undefined; entry = files[next++]) {
            await fs.write(entry[0], entry[1])
          }
        }),
      )
      const setupMs = performance.now() - started
      started = performance.now()
      const listed = await fs.list('', { recursive: true })
      const listMs = performance.now() - started
      const usageBefore = await usage()

      started = performance.now()
      const cold = createIndexClient({ vaultId: info.vaultId, namespace })
      const coldTimes = await timeUntilReady(cold, started)

      const searchTimes: number[] = []
      for (let pass = 0; pass < 5; pass++) {
        for (const query of QUERIES) {
          const at = performance.now()
          await cold.search(query)
          searchTimes.push(performance.now() - at)
        }
      }
      searchTimes.sort((a, b) => a - b)
      started = performance.now()
      const notes = await cold.notes()
      const notesMs = performance.now() - started
      started = performance.now()
      for (const prefix of ['g', 'gr', 'gra', 'graf', 'grafo', 'grafos 1'])
        matchTitles(prefix, notes)
      const titleMs = (performance.now() - started) / 6
      started = performance.now()
      await cold.backlinks(notes[0]?.path ?? '')
      const backlinksMs = performance.now() - started

      const target = files[0]?.[0] ?? ''
      started = performance.now()
      const updated = new Promise<void>((resolve) => {
        const stop = cold.subscribe((event) => {
          if (event.changed.includes(target)) {
            stop()
            resolve()
          }
        })
      })
      await fs.write(target, 'Texto novo [[Grafos 2]].')
      await updated
      const updateMs = performance.now() - started

      const cache = createIndexedDbIndexCache(createIndexCacheName(namespace))
      // The cache is saved a few seconds after the last change.
      await expect
        .poll(async () => (await cache.load(info.vaultId))?.entries[target], { timeout: 30_000 })
        .toMatchObject({ text: 'Texto novo Grafos 2.' })
      const stored = await cache.load(info.vaultId)
      const cacheJsonMb = JSON.stringify(stored).length / 1024 / 1024
      const usageAfter = await usage()
      cold.dispose()

      started = performance.now()
      const warm = createIndexClient({ vaultId: info.vaultId, namespace })
      const warmTimes = await timeUntilReady(warm, started)
      started = performance.now()
      await warm.search('grafos')
      const warmFirstSearchMs = performance.now() - started
      warm.dispose()

      const result = {
        browser: server.browser,
        userAgent: navigator.userAgent,
        notes: NOTES,
        vaultMb: round(vault.bytes / 1024 / 1024),
        entries: listed.length,
        setupWriteAllMs: round(setupMs),
        listRecursiveOnPageMs: round(listMs),
        coldTreeMs: coldTimes.treeMs,
        coldReadyMs: coldTimes.readyMs,
        warmTreeMs: warmTimes.treeMs,
        warmReadyMs: warmTimes.readyMs,
        warmFirstSearchMs: round(warmFirstSearchMs),
        searchMedianMs: round(searchTimes[Math.floor(searchTimes.length / 2)] ?? 0),
        searchP95Ms: round(searchTimes[Math.floor(searchTimes.length * 0.95)] ?? 0),
        notesCallMs: round(notesMs),
        backlinksCallMs: round(backlinksMs),
        matchTitlesPerKeystrokeMs: round(titleMs),
        oneNoteUpdateMs: round(updateMs),
        cacheJsonMb: round(cacheJsonMb),
        storageGrowthWithCacheMb: round((usageAfter - usageBefore) / 1024 / 1024),
      }
      console.log('INDEX BENCH', JSON.stringify(result, null, 2))
      await commands.writeFile(
        `.vitest/index-bench-${server.browser}.json`,
        JSON.stringify(result, null, 2),
      )
    })
  },
)
