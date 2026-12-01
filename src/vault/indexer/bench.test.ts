import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { countReads } from '@/vault/testing/index-helpers'
import { syntheticVault } from '@/vault/testing/synthetic-vault'
import { createIndex, whenIdle } from './core'
import { createMemoryIndexCache } from './memory-cache'
import { matchTitles } from './titles'
import type { VaultIndexHandle } from './types'

// Measurements, not checks: run with `VITE_INDEX_BENCH=1 NODE_OPTIONS=--expose-gc npx vitest run
// --project unit --silent=false src/vault/indexer/bench.test.ts`.

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const QUERIES = ['grafos', 'revisao', 'arv', 'complexidade tempo', 'dijkstra', 'heap pop', 'x']

function untilReady(index: VaultIndexHandle): Promise<void> {
  return new Promise((resolve) => {
    const stop = index.subscribe((event) => {
      if (event.status.phase === 'ready') {
        stop()
        resolve()
      }
    })
  })
}

/** Heap in use after a full collection (needs NODE_OPTIONS=--expose-gc; otherwise approximate). */
function heapUsed(): number {
  const global = globalThis as {
    gc?: () => void
    process?: { memoryUsage(): { heapUsed: number } }
  }
  global.gc?.()
  return global.process?.memoryUsage().heapUsed ?? 0
}

const round = (value: number) => Math.round(value * 10) / 10

describe.runIf(import.meta.env['VITE_INDEX_BENCH'] === '1')('index benchmark (Node)', () => {
  it('indexes a synthetic vault of 2,000 notes', async () => {
    const vault = syntheticVault(2000)
    const fs = createMemoryVaultFS()
    for (const [path, text] of Object.entries(vault.files)) await fs.write(path, text)
    const cache = createMemoryIndexCache()

    const heapBefore = heapUsed()
    let started = performance.now()
    const cold = createIndex(fs, VAULT_ID, cache)
    await untilReady(cold)
    const coldMs = performance.now() - started
    await whenIdle(cold)
    const coldIdleMs = performance.now() - started
    const heapMb = (heapUsed() - heapBefore) / 1024 / 1024
    const gcAvailable = typeof (globalThis as { gc?: unknown }).gc === 'function'

    const searchTimes: number[] = []
    for (let round = 0; round < 5; round++) {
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
    for (const prefix of ['g', 'gr', 'gra', 'graf', 'grafo', 'grafos 1']) matchTitles(prefix, notes)
    const titleMs = (performance.now() - started) / 6

    started = performance.now()
    const changed = new Promise<void>((resolve) => {
      cold.subscribe((event) => {
        if (event.changed.includes(Object.keys(vault.files)[0] ?? '')) resolve()
      })
    })
    await fs.write(Object.keys(vault.files)[0] ?? '', 'Texto novo [[Grafos 2]].')
    await changed
    const updateMs = performance.now() - started
    await whenIdle(cold)
    cold.dispose()

    const counted = countReads(fs)
    started = performance.now()
    const warm = createIndex(counted.fs, VAULT_ID, cache)
    await untilReady(warm)
    const warmMs = performance.now() - started
    await whenIdle(warm)
    warm.dispose()

    const cacheBytes = JSON.stringify(cache.stored.get(VAULT_ID)).length
    const result = {
      notes: vault.notes,
      vaultMb: round(vault.bytes / 1024 / 1024),
      coldReadyMs: round(coldMs),
      coldWithCacheSaveMs: round(coldIdleMs),
      warmReadyMs: round(warmMs),
      warmReads: counted.reads.length,
      oneNoteUpdateMs: round(updateMs),
      searchMedianMs: round(searchTimes[Math.floor(searchTimes.length / 2)] ?? 0),
      searchP95Ms: round(searchTimes[Math.floor(searchTimes.length * 0.95)] ?? 0),
      notesCallMs: round(notesMs),
      matchTitlesPerKeystrokeMs: round(titleMs),
      cacheJsonMb: round(cacheBytes / 1024 / 1024),
      retainedHeapMb: round(heapMb),
      heapMeasuredAfterGc: gcAvailable,
    }
    console.log('INDEX BENCH (Node)', JSON.stringify(result, null, 2))
    expect(counted.reads).toEqual([])
  }, 120_000)
})
