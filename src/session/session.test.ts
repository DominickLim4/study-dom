import { describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform, createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type Platform, type VaultFS } from '@/platform/types'
import { createVault, exportVault } from '@/vault'
import { createSession, type Session, type SessionSnapshot } from './session'

const vaultFile = '.studydom/vault.json'
const now = new Date('2026-12-01T22:10:03.120Z')

function setup(platform: Platform = createMemoryPlatform()) {
  const saved: { bytes: Uint8Array; fileName: string }[] = []
  const session = createSession(platform, {
    save: (bytes, fileName) => saved.push({ bytes, fileName }),
    now: () => now,
  })
  return { platform, session, saved }
}

/** Resolves once the session's snapshot satisfies `predicate`. */
function until(session: Session, predicate: (snapshot: SessionSnapshot) => boolean) {
  return vi.waitFor(
    () => {
      if (!predicate(session.getSnapshot())) throw new Error('not yet')
    },
    { timeout: 1000, interval: 5 },
  )
}

async function fingerprint(fs: VaultFS): Promise<string> {
  const entries = await fs.list('', { recursive: true })
  const lines = await Promise.all(
    entries.map(async (entry) =>
      entry.kind === 'file'
        ? `${entry.path} ${String(entry.mtime)} ${(await fs.readText(entry.path)).text}`
        : `${entry.path}/`,
    ),
  )
  return lines.join('\n')
}

/** A memory platform whose restore or storage calls can be replaced. */
function platformWith(overrides: Partial<Platform>): Platform {
  return { ...createMemoryPlatform(), ...overrides }
}

async function archiveOfNewVault(): Promise<{ zip: Uint8Array; vaultId: string }> {
  const fs = createMemoryVaultFS()
  const vault = await createVault(fs, now)
  await fs.write('notes/grafos.md', '# Grafos\n')
  return { zip: await exportVault(fs), vaultId: vault.info.vaultId }
}

