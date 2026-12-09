import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import type { Platform } from '@/platform/types'
import {
  createIndex,
  createMemoryIndexCache,
  createVault,
  exportVault,
  type IndexErrorCode,
  type IndexEvent,
  type Vault,
  type VaultIndexHandle,
} from '@/vault'
import { DEFAULT_INDEX_RETRY_DELAYS } from './index-owner'
import { createSession, type Session, type SessionOptions, type SessionSnapshot } from './session'

const now = new Date('2026-12-01T22:10:03.120Z')

interface FakeIndex {
  vault: Vault
  handle: VaultIndexHandle
  emit: (event: IndexEvent) => void
  disposed: () => boolean
}

/** Index handles that record their vault and can be told to fail. */
function fakeIndexes() {
  const created: FakeIndex[] = []
  const create = (vault: Vault): VaultIndexHandle => {
    const listeners = new Set<(event: IndexEvent) => void>()
    let disposed = false
    const handle: VaultIndexHandle = {
      status: () => Promise.resolve({ phase: 'ready', indexed: 0, total: 0 }),
      tree: () => Promise.resolve([]),
      note: () => Promise.resolve(null),
      notes: () => Promise.resolve([]),
      noteList: () => Promise.resolve([]),
      byId: () => Promise.resolve([]),
      backlinks: () => Promise.resolve([]),
      resolveLink: () => Promise.resolve(null),
      search: () => Promise.resolve([]),
      rebuild: () => Promise.resolve(),
      catalog: () => Promise.resolve([]),
      tasks: () => Promise.resolve([]),
      problems: () => Promise.resolve([]),
      patterns: () => Promise.resolve({ patterns: [], tried: 0, ready: false }),
      courses: () => Promise.resolve([]),
      reviewQueue: () => Promise.reject(new Error('not used')),
      tracks: () => Promise.resolve([]),
      activity: () => Promise.reject(new Error('not used')),
      decks: () => Promise.reject(new Error('not used')),
      deck: () => Promise.resolve(null),
      profile: () => Promise.reject(new Error('not used')),
      profileHistory: () => Promise.reject(new Error('not used')),
      readings: () => Promise.resolve([]),
      questions: () => Promise.resolve({ topics: [] }),
      health: () => Promise.resolve({ groups: [], total: 0 }),
      marks: () => Promise.resolve([]),
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      dispose() {
        disposed = true
        listeners.clear()
      },
    }
    created.push({
      vault,
      handle,
      emit: (event) => {
        for (const listener of [...listeners]) listener(event)
      },
      disposed: () => disposed,
    })
    return handle
  }
  return { created, create }
}

function failure(errorCode: IndexErrorCode): IndexEvent {
  return {
    changed: [''],
    status: { phase: 'error', indexed: 0, total: 0, error: 'failed', errorCode },
  }
}

const ready: IndexEvent = { changed: [''], status: { phase: 'ready', indexed: 1, total: 1 } }

function setup(platform: Platform, options: Partial<SessionOptions> = {}) {
  return createSession(platform, { save: () => undefined, now: () => now, ...options })
}

function until(session: Session, predicate: (snapshot: SessionSnapshot) => boolean) {
  return vi.waitFor(
    () => {
      if (!predicate(session.getSnapshot())) throw new Error('not yet')
    },
    { timeout: 1000, interval: 5 },
  )
}

