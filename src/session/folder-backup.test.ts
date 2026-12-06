import { describe, expect, it, vi } from 'vitest'
import {
  createMemoryBackupFolder,
  createMemoryBackupFolders,
  createMemoryPlatform,
  type MemoryBackupFolder,
  type MemoryBackupFolders,
} from '@/platform/memory/memory'
import { VaultFsError, type Platform } from '@/platform/types'
import { exportVault } from '@/vault'
import { createFolderBackup, type FolderBackup, type FolderBackupSnapshot } from './folder-backup'
import { createSession, type Session } from './session'

let clock = new Date(2026, 11, 6, 9, 0)
const now = () => clock

interface Tab {
  session: Session
  backup: FolderBackup
}

async function openTab(platform: Platform): Promise<Tab> {
  const session = createSession(platform, { save: () => undefined, now })
  await session.open()
  if (session.getSnapshot().state.status === 'first-run') await session.create()
  const backup = createFolderBackup({
    folders: platform.backupFolders,
    local: platform.local,
    session,
    now,
  })
  return { session, backup }
}

/** The open vault's id. */
function vaultIdOf(session: Session): string {
  const state = session.getSnapshot().state
  if (state.status !== 'ready') throw new Error('vault is open')
  return state.vault.info.vaultId
}

async function setup(options: { folders?: MemoryBackupFolders | null } = {}) {
  clock = new Date(2026, 11, 6, 9, 0)
  const folders = options.folders === undefined ? createMemoryBackupFolders() : options.folders
  const platform = createMemoryPlatform(folders === null ? {} : { backupFolders: folders })
  const tab = await openTab(platform)
  const folder = createMemoryBackupFolder('Cópias')
  const tag = vaultIdOf(tab.session).slice(-8).toLowerCase()
  /** The name of this vault's copy of a day (of November 2026 by default). */
  const copyName = (day: number, month = 11, year = 2026) =>
    `study-dom-${tag}-${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}.zip`
  return { platform, folders, folder, copyName, ...tab }
}

/** Chooses `folder` in the (memory) picker, as the person would. */
async function choose(
  backup: FolderBackup,
  folders: MemoryBackupFolders | null,
  folder: MemoryBackupFolder,
) {
  folders?.nextPick(folder)
  return backup.choose()
}

function on(snapshot: FolderBackupSnapshot) {
  if (snapshot.status !== 'on') throw new Error(`expected a chosen folder, got ${snapshot.status}`)
  return snapshot
}

describe('where the browser cannot write to a folder', () => {
  it('says so and does nothing else', async () => {
    const { backup } = await setup({ folders: null })

    await backup.check()

    expect(backup.getSnapshot()).toEqual({ status: 'unsupported' })
  })
})

describe('choosing a folder', () => {
  it('is off until a folder is chosen', async () => {
    const { backup } = await setup()

    await backup.check()

    expect(backup.getSnapshot()).toEqual({ status: 'off' })
  })

  it('remembers the folder for this vault and copies into it at once, weekly by default', async () => {
    const { backup, folders, folder, session, copyName } = await setup()

    const result = await choose(backup, folders, folder)

    expect(result).toEqual({ ok: true, fileName: copyName(6, 12), folderName: 'Cópias' })
    expect(Object.keys(folder.listing())).toEqual([copyName(6, 12)])
    const snapshot = on(backup.getSnapshot())
    expect(snapshot).toMatchObject({
      folderName: 'Cópias',
      frequency: 'weekly',
      lastCopyAt: clock,
      access: 'granted',
      due: false,
      copying: false,
      problem: null,
    })
    // The Home's backup reminder reads this date.
    expect(session.getSnapshot().lastExportAt).toEqual(clock)
  })

  it('writes the same archive as "Fazer cópia de segurança"', async () => {
    const { backup, folders, folder, session, copyName } = await setup()
    const fs = session.vaultFs()
    if (fs === null) throw new Error('vault is open')
    await fs.write('notes/grafos.md', '# Grafos\n')

    await choose(backup, folders, folder)

    expect(folder.bytesOf(copyName(6, 12))).toEqual(await exportVault(fs))
  })

  it('changes nothing when the person cancels the picker', async () => {
    const { backup, folders } = await setup()
    await backup.check()

    expect(await backup.choose()).toEqual({ ok: false, reason: 'cancelled' })
    expect(folders?.picks).toBe(1)
    expect(backup.getSnapshot()).toEqual({ status: 'off' })
  })

  it('is remembered by a new page of the same device', async () => {
    const { backup, folders, folder, platform } = await setup()
    await choose(backup, folders, folder)

    const other = await openTab(platform)
    await other.backup.check()

    expect(on(other.backup.getSnapshot())).toMatchObject({
      folderName: 'Cópias',
      lastCopyAt: clock,
    })
  })
})