describe('opening the vault', () => {
  it('starts in loading and reaches first-run when storage holds no vault', async () => {
    const { session } = setup()
    expect(session.getSnapshot().state).toEqual({ status: 'loading' })

    await session.open()

    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
    expect(session.vaultFs()).toBeNull()
  })

  it('opens an existing vault as ready', async () => {
    const platform = createMemoryPlatform()
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('memory platform always has a vault')
    const created = await createVault(fs, now)
    const { session } = setup(platform)

    await session.open()

    const { state } = session.getSnapshot()
    expect(state.status).toBe('ready')
    if (state.status === 'ready') expect(state.vault.info).toEqual(created.info)
    expect(session.vaultFs()).not.toBeNull()
  })

  it('reports a damaged vault.json as corrupt and writes nothing (F5)', async () => {
    const platform = createMemoryPlatform()
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('memory platform always has a vault')
    await fs.write(vaultFile, '{ not json')
    await fs.write('notes/a.md', 'keep me')
    const before = await fingerprint(fs)
    const { session } = setup(platform)

    await session.open()

    const { state } = session.getSnapshot()
    expect(state.status).toBe('error')
    if (state.status === 'error') expect(state.problem.kind).toBe('corrupt')
    expect(await fingerprint(fs)).toBe(before)
  })

  it('reports a vault from a newer version and writes nothing (F5)', async () => {
    const platform = createMemoryPlatform()
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('memory platform always has a vault')
    await fs.write(vaultFile, JSON.stringify({ schemaVersion: 2, vaultId: 'x', createdAt: 'y' }))
    const before = await fingerprint(fs)
    const { session } = setup(platform)

    await session.open()

    expect(session.getSnapshot().state).toEqual({
      status: 'error',
      problem: { kind: 'newer-schema', found: 2 },
    })
    expect(await fingerprint(fs)).toBe(before)
  })

  it.each([
    ['unavailable', { kind: 'unavailable' }],
    ['io', { kind: 'pointer' }],
  ] as const)(
    'maps restoreVault failing with %s to its own problem (F4)',
    async (code, problem) => {
      const { session } = setup(
        platformWith({ restoreVault: () => Promise.reject(new VaultFsError(code)) }),
      )

      await session.open()

      expect(session.getSnapshot().state).toEqual({ status: 'error', problem })
      expect(session.canExport()).toBe(false)
    },
  )

  it('reports any other failure as unexpected, with its message', async () => {
    const { session } = setup(
      platformWith({ restoreVault: () => Promise.reject(new TypeError('boom')) }),
    )

    await session.open()

    expect(session.getSnapshot().state).toEqual({
      status: 'error',
      problem: { kind: 'unexpected', detail: 'TypeError: boom' },
    })
  })

  it('treats a platform with no vault location as unavailable', async () => {
    const { session } = setup(platformWith({ restoreVault: () => Promise.resolve(null) }))

    await session.open()

    expect(session.getSnapshot().state).toEqual({
      status: 'error',
      problem: { kind: 'unavailable' },
    })
  })

  it('maps storage disappearing while reading the vault to unavailable', async () => {
    const fs = createMemoryVaultFS()
    const failing: VaultFS = {
      ...fs,
      list: () => Promise.reject(new VaultFsError('unavailable')),
      watch: (listener) => fs.watch(listener),
    }
    const { session } = setup(platformWith({ restoreVault: () => Promise.resolve(failing) }))

    await session.open()

    expect(session.getSnapshot().state).toEqual({
      status: 'error',
      problem: { kind: 'unavailable' },
    })
  })

  it('tries again from the error screen', async () => {
    let fail = true
    const memory = createMemoryPlatform()
    const { session } = setup(
      platformWith({
        restoreVault: () =>
          fail ? Promise.reject(new VaultFsError('unavailable')) : memory.restoreVault(),
      }),
    )
    await session.open()
    expect(session.getSnapshot().state.status).toBe('error')

    fail = false
    await session.open()

    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
  })

  it('notifies subscribers and stops after unsubscribing', async () => {
    const { session } = setup()
    const listener = vi.fn()
    const stop = session.subscribe(listener)

    await session.open()
    const calls = listener.mock.calls.length
    stop()
    await session.open()

    expect(calls).toBeGreaterThan(0)
    expect(listener).toHaveBeenCalledTimes(calls)
  })
})

describe('creating the vault', () => {
  it('creates the vault, becomes ready and asks for persistent storage without waiting', async () => {
    let answer: (granted: boolean) => void = () => undefined
    const requestPersist = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          answer = resolve
        }),
    )
    const memory = createMemoryPlatform()
    const { session } = setup({ ...memory, storage: { ...memory.storage, requestPersist } })
    await session.open()

    const result = await session.create()

    expect(result).toEqual({ ok: true })
    expect(session.getSnapshot().state.status).toBe('ready')
    expect(requestPersist).toHaveBeenCalledTimes(1)
    // Firefox may never answer; the vault is open anyway.
    expect(session.getSnapshot().persistence).toBe('asking')

    answer(true)
    await until(session, (snapshot) => snapshot.persistence === 'granted')
  })

  it('records a refused persistence request', async () => {
    const { session } = setup()
    await session.open()

    await session.create()

    await until(session, (snapshot) => snapshot.persistence === 'not-granted')
  })

  it('opens the vault another tab created a moment earlier', async () => {
    const fs = createMemoryVaultFS()
    // Change events can arrive late; here they never do, so create() meets the existing vault.
    const silent: VaultFS = {
      list: (dir, opts) => fs.list(dir, opts),
      stat: (path) => fs.stat(path),
      readText: (path) => fs.readText(path),
      readBytes: (path) => fs.readBytes(path),
      write: (path, data, opts) => fs.write(path, data, opts),
      rename: (from, to) => fs.rename(from, to),
      remove: (path) => fs.remove(path),
      watch: () => () => undefined,
    }
    const { session } = setup(platformWith({ restoreVault: () => Promise.resolve(silent) }))
    await session.open()
    const other = await createVault(fs, now)

    expect(await session.create()).toEqual({ ok: true })

    const { state } = session.getSnapshot()
    expect(state.status === 'ready' && state.vault.info.vaultId).toBe(other.info.vaultId)
  })

  it('refuses to create outside the first run', async () => {
    const { session } = setup(
      platformWith({ restoreVault: () => Promise.reject(new VaultFsError('unavailable')) }),
    )
    await session.open()

    expect(await session.create()).toEqual({ ok: false, failure: { kind: 'not-ready' } })
  })

  it('reports a storage failure while creating', async () => {
    const fs = createMemoryVaultFS()
    const full: VaultFS = {
      ...fs,
      list: (dir, opts) => fs.list(dir, opts),
      stat: (path) => fs.stat(path),
      write: () => Promise.reject(new VaultFsError('quota')),
      watch: (listener) => fs.watch(listener),
    }
    const { session } = setup(platformWith({ restoreVault: () => Promise.resolve(full) }))
    await session.open()

    expect(await session.create()).toEqual({
      ok: false,
      failure: { kind: 'storage', code: 'quota' },
    })
    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
    expect(session.getSnapshot().task).toBeNull()
  })

  it('follows a vault created in another tab while on the first run', async () => {
    const platform = createMemoryPlatform()
    const { session } = setup(platform)
    await session.open()

    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('memory platform always has a vault')
    await createVault(fs, now)

    await until(session, (snapshot) => snapshot.state.status === 'ready')
  })
})

