import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import {
  createIndex,
  createMemoryIndexCache,
  createVault,
  whenIdle,
  type IndexEvent,
  type IndexOptions,
  type VaultIndex,
  type VaultIndexHandle,
} from '@/vault'
import { SessionProvider, useIndexData, useIndexStatus } from './react'
import { createSession } from './session'

// useIndexData over a real session and an in-process index, with every call to the index counted
// and index events that a test can send itself: what makes a screen read the index again.

const roots: Root[] = []
const disposers: (() => void)[] = []

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount()
  for (const dispose of disposers.splice(0)) dispose()
  document.body.replaceChildren()
})

interface Driven {
  index: VaultIndexHandle
  /** Calls to each method of the index so far. */
  calls: Record<string, number>
  /** Sends an event to everyone subscribed, as if the index had sent it. */
  send: (event: IndexEvent) => void
}

/** `inner`, with its calls counted and events a test can send. */
function driven(inner: VaultIndexHandle): Driven {
  const listeners = new Set<(event: IndexEvent) => void>()
  const calls: Record<string, number> = {}
  const index = new Proxy(inner, {
    get(target, key, receiver) {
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
      const value: unknown = Reflect.get(target, key, receiver)
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => {
        const name = String(key)
        calls[name] = (calls[name] ?? 0) + 1
        return (value as (...args: unknown[]) => unknown).apply(target, args)
      }
    },
  })
  const send = (event: IndexEvent) => {
    for (const listener of [...listeners]) listener(event)
  }
  return { index, calls, send }
}

/** A storage whose reads take a moment, so a scan of many notes lasts while screens mount. */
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

async function mount(
  views: (() => React.ReactNode)[],
  options: { notes?: number; slow?: number; index?: IndexOptions } = {},
): Promise<{ container: HTMLElement; driven: Driven; fs: VaultFS }> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('the memory platform always has a vault')
  await createVault(fs, new Date(Date.UTC(2026, 11, 6, 12)))
  for (let at = 0; at < (options.notes ?? 3); at++) {
    await fs.write(`notes/Nota ${String(at).padStart(4, '0')}.md`, `# Nota ${String(at)}\n\ntexto`)
  }
  const made: Driven[] = []
  const session = createSession(platform, {
    save: () => undefined,
    createIndex: (vault) => {
      const source = options.slow === undefined ? vault.fs : slowReads(vault.fs, options.slow)
      const index = driven(
        createIndex(source, vault.info.vaultId, createMemoryIndexCache(), options.index ?? {}),
      )
      made.push(index)
      return index.index
    },
  })
  await session.open()
  disposers.push(() => {
    session.dispose()
  })
  const [index] = made
  if (index === undefined) throw new Error('the session made no index')
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  root.render(
    <SessionProvider session={session} storage={platform.storage}>
      {views.map((View, at) => (
        <View key={at} />
      ))}
    </SessionProvider>,
  )
  return { container, driven: index, fs }
}

const readNotes = (index: VaultIndex) => index.notes()

function NoteCount({ id }: { id: string }) {
  const notes = useIndexData(readNotes)
  return <p data-testid={id}>{notes.status === 'ready' ? notes.value.length : notes.status}</p>
}

const anyChange = (changed: string[]) => changed.length > 0

/** A reader that only cares about changes that name something. */
function ChangedNoteCount({ id }: { id: string }) {
  const notes = useIndexData(readNotes, anyChange)
  return <p data-testid={id}>{notes.status === 'ready' ? notes.value.length : notes.status}</p>
}

function shown(container: HTMLElement, id: string): string | null {
  return container.querySelector(`[data-testid="${id}"]`)?.textContent ?? null
}

async function until(container: HTMLElement, id: string, text: string) {
  await expect.poll(() => shown(container, id), { timeout: 10_000 }).toBe(text)
}

const ready = { phase: 'ready', indexed: 3, total: 3 } as const
const scanning = { phase: 'scanning', indexed: 1, total: 3 } as const

describe('useIndexData: what reads the index again', () => {
  it('does not read again for a progress event that changes nothing', async () => {
    const { container, driven } = await mount([() => <NoteCount id="a" />])
    await whenIdle(driven.index)
    await until(container, 'a', '3')
    const before = driven.calls['notes'] ?? 0

    for (let at = 0; at < 5; at++) driven.send({ changed: [], status: { ...scanning } })
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(driven.calls['notes']).toBe(before)
  })

  it('reads again when the index turns ready, even with nothing named', async () => {
    const { container, driven } = await mount([() => <NoteCount id="a" />])
    await whenIdle(driven.index)
    await until(container, 'a', '3')
    const before = driven.calls['notes'] ?? 0

    driven.send({ changed: [], status: { ...scanning } })
    driven.send({ changed: [], status: { ...ready } })

    await expect.poll(() => driven.calls['notes']).toBe(before + 1)
  })

  it('reads again when the index turns ready, also for a reader that filters changes', async () => {
    const { container, driven } = await mount([() => <ChangedNoteCount id="a" />])
    await whenIdle(driven.index)
    await until(container, 'a', '3')
    const before = driven.calls['notes'] ?? 0

    driven.send({ changed: [], status: { ...scanning } })
    driven.send({ changed: [], status: { ...ready } })

    await expect.poll(() => driven.calls['notes']).toBe(before + 1)
  })

  it('reads again for an event that names a change', async () => {
    const { container, driven } = await mount([() => <NoteCount id="a" />])
    await whenIdle(driven.index)
    await until(container, 'a', '3')
    const before = driven.calls['notes'] ?? 0

    driven.send({ changed: ['notes/Nota 0001.md'], status: { ...ready } })

    await expect.poll(() => driven.calls['notes']).toBe(before + 1)
  })

  it('shows a note written after the scan', async () => {
    const { container, driven, fs } = await mount([() => <NoteCount id="a" />])
    await whenIdle(driven.index)
    await until(container, 'a', '3')

    await fs.write('notes/Nova.md', 'nova')

    await until(container, 'a', '4')
  })

  it('reads each screen at most twice while a first scan reads many notes', async () => {
    const screens = ['a', 'b', 'c']
    const { container, driven } = await mount(
      screens.map((id) => () => <NoteCount id={id} />),
      { notes: 60, slow: 3, index: { progressIntervalMs: 0, readConcurrency: 1 } },
    )
    for (const id of screens) await until(container, id, '60')
    await whenIdle(driven.index)

    // Once when shown, once when the scan ends; never once per progress event. Through the worker
    // the two share one answer (see index-cold-open.browser.test.tsx in src/app/workers).
    expect(driven.calls['notes']).toBeLessThanOrEqual(2 * screens.length)
  })
})

function Progress() {
  const status = useIndexStatus()
  return (
    <p data-testid="status">
      {status.status === 'ready'
        ? `${status.value.phase} ${String(status.value.indexed)}/${String(status.value.total)}`
        : status.status}
    </p>
  )
}

describe('useIndexStatus', () => {
  it('follows every event of the index, progress included, without asking the worker', async () => {
    const { container, driven } = await mount([() => <Progress />])
    await whenIdle(driven.index)
    await until(container, 'status', 'ready 3/3')

    driven.send({ changed: [], status: { phase: 'scanning', indexed: 1, total: 3 } })
    await until(container, 'status', 'scanning 1/3')
    driven.send({ changed: [], status: { phase: 'scanning', indexed: 2, total: 3 } })
    await until(container, 'status', 'scanning 2/3')
    driven.send({ changed: [''], status: { ...ready } })
    await until(container, 'status', 'ready 3/3')
  })
})