describe('the copy', () => {
  it('replaces the copy of the day on a second copy the same day', async () => {
    const { backup, folders, folder, copyName } = await setup()
    await choose(backup, folders, folder)
    clock = new Date(2026, 11, 6, 18, 0)

    expect(await backup.copyNow()).toMatchObject({ ok: true, fileName: copyName(6, 12) })

    expect(Object.keys(folder.listing())).toEqual([copyName(6, 12)])
    expect(folder.writes).toBe(2)
  })

  it('keeps the 10 newest copies and never touches a file or folder that is not a copy', async () => {
    const { backup, folders, folder, copyName } = await setup()
    const strangers: Record<string, string> = {
      'notas.txt': 'minhas notas',
      'study-dom-export-2026-01-01.zip': 'uma exportação',
      [`${copyName(1, 1)}.tmp`]: 'outro programa',
      [copyName(1, 1).replace('study-dom', 'Study-Dom')]: 'maiúsculas',
      [copyName(30, 2)]: 'data que não existe',
      [copyName(1, 1, 2025)]: 'dir',
      // A copy named before names said whose it was, and another vault's: never touched.
      'study-dom-2025-01-01.zip': 'cópia antiga',
      'study-dom-0123abcd-2025-01-01.zip': 'cópia de outro cofre',
      fotos: 'dir',
    }
    const old = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [copyName(i + 1), `cópia ${String(i + 1)}`]),
    )
    folder.seed({ ...strangers, ...old })
    const removeFile = vi.spyOn(folder, 'removeFile')

    await choose(backup, folders, folder)

    const listing = folder.listing()
    const copies = Object.keys(listing)
      .filter((name) => !(name in strangers))
      .sort()
    expect(copies).toEqual([
      ...Array.from({ length: 9 }, (_, i) => copyName(i + 4)),
      copyName(6, 12),
    ])
    for (const [name, content] of Object.entries(strangers)) expect(listing[name]).toBe(content)
    expect(removeFile.mock.calls.map(([name]) => name).sort()).toEqual([
      copyName(1),
      copyName(2),
      copyName(3),
    ])
  })

  it("two vaults copying into one folder each keep their own copies, and never count the other's", async () => {
    const first = await setup()
    const second = await setup()
    // One folder shared by two computers (or two browsers), each with a vault of its own.
    const shared = first.folder
    const theirs = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [second.copyName(i + 1), `deles ${String(i + 1)}`]),
    )
    shared.seed(theirs)

    expect((await choose(first.backup, first.folders, shared)).ok).toBe(true)
    expect((await choose(second.backup, second.folders, shared)).ok).toBe(true)

    const listing = shared.listing()
    expect(first.copyName(6, 12)).not.toBe(second.copyName(6, 12))
    expect(Object.keys(listing)).toContain(first.copyName(6, 12))
    expect(Object.keys(listing)).toContain(second.copyName(6, 12))
    // The first vault removed none of the second's; the second kept its own 10 newest.
    expect(
      Object.keys(listing)
        .filter((name) => name.startsWith(second.copyName(1).slice(0, 19)))
        .sort(),
    ).toEqual([
      ...Array.from({ length: 9 }, (_, i) => second.copyName(i + 4)),
      second.copyName(6, 12),
    ])
  })

  it('copies nothing when another vault was opened while the copy waited for its turn', async () => {
    const { backup, folders, folder, session, platform, copyName } = await setup()
    const firstId = vaultIdOf(session)
    const other = await setup()
    const otherFs = other.session.vaultFs()
    if (folders === null || otherFs === null) throw new Error('folders and the other vault exist')
    const otherZip = await exportVault(otherFs)
    await choose(backup, folders, folder)
    const before = await platform.local.get(`folder-copy:${firstId}`)
    clock = new Date(2026, 11, 20, 9, 0)
    const exclusive = folders.exclusive.bind(folders)
    folders.exclusive = (vaultId, task) =>
      exclusive(vaultId, async () => {
        // Between the click and the copy, the vault was replaced (an import in another tab).
        expect((await session.importArchive(otherZip)).ok).toBe(true)
        await task()
      })

    expect((await backup.copyNow()).ok).toBe(false)

    expect(vaultIdOf(session)).toBe(vaultIdOf(other.session))
    expect(folder.writes).toBe(1)
    expect(Object.keys(folder.listing())).toEqual([copyName(6, 12)])
    expect(await platform.local.get(`folder-copy:${firstId}`)).toEqual(before)
  })

  it('still counts as a copy when removing an old one fails', async () => {
    const { backup, folders, folder, copyName } = await setup()
    folder.seed(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [copyName(i + 1), 'x'])))
    vi.spyOn(folder, 'removeFile').mockRejectedValue(new VaultFsError('io'))

    expect((await choose(backup, folders, folder)).ok).toBe(true)
    expect(on(backup.getSnapshot()).problem).toBeNull()
  })
})

