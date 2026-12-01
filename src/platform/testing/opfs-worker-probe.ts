// Test-only dedicated worker: runs the OPFS adapter inside a worker, as the vault index does, and
// reports what worked. Driven by opfs-worker.browser.test.ts.
import { createOpfsPlatform } from '@/platform/opfs/opfs'
import type { VaultPath } from '@/platform/types'

interface Scope {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

const scope = globalThis as unknown as Scope
const seen: VaultPath[][] = []

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error)
}

async function step<T>(name: string, results: Record<string, unknown>, run: () => Promise<T>) {
  try {
    results[name] = { ok: true, value: await run() }
  } catch (error) {
    results[name] = { ok: false, error: describe(error) }
  }
}

scope.addEventListener('message', (event) => {
  const message = event.data as { kind: 'run'; namespace: string } | { kind: 'seen' }
  if (message.kind === 'seen') {
    scope.postMessage({ kind: 'seen', seen })
    return
  }
  void (async () => {
    const results: Record<string, unknown> = {
      hasStorage: typeof navigator.storage.getDirectory === 'function',
      hasLocks: 'locks' in navigator,
      hasBroadcastChannel: typeof BroadcastChannel === 'function',
      hasIndexedDb: typeof indexedDB === 'object',
    }
    const platform = createOpfsPlatform({ namespace: message.namespace })
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('no vault')
    fs.watch((paths) => seen.push(paths))
    await step('readMainWrite', results, async () => (await fs.readText('main/antes.md')).text)
    await step('write', results, async () => (await fs.write('worker/a.md', 'do worker')).size)
    await step('rename', results, () => fs.rename('worker/a.md', 'worker/b.md'))
    await step('list', results, async () =>
      (await fs.list('', { recursive: true })).map((entry) => entry.path),
    )
    await step('remove', results, () => fs.remove('worker/b.md'))
    await step('localStore', results, async () => {
      await platform.local.set('probe', { from: 'worker' })
      return platform.local.get('probe')
    })
    await step('estimate', results, () => platform.storage.estimate())
    scope.postMessage({ kind: 'done', results })
  })()
})
