import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { SessionProvider, createSession, useIndexData, type Session } from '@/session'
import {
  createIndex,
  createMemoryIndexCache,
  createVault,
  type VaultIndex,
  type VaultIndexHandle,
} from '@/vault'
import { useTreeData } from '@/features/notes/files/tree-data'
import { createIndexClient, type WorkerLike } from './index-client'
import { serveIndex } from './index-host'

// A cold open as the app does it: screens reading through useIndexData, the page's index client,
// the worker's host behind a MessageChannel and the real index, whose reads take a moment. What
// the worker computes is counted.

let root: Root | undefined
let session: Session | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  session?.dispose()
  session = undefined
  document.body.replaceChildren()
})

/** The host behind a MessageChannel, in this page. */
function channelWorker(open: () => Promise<VaultIndexHandle>): WorkerLike {
  const channel = new MessageChannel()
  const stop = serveIndex(channel.port2, open)
  channel.port1.start()
  channel.port2.start()
  return {
    postMessage: (message) => {
      channel.port1.postMessage(message)
    },
    terminate: () => {
      stop()
      channel.port1.close()
      channel.port2.close()
    },
    addEventListener: (type, listener) => {
      if (type === 'message') channel.port1.addEventListener('message', listener)
    },
  }
}

/** `inner`, counting what the worker is asked to compute. */
function counted(inner: VaultIndexHandle, calls: Record<string, number>): VaultIndexHandle {
  return new Proxy(inner, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target)
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => {
        const name = String(key)
        calls[name] = (calls[name] ?? 0) + 1
        return (value as (...args: unknown[]) => unknown).apply(target, args)
      }
    },
  })
}

/** A storage whose reads take a moment, so the scan lasts while the screens mount. */
function slowReads(fs: VaultFS, ms: number): VaultFS {
  const readText: VaultFS['readText'] = async (path) => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    return fs.readText(path)
  }
  return new Proxy(fs, {
    get(target, key) {
      if (key === 'readText') return readText
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? (value as () => unknown).bind(target) : value
    },
  })
}

const readList = (index: VaultIndex) => index.noteList()

function Listing({ id }: { id: string }) {
  const notes = useIndexData(readList)
  return <p data-testid={id}>{notes.status === 'ready' ? notes.value.length : notes.status}</p>
}

function Tree() {
  const tree = useTreeData()
  return <p data-testid="tree">{tree.kind === 'ready' ? tree.count : tree.kind}</p>
}

/**
 * Opens a vault of 40 notes with `views` on screen, waits until each shows `expected` (by test
 * id) and the index is ready, and gives what the worker computed.
 */
async function coldOpen(
  views: React.ReactNode,
  expected: Record<string, string>,
): Promise<Record<string, number>> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs)
  for (let at = 0; at < 40; at++) {
    await fs.write(
      `notes/Nota ${String(at).padStart(2, '0')}.md`,
      `# Nota ${String(at)}
`,
    )
  }
  const calls: Record<string, number> = {}
  const current = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) =>
      createIndexClient({
        vaultId: vault.info.vaultId,
        createWorker: () =>
          channelWorker(() => {
            const options = { progressIntervalMs: 0, readConcurrency: 1 }
            const slow = slowReads(vault.fs, 3)
            const index = createIndex(slow, vault.info.vaultId, createMemoryIndexCache(), options)
            return Promise.resolve(counted(index, calls))
          }),
      }),
  })
  session = current
  await current.open()
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <SessionProvider session={current} storage={platform.storage}>
      {views}
    </SessionProvider>,
  )
  for (const [id, text] of Object.entries(expected)) {
    await expect
      .poll(() => container.querySelector(`[data-testid="${id}"]`)?.textContent, {
        timeout: 10_000,
      })
      .toBe(text)
  }
  await expect.poll(async () => (await current.index()?.status())?.phase).toBe('ready')
  await new Promise((resolve) => setTimeout(resolve, 100))
  return calls
}

describe('a cold open through the worker', () => {
  it('has the worker compute what several screens read once', async () => {
    const calls = await coldOpen(
      <>
        <Listing id="a" />
        <Listing id="b" />
        <Listing id="c" />
      </>,
      { a: '40', b: '40', c: '40' },
    )

    // Each screen read when it appeared and again when the scan ended; the worker answered once.
    expect(calls['noteList']).toBe(1)
  })

  it('has the file tree share the note list the other screens read', async () => {
    const calls = await coldOpen(
      <>
        <Listing id="a" />
        <Tree />
      </>,
      { a: '40', tree: '41' },
    )

    expect(calls['noteList']).toBe(1)
  })
})