describe('importing', () => {
  it('replaces the vault and opens the imported one', async () => {
    const { session } = setup()
    await session.open()
    await session.create()
    const { zip, vaultId } = await archiveOfNewVault()

    const result = await session.importArchive(zip)

    expect(result).toEqual({ ok: true })
    const { state } = session.getSnapshot()
    expect(state.status).toBe('ready')
    if (state.status === 'ready') {
      expect(state.vault.info.vaultId).toBe(vaultId)
      expect((await state.vault.fs.readText('notes/grafos.md')).text).toBe('# Grafos\n')
    }
    expect(session.getSnapshot().task).toBeNull()
  })

  it('imports on the first run too', async () => {
    const { session } = setup()
    await session.open()
    const { zip, vaultId } = await archiveOfNewVault()

    expect(await session.importArchive(zip)).toEqual({ ok: true })

    const { state } = session.getSnapshot()
    expect(state.status === 'ready' && state.vault.info.vaultId).toBe(vaultId)
  })

  it('refuses an invalid archive and keeps the current vault (F3)', async () => {
    const { session } = setup()
    await session.open()
    await session.create()
    const before = session.getSnapshot().state

    const result = await session.importArchive(new TextEncoder().encode('not a zip'))

    expect(result).toEqual({ ok: false, failure: { kind: 'archive', problem: 'not-a-zip' } })
    expect(session.getSnapshot().state).toBe(before)
  })

  it('shows what an archive holds before importing it', async () => {
    const { session } = setup()
    const { zip, vaultId } = await archiveOfNewVault()

    const inspected = await session.inspect(zip)

    expect(inspected.ok && inspected.report).toMatchObject({
      ok: true,
      fileCount: 2,
      info: { vaultId },
    })
  })

  it('blocks a second import while one runs', async () => {
    const { session } = setup()
    await session.open()
    const { zip } = await archiveOfNewVault()

    const [first, second] = await Promise.all([
      session.importArchive(zip),
      session.importArchive(zip),
    ])

    expect(first).toEqual({ ok: true })
    expect(second).toEqual({ ok: false, failure: { kind: 'busy' } })
  })

  it('reports the vault changing during the import, keeping the current one', async () => {
    const memory = createMemoryPlatform()
    const platform: Platform = {
      ...memory,
      stageVault: async () => {
        const staged = await memory.stageVault()
        return { ...staged, commit: () => Promise.reject(new VaultFsError('changed')) }
      },
    }
    const { session } = setup(platform)
    await session.open()
    await session.create()
    const { zip } = await archiveOfNewVault()

    expect(await session.importArchive(zip)).toEqual({
      ok: false,
      failure: { kind: 'storage', code: 'changed' },
    })
    expect(session.getSnapshot().state.status).toBe('ready')
  })

  it('reopens when another tab replaces the vault', async () => {
    const platform = createMemoryPlatform()
    const { session } = setup(platform)
    await session.open()
    await session.create()
    const other = setup(platform).session
    await other.open()
    const { zip, vaultId } = await archiveOfNewVault()

    await other.importArchive(zip)

    await until(
      session,
      ({ state }) => state.status === 'ready' && state.vault.info.vaultId === vaultId,
    )
  })
})