describe('copying on its own', () => {
  it('copies when the copy is due and the folder allows it, and not again until due', async () => {
    const { backup, folders, folder, copyName } = await setup()
    await choose(backup, folders, folder)
    clock = new Date(2026, 11, 12, 9, 0)

    await backup.check()
    expect(folder.writes).toBe(1)

    clock = new Date(2026, 11, 13, 9, 0)
    await backup.check()
    expect(folder.writes).toBe(2)
    expect(Object.keys(folder.listing()).sort()).toEqual([copyName(6, 12), copyName(13, 12)])
  })

  it('daily copies the next calendar day', async () => {
    const { backup, folders, folder } = await setup()
    await choose(backup, folders, folder)
    await backup.setFrequency('daily')
    expect(on(backup.getSnapshot()).frequency).toBe('daily')

    await backup.check()
    expect(folder.writes).toBe(1)
    clock = new Date(2026, 11, 7, 0, 30)
    await backup.check()
    expect(folder.writes).toBe(2)
  })

  it('asks nothing and copies nothing while the browser wants the person to allow it', async () => {
    const { backup, folders, folder } = await setup()
    await choose(backup, folders, folder)
    clock = new Date(2026, 11, 20, 9, 0)
    folder.setAccess('prompt')

    await backup.check()

    expect(folder.writes).toBe(1)
    expect(folder.requests).toBe(0)
    expect(on(backup.getSnapshot())).toMatchObject({ access: 'prompt', due: true })
  })

  it('says when access was denied or the folder is gone, without insisting', async () => {
    const { backup, folders, folder } = await setup()
    await choose(backup, folders, folder)
    clock = new Date(2026, 11, 20, 9, 0)

    folder.setAccess('denied')
    await backup.check()
    expect(on(backup.getSnapshot()).access).toBe('denied')

    folder.setAccess('granted')
    folder.vanish()
    await backup.check()
    expect(on(backup.getSnapshot()).access).toBe('missing')
    expect(folder.writes).toBe(1)
    expect(folder.requests).toBe(0)
  })

  it('a full disk is said plainly and tried again at the next check', async () => {
    const { backup, folders, folder, session } = await setup()
    await choose(backup, folders, folder)
    clock = new Date(2026, 11, 20, 9, 0)
    folder.failWrites('quota')

    await backup.check()

    expect(on(backup.getSnapshot())).toMatchObject({ problem: 'quota', due: true })
    expect(on(backup.getSnapshot()).lastCopyAt).toEqual(new Date(2026, 11, 6, 9, 0))
    expect(session.getSnapshot().lastExportAt).toEqual(new Date(2026, 11, 6, 9, 0))

    folder.failWrites(null)
    clock = new Date(2026, 11, 20, 10, 0)
    await backup.check()
    expect(on(backup.getSnapshot())).toMatchObject({ problem: null, due: false, lastCopyAt: clock })
  })

  it('reports any other failed write as a write problem', async () => {
    const { backup, folders, folder } = await setup()
    folder.failWrites('io')

    expect(await choose(backup, folders, folder)).toEqual({ ok: false, reason: 'write' })
    expect(on(backup.getSnapshot()).problem).toBe('write')
  })

  it('a folder that disappears during the write is reported as missing', async () => {
    const { backup, folders, folder } = await setup()
    folder.failWrites('not-found')

    expect(await choose(backup, folders, folder)).toEqual({ ok: false, reason: 'missing' })
  })

  it('a picker or a device store that fails is an unexpected problem, and nothing is copied', async () => {
    const { backup, folders, folder } = await setup()
    if (folders === null) throw new Error('folders exist')
    vi.spyOn(folders, 'pick').mockRejectedValueOnce(new Error('picker'))
    expect(await backup.choose()).toEqual({ ok: false, reason: 'unexpected' })

    folders.remember = () => Promise.reject(new Error('IndexedDB'))
    expect(await choose(backup, folders, folder)).toEqual({ ok: false, reason: 'unexpected' })
    expect(folder.writes).toBe(0)
  })

  it('does nothing before a vault is open', async () => {
    const folders = createMemoryBackupFolders()
    const platform = createMemoryPlatform({ backupFolders: folders })
    const session = createSession(platform, { save: () => undefined, now })
    await session.open()
    const backup = createFolderBackup({ folders, local: platform.local, session, now })

    await backup.check()
    expect(backup.getSnapshot()).toEqual({ status: 'waiting' })
    expect(await backup.choose()).toEqual({ ok: false, reason: 'off' })
    expect(await backup.copyNow()).toEqual({ ok: false, reason: 'off' })
    await backup.setFrequency('daily')
    await backup.stop()
    expect(folders.picks).toBe(0)
  })

  it('tells its listeners, and starts nothing where the browser cannot copy', async () => {
    const { backup, folders, folder } = await setup()
    let calls = 0
    const unsubscribe = backup.subscribe(() => {
      calls++
    })
    await choose(backup, folders, folder)
    expect(calls).toBeGreaterThan(0)
    unsubscribe()

    const unsupported = await setup({ folders: null })
    const stop = unsupported.backup.start()
    stop()
    expect(unsupported.backup.getSnapshot()).toEqual({ status: 'unsupported' })
  })

  it('a vault that cannot be read is an unexpected problem, not a disk one', async () => {
    const { backup, folders, folder, session } = await setup()
    const fs = session.vaultFs()
    if (fs === null) throw new Error('vault is open')
    vi.spyOn(fs, 'list').mockRejectedValueOnce(new VaultFsError('io'))

    expect(await choose(backup, folders, folder)).toEqual({ ok: false, reason: 'unexpected' })
    expect(folder.writes).toBe(0)
  })

  it('two tabs never copy at the same time, and the second sees the first one done', async () => {
    const { backup, folders, folder, platform } = await setup()
    await choose(backup, folders, folder)
    const other = await openTab(platform)
    clock = new Date(2026, 11, 20, 9, 0)

    await Promise.all([backup.check(), other.backup.check()])

    expect(folder.writes).toBe(2)
  })

  it('checks a moment after the vault opens and then every hour', async () => {
    const { platform, folders, folder } = await setup()
    const first = await openTab(platform)
    await choose(first.backup, folders, folder)
    clock = new Date(2026, 11, 20, 9, 0)

    const session = createSession(platform, { save: () => undefined, now })
    const backup = createFolderBackup({
      folders: platform.backupFolders,
      local: platform.local,
      session,
      now,
      firstCheckDelay: 5,
      every: 20,
    })
    const stop = backup.start()
    void session.open()

    await vi.waitFor(() => {
      expect(folder.writes).toBe(2)
    })
    clock = new Date(2026, 11, 27, 9, 0)
    await vi.waitFor(() => {
      expect(folder.writes).toBe(3)
    })
    stop()
    clock = new Date(2027, 0, 9, 9, 0)
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(folder.writes).toBe(3)
  })

  it('shows where things stand as soon as the vault opens, and copies only after the delay', async () => {
    const { platform, folders, folder } = await setup()
    const first = await openTab(platform)
    await choose(first.backup, folders, folder)
    clock = new Date(2026, 11, 20, 9, 0)
    const session = createSession(platform, { save: () => undefined, now })
    const backup = createFolderBackup({
      folders: platform.backupFolders,
      local: platform.local,
      session,
      now,
      firstCheckDelay: 60_000,
    })
    const stop = backup.start()
    await session.open()

    await vi.waitFor(() => {
      expect(on(backup.getSnapshot())).toMatchObject({ folderName: 'Cópias', due: true })
    })
    expect(folder.writes).toBe(1)
    stop()
  })

  it('refresh reads where things stand and never copies', async () => {
    const { backup, folders, folder } = await setup()
    await choose(backup, folders, folder)
    clock = new Date(2026, 11, 20, 9, 0)
    folder.setAccess('denied')

    await backup.refresh()

    expect(on(backup.getSnapshot())).toMatchObject({ access: 'denied', due: true })
    folder.setAccess('granted')
    await backup.refresh()
    expect(on(backup.getSnapshot()).access).toBe('granted')
    expect(folder.writes).toBe(1)
  })
})

