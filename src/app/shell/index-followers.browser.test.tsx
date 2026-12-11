import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import { SessionProvider, createSession, type Session } from '@/session'
import {
  createIndex,
  createMemoryIndexCache,
  createVault,
  whenIdle,
  type IndexEvent,
  type VaultIndexHandle,
} from '@/vault'
import { useMenuData } from './menubar/data'
import { useNavCounts } from './nav-counts'

// The menu bar's data and the sidebar's counts follow the index on their own (read again at most
// every 2 s): what makes them read again.

let root: Root | undefined
let session: Session | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  session?.dispose()
  session = undefined
  document.body.replaceChildren()
})

interface Driven {
  index: VaultIndexHandle
  calls: Record<string, number>
  send: (event: IndexEvent) => void
}

/** `inner`, with its calls counted and events a test can send. */
function driven(inner: VaultIndexHandle): Driven {
  const listeners = new Set<(event: IndexEvent) => void>()
  const calls: Record<string, number> = {}
  const index = new Proxy(inner, {
    get(target, key) {
      if (key === 'subscribe') {
        return (listener: (event: IndexEvent) => void) => {
          listeners.add(listener)
          const stop = target.subscribe(listener)
          return () => {
            listeners.delete(listener)
            stop()
          }
        }
      }
      const value: unknown = Reflect.get(target, key, target)
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => {
        const name = String(key)
        calls[name] = (calls[name] ?? 0) + 1
        return (value as (...args: unknown[]) => unknown).apply(target, args)
      }
    },
  })
  return {
    index,
    calls,
    send: (event) => {
      for (const listener of [...listeners]) listener(event)
    },
  }
}

function Followers() {
  useMenuData(0)
  useNavCounts('2026-12-06', 0)
  return null
}

async function mount(): Promise<Driven> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs)
  await fs.write('notes/Plano.md', '- [ ] estudar heaps\n')
  const made: Driven[] = []
  const current = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => {
      const index = driven(createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()))
      made.push(index)
      return index.index
    },
  })
  session = current
  await current.open()
  const [index] = made
  if (index === undefined) throw new Error('the session made no index')
  await whenIdle(index.index)
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  root.render(
    <SessionProvider session={current} storage={platform.storage}>
      <Followers />
    </SessionProvider>,
  )
  // Both read the review queue once when they appear.
  await expect.poll(() => index.calls['reviewQueue']).toBe(2)
  return index
}

const ready = { phase: 'ready', indexed: 1, total: 1 } as const
/** Past the 2 s the menus and the counts wait after a change before reading again. */
const pastTheWait = () => new Promise((resolve) => setTimeout(resolve, 2500))

describe('the menu bar and the sidebar counts following the index', () => {
  it('do not read again for a ready that names nothing and follows no other phase', async () => {
    const index = await mount()

    index.send({ changed: [], status: { ...ready } })
    index.send({ changed: [], status: { ...ready } })
    await pastTheWait()

    expect(index.calls['reviewQueue']).toBe(2)
  })

  it('read again when the index turns ready after a scan', async () => {
    const index = await mount()

    index.send({ changed: [], status: { phase: 'scanning', indexed: 0, total: 1 } })
    index.send({ changed: [], status: { ...ready } })
    await pastTheWait()

    expect(index.calls['reviewQueue']).toBe(4)
  })
})
