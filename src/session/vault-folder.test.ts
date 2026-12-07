import { describe, expect, it } from 'vitest'
import {
  createMemoryPlatform,
  createMemoryVaultFS,
  createMemoryVaultFolders,
} from '@/platform/memory/memory'
import type { PickedVaultFolder } from '@/platform/types'
import { createVault, exportVault } from '@/vault'
import { createSession } from './session'

// On the computer the vault is a folder the person picks. These are the session's flows over a
// memory stand-in for that port: picking an empty folder, an existing vault, bringing a browser
// export into a folder, and a folder that went missing.

const now = new Date('2026-12-06T10:00:00.000Z')

function setup() {
  const folders = createMemoryVaultFolders()
  const platform = createMemoryPlatform({ vaultFolders: folders })
  const session = createSession(platform, { save: () => undefined, now: () => now })
  return { folders, platform, session }
}

async function picked(
  folders: ReturnType<typeof createMemoryVaultFolders>,
  name: string,
): Promise<PickedVaultFolder> {
  folders.nextPick(name)
  const folder = await folders.pick()
  if (folder === null) throw new Error('the memory dialog always picks the folder it was told')
  return folder
}

async function archive(): Promise<Uint8Array> {
  const fs = createMemoryVaultFS()
  await createVault(fs, now)
  await fs.write('notes/grafos.md', '# Grafos\n')
  return exportVault(fs)
}

describe('the vault folder on a computer', () => {
  it('asks for a folder before any vault exists', async () => {
    const { session } = setup()

    await session.open()

    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
    expect(session.vaultFolders()).not.toBeNull()
  })

  it('makes an empty folder a new vault and opens it', async () => {
    const { folders, session } = setup()
    await session.open()

    const result = await session.useFolder(await picked(folders, 'Estudos'))

    expect(result).toEqual({ ok: true })
    const state = session.getSnapshot().state
    expect(state.status).toBe('ready')
    expect(await folders.current()).toMatchObject({ name: 'Estudos' })
    expect(await folders.folder('Estudos').stat('.studydom/vault.json')).not.toBeNull()
  })

  it('opens a folder that already holds a vault, writing nothing', async () => {
    const { folders, session } = setup()
    const existing = await createVault(folders.folder('Drive'), now)
    await folders.folder('Drive').write('notes/a.md', 'a')
    await session.open()

    const result = await session.useFolder(await picked(folders, 'Drive'))

    expect(result).toEqual({ ok: true })
    const state = session.getSnapshot().state
    expect(state.status === 'ready' && state.vault.info.vaultId).toBe(existing.info.vaultId)
    expect((await folders.folder('Drive').readText('notes/a.md')).text).toBe('a')
  })

  it('refuses a folder that holds other files, and stays where it was', async () => {
    const { folders, session } = setup()
    await folders.folder('Documentos').write('carta.docx', 'x')
    await session.open()

    const result = await session.useFolder(await picked(folders, 'Documentos'))

    expect(result).toEqual({ ok: false, failure: { kind: 'folder', problem: 'not-empty' } })
    expect(session.getSnapshot().state).toEqual({ status: 'first-run' })
    expect(await folders.current()).toBeNull()
    expect((await folders.folder('Documentos').list('')).map((entry) => entry.path)).toEqual([
      'carta.docx',
    ])
  })

  it('switches to another folder and leaves the previous one as it was', async () => {
    const { folders, session } = setup()
    await session.open()
    await session.useFolder(await picked(folders, 'Antigo'))
    const before = session.getSnapshot().state
    await folders.folder('Antigo').write('notes/a.md', 'kept')

    await session.useFolder(await picked(folders, 'Novo'))

    const after = session.getSnapshot().state
    expect(after.status).toBe('ready')
    expect(after.status === 'ready' && before.status === 'ready').toBe(true)
    if (after.status === 'ready' && before.status === 'ready') {
      expect(after.vault.info.vaultId).not.toBe(before.vault.info.vaultId)
    }
    expect((await folders.folder('Antigo').readText('notes/a.md')).text).toBe('kept')
    expect(await folders.current()).toMatchObject({ name: 'Novo' })
  })

  it('saves what the editor holds before switching folders', async () => {
    const { folders, session } = setup()
    await session.open()
    await session.useFolder(await picked(folders, 'Antigo'))
    const saved: string[] = []
    session.registerPendingWrite('notes/a.md', () => {
      saved.push('notes/a.md')
      return Promise.resolve(true)
    })

    await session.useFolder(await picked(folders, 'Novo'))

    expect(saved).toEqual(['notes/a.md'])
  })

  it('does not switch while some text cannot be saved', async () => {
    const { folders, session } = setup()
    await session.open()
    await session.useFolder(await picked(folders, 'Antigo'))
    session.registerPendingWrite('notes/a.md', () => Promise.resolve(false))

    const result = await session.useFolder(await picked(folders, 'Novo'))

    expect(result).toEqual({ ok: false, failure: { kind: 'folder', problem: 'unsaved' } })
    expect(await folders.current()).toMatchObject({ name: 'Antigo' })
  })

  it('brings a browser export into an empty folder and opens it there', async () => {
    const { folders, session } = setup()
    await session.open()

    const result = await session.importArchiveToFolder(
      await picked(folders, 'Estudos'),
      await archive(),
    )

    expect(result).toEqual({ ok: true })
    expect(session.getSnapshot().state.status).toBe('ready')
    expect((await folders.folder('Estudos').readText('notes/grafos.md')).text).toBe('# Grafos\n')
    expect(await folders.current()).toMatchObject({ name: 'Estudos' })
  })

  it('brings an export only into an empty folder', async () => {
    const { folders, session } = setup()
    await createVault(folders.folder('Drive'), now)
    await session.open()

    const result = await session.importArchiveToFolder(
      await picked(folders, 'Drive'),
      await archive(),
    )

    expect(result).toEqual({ ok: false, failure: { kind: 'folder', problem: 'not-empty' } })
    expect(await folders.current()).toBeNull()
  })

  it('leaves no vault and no switch behind when the archive is refused', async () => {
    const { folders, session } = setup()
    await session.open()

    const result = await session.importArchiveToFolder(
      await picked(folders, 'Estudos'),
      Uint8Array.from([1, 2, 3]),
    )

    expect(result.ok).toBe(false)
    expect(await folders.current()).toBeNull()
    expect(await folders.folder('Estudos').list('')).toEqual([])
  })

  it('says the folder is missing when the folder in use cannot be found', async () => {
    const { folders, session } = setup()
    await session.open()
    await session.useFolder(await picked(folders, 'Drive'))
    folders.lose('Drive')

    await session.open()

    expect(session.getSnapshot().state).toEqual({
      status: 'error',
      problem: { kind: 'folder-missing' },
    })
  })

  it('never makes a vault of a whole drive or a folder it cannot use', async () => {
    const { session, folders } = setup()
    await session.open()

    for (const contents of ['drive', 'unusable', 'other'] as const) {
      const result = await session.useFolder({ path: 'E:\\', name: 'E:\\', contents })
      expect(result.ok).toBe(false)
    }
    expect(await folders.current()).toBeNull()
  })

  it('has no folders in the browser', async () => {
    const session = createSession(createMemoryPlatform(), { save: () => undefined })

    expect(session.vaultFolders()).toBeNull()
    expect(await session.useFolder({ path: 'x', name: 'x', contents: 'empty' })).toEqual({
      ok: false,
      failure: { kind: 'folder', problem: 'unsupported' },
    })
  })
})