describe('exporting', () => {
  it('hands the archive to save, under the dated file name, and remembers the date', async () => {
    const platform = createMemoryPlatform()
    const { session, saved } = setup(platform)
    await session.open()
    await session.create()

    const result = await session.exportArchive()

    expect(result).toEqual({ ok: true, fileName: 'study-dom-export-2026-12-01.zip', at: now })
    expect(saved).toHaveLength(1)
    expect(saved[0]?.fileName).toBe('study-dom-export-2026-12-01.zip')
    expect(session.getSnapshot().lastExportAt).toEqual(now)

    const reopened = setup(platform).session
    await reopened.open()
    expect(reopened.getSnapshot().lastExportAt).toEqual(now)
  })

  it('keeps the export date per vault', async () => {
    const platform = createMemoryPlatform()
    const { session } = setup(platform)
    await session.open()
    await session.create()
    await session.exportArchive()
    const { zip } = await archiveOfNewVault()

    await session.importArchive(zip)

    expect(session.getSnapshot().lastExportAt).toBeNull()
  })

  it('exports a damaged vault as it is', async () => {
    const platform = createMemoryPlatform()
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('memory platform always has a vault')
    await fs.write(vaultFile, '{ not json')
    const { session, saved } = setup(platform)
    await session.open()

    expect(session.canExport()).toBe(true)
    expect((await session.exportArchive()).ok).toBe(true)
    expect(saved).toHaveLength(1)
    expect(session.getSnapshot().lastExportAt).toBeNull()
  })

  it('refuses to export before a vault exists', async () => {
    const { session } = setup()
    await session.open()

    expect(session.canExport()).toBe(false)
    expect(await session.exportArchive()).toEqual({
      ok: false,
      failure: { kind: 'not-ready' },
    })
  })

  it('still reports success when the date cannot be remembered', async () => {
    const memory = createMemoryPlatform()
    const platform: Platform = {
      ...memory,
      local: { ...memory.local, set: () => Promise.reject(new VaultFsError('quota')) },
    }
    const { session } = setup(platform)
    await session.open()
    await session.create()

    expect((await session.exportArchive()).ok).toBe(true)
    expect(session.getSnapshot().lastExportAt).toEqual(now)
  })

  it('reports a failure to read the vault', async () => {
    const { session } = setup()
    await session.open()
    await session.create()
    const fs = session.vaultFs()
    if (fs === null) throw new Error('vault is open')
    vi.spyOn(fs, 'list').mockRejectedValueOnce(new VaultFsError('io'))

    expect(await session.exportArchive()).toEqual({
      ok: false,
      failure: { kind: 'storage', code: 'io' },
    })
  })
})

/** The open vault's id. */
function vaultIdOf(session: Session): string {
  const state = session.getSnapshot().state
  if (state.status !== 'ready') throw new Error('vault is open')
  return state.vault.info.vaultId
}

