import { ulid } from 'ulid'
import { afterEach, describe, expect, it } from 'vitest'
import { commands, server } from 'vitest/browser'
import type { VaultPath } from '@/platform/types'
import { createOpfsPlatform } from './opfs'

// The vault index runs in a dedicated worker with its own OPFS adapter. This checks, per engine,
// that everything the adapter relies on works there: file handles, Web Locks, BroadcastChannel
// between the page and the worker in both directions, and IndexedDB shared with the page.

const namespaces: string[] = []

afterEach(async () => {
  const opfs = await navigator.storage.getDirectory()
  for (const namespace of namespaces.splice(0)) {
    await opfs.removeEntry(namespace, { recursive: true }).catch(() => undefined)
    indexedDB.deleteDatabase(`${namespace}-local`)
  }
})

function next(worker: Worker, kind: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { kind: string } & Record<string, unknown>
      if (data.kind !== kind) return
      worker.removeEventListener('message', onMessage)
      resolve(data)
    }
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', (event) => {
      reject(new Error(`worker error: ${event.message}`))
    })
  })
}

describe('OPFS adapter in a dedicated worker', { timeout: 30_000 }, () => {
  it('reads, writes, lists, locks, watches across contexts and shares IndexedDB', async () => {
    const namespace = `test-${ulid()}`
    namespaces.push(namespace)
    const platform = createOpfsPlatform({ namespace })
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('no vault')
    await fs.write('main/antes.md', 'da página')
    const seenByPage: VaultPath[][] = []
    fs.watch((paths) => seenByPage.push(paths))

    const worker = new Worker(new URL('../testing/opfs-worker-probe.ts', import.meta.url), {
      type: 'module',
    })
    try {
      const done = next(worker, 'done')
      worker.postMessage({ kind: 'run', namespace })
      const { results } = (await done) as { results: Record<string, unknown> }
      await commands.writeFile(
        `.vitest/opfs-worker-${server.browser}.json`,
        JSON.stringify(results, null, 2),
      )

      expect(results).toMatchObject({
        hasStorage: true,
        hasLocks: true,
        hasBroadcastChannel: true,
        hasIndexedDb: true,
        readMainWrite: { ok: true, value: 'da página' },
        write: { ok: true },
        rename: { ok: true },
        list: { ok: true, value: ['main', 'main/antes.md', 'worker', 'worker/b.md'] },
        remove: { ok: true },
        localStore: { ok: true, value: { from: 'worker' } },
      })
      // Worker -> page.
      await expect
        .poll(() => seenByPage)
        .toEqual([['worker/a.md'], ['worker/a.md', 'worker/b.md'], ['worker/b.md']])
      // Page -> worker.
      await fs.write('main/depois.md', 'outra da página')
      await expect
        .poll(async () => {
          const seen = next(worker, 'seen')
          worker.postMessage({ kind: 'seen' })
          return ((await seen) as { seen: VaultPath[][] }).seen
        })
        .toContainEqual(['main/depois.md'])
      // The worker's IndexedDB is the page's.
      expect(await platform.local.get('probe')).toEqual({ from: 'worker' })
    } finally {
      worker.terminate()
    }
  })
})