describe('what the person does', () => {
  it('"Copiar agora" asks the browser first when it must, then copies', async () => {
    const { backup, folders, folder } = await setup()
    await choose(backup, folders, folder)
    folder.setAccess('prompt')
    folder.answerRequest('granted')

    expect((await backup.copyNow()).ok).toBe(true)

    expect(folder.requests).toBe(1)
    expect(folder.writes).toBe(2)
    expect(on(backup.getSnapshot()).access).toBe('granted')
  })

  it('"Copiar agora" stops when the person says no', async () => {
    const { backup, folders, folder } = await setup()
    await choose(backup, folders, folder)
    folder.setAccess('prompt')
    folder.answerRequest('denied')

    expect(await backup.copyNow()).toEqual({ ok: false, reason: 'denied' })
    expect(folder.writes).toBe(1)
    expect(on(backup.getSnapshot()).access).toBe('denied')
  })

  it('"Parar de copiar" forgets the folder on this device', async () => {
    const { backup, folders, folder, platform } = await setup()
    await choose(backup, folders, folder)

    await backup.stop()

    expect(backup.getSnapshot()).toEqual({ status: 'off' })
    clock = new Date(2026, 11, 30, 9, 0)
    await backup.check()
    expect(folder.writes).toBe(1)
    const other = await openTab(platform)
    await other.backup.check()
    expect(other.backup.getSnapshot()).toEqual({ status: 'off' })
  })

  it('keeps the frequency of the device on a damaged record', async () => {
    const { backup, folders, folder, platform, session } = await setup()
    await choose(backup, folders, folder)
    const state = session.getSnapshot().state
    if (state.status !== 'ready') throw new Error('vault is open')
    await platform.local.set(`folder-copy:${state.vault.info.vaultId}`, {
      frequency: 'hourly',
      lastCopyAt: 'ontem',
      problem: 'sei lá',
    })
    folder.setAccess('prompt')

    await backup.check()

    expect(on(backup.getSnapshot())).toMatchObject({
      frequency: 'weekly',
      lastCopyAt: null,
      problem: null,
      due: true,
    })
  })
})