describe('copying the archive elsewhere (the folder copy)', () => {
  it('hands the same archive as the export to `write` and counts it as the last copy', async () => {
    const platform = createMemoryPlatform()
    const { session, saved } = setup(platform)
    await session.open()
    await session.create()
    const fs = session.vaultFs()
    if (fs === null) throw new Error('vault is open')
    await fs.write('notes/grafos.md', '# Grafos\n')
    const written: { bytes: Uint8Array; at: Date }[] = []

    const result = await session.copyArchive(vaultIdOf(session), (bytes, at) => {
      written.push({ bytes, at })
      return Promise.resolve()
    })

    expect(result).toEqual({ ok: true, at: now })
    expect(saved).toHaveLength(0)
    expect(written).toHaveLength(1)
    expect(written[0]?.bytes).toEqual(await exportVault(fs))
    expect(session.getSnapshot().lastExportAt).toEqual(now)
    const reopened = setup(platform).session
    await reopened.open()
    expect(reopened.getSnapshot().lastExportAt).toEqual(now)
  })

  it('runs as its own task, blocking an export meanwhile', async () => {
    const { session } = setup()
    await session.open()
    await session.create()
    let finish: (() => void) | undefined
    const copying = session.copyArchive(
      vaultIdOf(session),
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    await vi.waitFor(() => {
      if (finish === undefined) throw new Error('not writing yet')
    })

    expect(session.getSnapshot().task).toBe('copying')
    expect(await session.exportArchive()).toEqual({ ok: false, failure: { kind: 'busy' } })
    finish?.()
    expect((await copying).ok).toBe(true)
    expect(session.getSnapshot().task).toBeNull()
  })

  it('reports a failed write and leaves the date of the last copy alone', async () => {
    const { session } = setup()
    await session.open()
    await session.create()

    const result = await session.copyArchive(vaultIdOf(session), () =>
      Promise.reject(new VaultFsError('quota')),
    )

    expect(result).toEqual({ ok: false, failure: { kind: 'storage', code: 'quota' } })
    expect(session.getSnapshot().lastExportAt).toBeNull()
  })

  it('copies only an open vault, never one that opened with a problem', async () => {
    const platform = createMemoryPlatform()
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('memory platform always has a vault')
    await fs.write(vaultFile, '{ not json')
    const { session } = setup(platform)
    await session.open()
    const write = vi.fn(() => Promise.resolve())

    expect(await session.copyArchive('01JV8Z3K5Q7W9XA2B4C6D8E0FG', write)).toEqual({
      ok: false,
      failure: { kind: 'not-ready' },
    })
    expect(write).not.toHaveBeenCalled()
  })

  it('copies only the vault it was asked for, never one opened in its place', async () => {
    const { session } = setup()
    await session.open()
    await session.create()
    const write = vi.fn(() => Promise.resolve())

    expect(await session.copyArchive('01JV8Z3K5Q7W9XA2B4C6D8E0FG', write)).toEqual({
      ok: false,
      failure: { kind: 'not-ready' },
    })
    expect(write).not.toHaveBeenCalled()
    expect(session.getSnapshot().lastExportAt).toBeNull()
  })
})

describe('persistence', () => {
  it('reads whether storage is already persistent when the vault opens', async () => {
    const memory = createMemoryPlatform()
    const platform: Platform = {
      ...memory,
      storage: { ...memory.storage, persisted: () => Promise.resolve(true) },
    }
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('memory platform always has a vault')
    await createVault(fs, now)
    const { session } = setup(platform)

    await session.open()

    expect(session.getSnapshot().persistence).toBe('granted')
  })

  it('asks again on request, once at a time', async () => {
    const memory = createMemoryPlatform()
    const requestPersist = vi.fn(() => Promise.reject(new Error('denied')))
    const { session } = setup({ ...memory, storage: { ...memory.storage, requestPersist } })

    session.requestPersistence()
    session.requestPersistence()

    expect(requestPersist).toHaveBeenCalledTimes(1)
    await until(session, (snapshot) => snapshot.persistence === 'not-granted')
  })
})

describe('disposing', () => {
  it('stops following the vault and notifying', async () => {
    const platform = createMemoryPlatform()
    const { session } = setup(platform)
    await session.open()
    const listener = vi.fn()
    session.subscribe(listener)

    session.dispose()
    const fs = await platform.restoreVault()
    if (fs === null) throw new Error('memory platform always has a vault')
    await createVault(fs, now)
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(listener).not.toHaveBeenCalled()
    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
  })
})