async function readyPlatform(): Promise<{ platform: Platform; vault: Vault }> {
  const platform = createMemoryPlatform()
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('memory platform always has a vault')
  return { platform, vault: await createVault(fs, now) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the index of the open vault', () => {
  it('exists only while the vault is open, and answers about it', async () => {
    const platform = createMemoryPlatform()
    const session = setup(platform, {
      createIndex: (vault) => createIndex(vault.fs, vault.info.vaultId, createMemoryIndexCache()),
    })
    expect(session.index()).toBeNull()

    await session.open()
    expect(session.index()).toBeNull()
    await session.create()
    const fs = session.vaultFs()
    await fs?.write('notes/Grafos.md', '# Grafos\n')

    const index = session.index()
    expect(index).not.toBeNull()
    await vi.waitFor(async () => {
      expect((await index?.notes())?.map((note) => note.title)).toEqual(['Grafos'])
    })
    session.dispose()
  })

  it('is created once per opened vault and given that vault', async () => {
    const { platform, vault } = await readyPlatform()
    const indexes = fakeIndexes()
    const session = setup(platform, { createIndex: indexes.create })

    await session.open()

    expect(indexes.created).toHaveLength(1)
    expect(indexes.created[0]?.vault.info.vaultId).toBe(vault.info.vaultId)
    expect(session.index()).toBe(indexes.created[0]?.handle)
    session.dispose()
  })

  it('is replaced when another tab replaces the vault, and subscribers hear of it', async () => {
    const { platform } = await readyPlatform()
    const indexes = fakeIndexes()
    const session = setup(platform, { createIndex: indexes.create })
    await session.open()
    const heard = vi.fn()
    session.subscribeIndex(heard)
    const fs = createMemoryVaultFS()
    const imported = await createVault(fs, now)
    const other = setup(platform)
    await other.open()

    await other.importArchive(await exportVault(fs))
    await until(
      session,
      ({ state }) => state.status === 'ready' && state.vault.info.vaultId === imported.info.vaultId,
    )

    expect(indexes.created).toHaveLength(2)
    expect(indexes.created[0]?.disposed()).toBe(true)
    expect(indexes.created[1]?.vault.info.vaultId).toBe(imported.info.vaultId)
    expect(session.index()).toBe(indexes.created[1]?.handle)
    expect(heard).toHaveBeenCalled()
    session.dispose()
    other.dispose()
  })

  it('is disposed when the session closes', async () => {
    const { platform } = await readyPlatform()
    const indexes = fakeIndexes()
    const session = setup(platform, { createIndex: indexes.create })
    await session.open()

    session.dispose()

    expect(indexes.created[0]?.disposed()).toBe(true)
    expect(session.index()).toBeNull()
  })

  it('is dropped when the vault cannot be opened any more', async () => {
    const { platform } = await readyPlatform()
    const indexes = fakeIndexes()
    const session = setup(platform, { createIndex: indexes.create })
    await session.open()
    await session.vaultFs()?.write('.studydom/vault.json', '{ broken')

    await session.open()

    expect(session.getSnapshot().state.status).toBe('error')
    expect(indexes.created[0]?.disposed()).toBe(true)
    expect(session.index()).toBeNull()
  })

  it.each(['worker', 'unavailable'] as const)(
    'is recreated, after a wait, when it fails with %s',
    async (code) => {
      vi.useFakeTimers()
      const { platform } = await readyPlatform()
      const indexes = fakeIndexes()
      const session = setup(platform, { createIndex: indexes.create })
      await session.open()
      const heard = vi.fn()
      session.subscribeIndex(heard)

      indexes.created[0]?.emit(failure(code))
      expect(indexes.created).toHaveLength(1)
      await vi.advanceTimersByTimeAsync((DEFAULT_INDEX_RETRY_DELAYS[0] ?? 0) - 1)
      expect(indexes.created).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)

      expect(indexes.created).toHaveLength(2)
      expect(indexes.created[0]?.disposed()).toBe(true)
      expect(session.index()).toBe(indexes.created[1]?.handle)
      expect(heard).toHaveBeenCalledOnce()
      session.dispose()
    },
  )

  it.each(['io', 'internal'] as const)(
    'is kept when it fails with %s, which it retries itself',
    async (code) => {
      vi.useFakeTimers()
      const { platform } = await readyPlatform()
      const indexes = fakeIndexes()
      const session = setup(platform, { createIndex: indexes.create })
      await session.open()

      indexes.created[0]?.emit(failure(code))
      await vi.advanceTimersByTimeAsync(120_000)

      expect(indexes.created).toHaveLength(1)
      expect(indexes.created[0]?.disposed()).toBe(false)
      session.dispose()
    },
  )

  it('waits longer after each failure and gives up instead of looping', async () => {
    vi.useFakeTimers()
    const { platform } = await readyPlatform()
    const indexes = fakeIndexes()
    const session = setup(platform, { createIndex: indexes.create, indexRetryDelays: [10, 20] })
    await session.open()

    indexes.created[0]?.emit(failure('worker'))
    await vi.advanceTimersByTimeAsync(10)
    expect(indexes.created).toHaveLength(2)

    indexes.created[1]?.emit(failure('worker'))
    await vi.advanceTimersByTimeAsync(10)
    expect(indexes.created).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(10)
    expect(indexes.created).toHaveLength(3)

    indexes.created[2]?.emit(failure('worker'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(indexes.created).toHaveLength(3)
    expect(indexes.created[2]?.disposed()).toBe(false)
    expect(session.index()).toBe(indexes.created[2]?.handle)
    session.dispose()
  })

  it('starts the waits over once an index works again', async () => {
    vi.useFakeTimers()
    const { platform } = await readyPlatform()
    const indexes = fakeIndexes()
    const session = setup(platform, { createIndex: indexes.create, indexRetryDelays: [10, 20] })
    await session.open()

    indexes.created[0]?.emit(failure('worker'))
    await vi.advanceTimersByTimeAsync(10)
    indexes.created[1]?.emit(ready)
    indexes.created[1]?.emit(failure('worker'))
    await vi.advanceTimersByTimeAsync(10)

    expect(indexes.created).toHaveLength(3)
    session.dispose()
  })

  it('drops a pending recreation when the session closes', async () => {
    vi.useFakeTimers()
    const { platform } = await readyPlatform()
    const indexes = fakeIndexes()
    const session = setup(platform, { createIndex: indexes.create })
    await session.open()

    indexes.created[0]?.emit(failure('worker'))
    session.dispose()
    await vi.advanceTimersByTimeAsync(120_000)

    expect(indexes.created).toHaveLength(1)
  })

  it('reports no index for a session given no way to make one', async () => {
    const { platform } = await readyPlatform()
    const session = setup(platform)
    await session.open()
    expect(session.index()).toBeNull()
    session.dispose()
  })
})

describe('recovery store and pending writes of the open vault', () => {
  it('gives this page the recovery store of the open vault only', async () => {
    const { platform, vault } = await readyPlatform()
    const session = setup(platform)
    expect(session.recovery()).toBeNull()

    await session.open()
    session.recovery()?.set('notes/a.md', 'draft')

    expect(platform.recovery(vault.info.vaultId).get('notes/a.md')).toBe('draft')
    session.dispose()
  })

  it('flushes the buffers registered for a path before another writer goes ahead', async () => {
    const { platform } = await readyPlatform()
    const session = setup(platform)
    await session.open()
    const flush = vi.fn(() => Promise.resolve(true))
    const unregister = session.registerPendingWrite('notes/a.md', flush)

    expect(await session.flushPending('notes/a.md')).toBe(true)
    expect(await session.flushPending()).toBe(true)
    unregister()
    expect(await session.flushPending('notes/a.md')).toBe(true)

    expect(flush).toHaveBeenCalledTimes(2)
    session.dispose()
  })
})
