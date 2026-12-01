import { getSchema, type JSONContent } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createMemoryPlatform,
  createMemoryRecoveryDevice,
  type MemoryRecoveryDevice,
} from '@/platform/memory/memory'
import type { Platform, VaultFS, VaultPath } from '@/platform/types'
import {
  createIndex,
  createMemoryIndexCache,
  createNote,
  createVault,
  whenIdle,
  type VaultIndexHandle,
} from '@/vault'
import { parseMarkdown } from '@/features/notes/markdown/codec'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import type { NoteBuffer } from '@/features/notes/buffer/note-buffer'
import { createNotesWorkspace, type NotesWorkspace, type WorkspaceNotice } from './workspace'

const schema = getSchema(noteSchemaExtensions())
const now = new Date('2026-12-01T22:10:03.120Z')

function docOf(body: string): JSONContent {
  return schema.nodeFromJSON(parseMarkdown(body)).toJSON() as JSONContent
}

interface Setup {
  platform: Platform
  device: MemoryRecoveryDevice
  fs: VaultFS
  vaultId: string
  index: VaultIndexHandle
  pending: Map<VaultPath, () => Promise<boolean>>
  notices: WorkspaceNotice[]
  workspace: NotesWorkspace
  /** Another page of the same device and vault. */
  page: (options?: { followWaitMs?: number }) => Promise<NotesWorkspace>
}

const cleanup: (() => void)[] = []

afterEach(() => {
  for (const run of cleanup.splice(0)) run()
})

async function setup(): Promise<Setup> {
  const device = createMemoryRecoveryDevice()
  const platform = createMemoryPlatform({ recoveryDevice: device })
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('memory platform always has a vault')
  const vault = await createVault(fs, now)
  const vaultId = vault.info.vaultId
  const index = createIndex(fs, vaultId, createMemoryIndexCache())
  cleanup.push(() => {
    index.dispose()
  })
  const pending = new Map<VaultPath, () => Promise<boolean>>()
  const notices: WorkspaceNotice[] = []

  const page = async (options: { followWaitMs?: number } = {}) => {
    const recoveryPage = device.openPage()
    const workspace = createNotesWorkspace({
      vaultId,
      fs,
      local: platform.local,
      recovery: recoveryPage.recovery(vaultId),
      index: () => index,
      subscribeIndex: () => () => undefined,
      registerPendingWrite: (path, flush) => {
        pending.set(path, flush)
        return () => {
          if (pending.get(path) === flush) pending.delete(path)
        }
      },
      now: () => now,
      followWaitMs: options.followWaitMs ?? 300,
    })
    workspace.onNotice((notice) => notices.push(notice))
    cleanup.push(() => {
      workspace.dispose()
      void recoveryPage.close()
    })
    await workspace.start()
    return workspace
  }

  return { platform, device, fs, vaultId, index, pending, notices, workspace: await page(), page }
}

async function bufferOf(workspace: NotesWorkspace, path: VaultPath): Promise<NoteBuffer> {
  return vi.waitFor(() => {
    const entry = workspace.getSnapshot().entries.get(path)
    if (entry?.kind !== 'ready') throw new Error(`not loaded: ${entry?.kind ?? 'none'}`)
    return entry.buffer
  })
}

describe('tabs', () => {
  it('opens a tab after the active one, loads its note and remembers the tabs on the device', async () => {
    const { fs, platform, vaultId, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')
    await fs.write('notes/c.md', 'C\n')

    workspace.show('notes/a.md')
    workspace.show('notes/c.md')
    workspace.show('notes/a.md')
    workspace.show('notes/b.md')

    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md', 'notes/b.md', 'notes/c.md'])
    expect(workspace.getSnapshot().active).toBe('notes/b.md')
    expect((await bufferOf(workspace, 'notes/b.md')).getState().note.body).toBe('B\n')
    await vi.waitFor(async () => {
      expect(await platform.local.get(`note-tabs:${vaultId}`)).toEqual({
        tabs: ['notes/a.md', 'notes/b.md', 'notes/c.md'],
        active: 'notes/b.md',
      })
    })
  })

  it('restores the tabs of the last session, dropping paths it cannot read', async () => {
    const { platform, vaultId, page } = await setup()
    await platform.local.set(`note-tabs:${vaultId}`, {
      tabs: ['notes/a.md', '../fora.md', 42, 'notes/b.md'],
      active: 'notes/b.md',
    })

    const workspace = await page()

    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md', 'notes/b.md'])
    expect(workspace.getSnapshot().active).toBe('notes/b.md')
    expect(workspace.getSnapshot().restored).toBe(true)
  })

  it('saves the note it leaves when another tab is shown, without waiting', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')
    workspace.show('notes/a.md')
    const buffer = await bufferOf(workspace, 'notes/a.md')

    buffer.edit(docOf('A editada\n'))
    workspace.show('notes/b.md')

    await vi.waitFor(async () => {
      expect((await fs.readText('notes/a.md')).text).toBe('A editada\n')
    })
  })

  it('closes a tab after saving it, and shows the neighbour', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')
    workspace.show('notes/a.md')
    workspace.show('notes/b.md')
    const buffer = await bufferOf(workspace, 'notes/b.md')
    buffer.edit(docOf('B editada\n'))

    const result = await workspace.close('notes/b.md')

    expect(result).toEqual({ closed: true, next: 'notes/a.md' })
    expect((await fs.readText('notes/b.md')).text).toBe('B editada\n')
    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md'])
  })

  it('keeps a tab open when its text cannot be saved, until told to discard it', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    workspace.show('notes/a.md')
    const buffer = await bufferOf(workspace, 'notes/a.md')
    await fs.write('notes/a.md', 'A de outra aba\n')
    buffer.edit(docOf('A minha\n'))

    expect(await workspace.close('notes/a.md')).toEqual({ closed: false, next: 'notes/a.md' })
    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md'])

    expect(workspace.discard('notes/a.md')).toBeNull()
    expect(workspace.getSnapshot().tabs).toEqual([])
    expect((await fs.readText('notes/a.md')).text).toBe('A de outra aba\n')
  })

  it('reorders tabs and walks through them both ways, wrapping around', async () => {
    const { workspace } = await setup()
    workspace.show('a.md')
    workspace.show('b.md')
    workspace.show('c.md')

    workspace.move('c.md', 0)

    expect(workspace.getSnapshot().tabs).toEqual(['c.md', 'a.md', 'b.md'])
    expect(workspace.neighbor(1)).toBe('a.md')
    expect(workspace.neighbor(-1)).toBe('b.md')
    workspace.show('b.md')
    expect(workspace.neighbor(1)).toBe('c.md')
  })

  it('reports a note that cannot be read', async () => {
    const { workspace } = await setup()
    workspace.show('notes/nao-existe.md')
    await vi.waitFor(() => {
      expect(workspace.getSnapshot().entries.get('notes/nao-existe.md')).toEqual({
        kind: 'failed',
        code: 'not-found',
      })
    })
  })
})

describe('changes made elsewhere', () => {
  it('shows the new text of a note with nothing unsaved', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    workspace.show('notes/a.md')
    const buffer = await bufferOf(workspace, 'notes/a.md')

    await fs.write('notes/a.md', 'A de outra aba\n')

    await vi.waitFor(() => {
      expect(buffer.getState().note.body).toBe('A de outra aba\n')
    })
    expect(buffer.getState().revision).toBe(1)
  })

  it('follows a note renamed elsewhere, unsaved edits included', async () => {
    const { fs, index, workspace } = await setup()
    const note = await createNote(fs, 'notes', 'Grafos', now)
    await whenIdle(index)
    workspace.show(note.path)
    const buffer = await bufferOf(workspace, note.path)
    buffer.edit(docOf('Edição em curso.\n'))

    await fs.rename(note.path, 'notes/estudos/Teoria dos grafos.md')

    await vi.waitFor(() => {
      expect(workspace.getSnapshot().tabs).toEqual(['notes/estudos/Teoria dos grafos.md'])
    })
    await buffer.flush()
    expect((await fs.readText('notes/estudos/Teoria dos grafos.md')).text).toContain(
      'Edição em curso.',
    )
  })

  it('closes the tab of a note deleted elsewhere when nothing was unsaved', async () => {
    const { fs, notices, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    workspace.show('notes/a.md')
    await bufferOf(workspace, 'notes/a.md')

    await fs.remove('notes/a.md')

    await vi.waitFor(() => {
      expect(workspace.getSnapshot().tabs).toEqual([])
    })
    expect(notices).toContainEqual({ kind: 'closed-gone', path: 'notes/a.md' })
  })

  it('keeps the tab, and the text, of a note deleted elsewhere with unsaved edits', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    workspace.show('notes/a.md')
    const buffer = await bufferOf(workspace, 'notes/a.md')
    buffer.edit(docOf('Não perca.\n'))

    await fs.remove('notes/a.md')
    await new Promise((resolve) => setTimeout(resolve, 400))

    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md'])
    expect(buffer.getState().status).toEqual({ kind: 'missing' })
    expect(buffer.mine()).toBe('Não perca.\n')
  })
})

describe('saving on demand', () => {
  it('registers each open note so another writer can flush it first', async () => {
    const { fs, pending, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    workspace.show('notes/a.md')
    const buffer = await bufferOf(workspace, 'notes/a.md')
    buffer.edit(docOf('A pendente\n'))

    expect(await pending.get('notes/a.md')?.()).toBe(true)

    expect((await fs.readText('notes/a.md')).text).toBe('A pendente\n')
  })

  it('saves every open note at once', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')
    workspace.show('notes/a.md')
    workspace.show('notes/b.md')
    ;(await bufferOf(workspace, 'notes/a.md')).edit(docOf('A2\n'))
    ;(await bufferOf(workspace, 'notes/b.md')).edit(docOf('B2\n'))

    expect(await workspace.flushAll()).toBe(true)

    expect((await fs.readText('notes/a.md')).text).toBe('A2\n')
    expect((await fs.readText('notes/b.md')).text).toBe('B2\n')
  })

  it('creates untitled notes in the notes folder, and linked notes beside their source', async () => {
    const { fs, workspace } = await setup()

    expect(await workspace.createNote()).toBe('notes/Sem título.md')
    expect(await workspace.createNote()).toBe('notes/Sem título 2.md')
    expect(await workspace.createLinkedNote('Heaps', 'estudos/arvores/AVL.md')).toBe(
      'estudos/arvores/Heaps.md',
    )
    expect(await workspace.createLinkedNote('pasta/Tries', 'estudos/AVL.md')).toBe('pasta/Tries.md')
    expect((await fs.readText('notes/Sem título.md')).text).toMatch(/^---\nid: \w{26}\ncreated:/)
  })
})

describe('recovering edits a closed page left unsaved (G5)', () => {
  async function closeWithPendingEdit(setupResult: Setup, path: VaultPath, body: string) {
    const recoveryPage = setupResult.device.openPage()
    const doomed = createNotesWorkspace({
      vaultId: setupResult.vaultId,
      fs: setupResult.fs,
      local: setupResult.platform.local,
      recovery: recoveryPage.recovery(setupResult.vaultId),
      index: () => setupResult.index,
      subscribeIndex: () => () => undefined,
      registerPendingWrite: () => () => undefined,
      now: () => now,
    })
    await doomed.start()
    doomed.show(path)
    ;(await bufferOf(doomed, path)).edit(docOf(body))
    // The page goes away before the save: no flush.
    doomed.dispose()
    await recoveryPage.close()
  }

  it('saves the leftover edit when the note did not change, and opens its tab', async () => {
    const setupResult = await setup()
    await setupResult.fs.write('notes/a.md', '---\nid: x\n---\nA\n')
    await closeWithPendingEdit(setupResult, 'notes/a.md', 'A com o fim que ia se perder\n')
    expect((await setupResult.fs.readText('notes/a.md')).text).toBe('---\nid: x\n---\nA\n')

    const next = await setupResult.page()

    expect((await setupResult.fs.readText('notes/a.md')).text).toBe(
      '---\nid: x\n---\nA com o fim que ia se perder\n',
    )
    expect(next.getSnapshot().tabs).toContain('notes/a.md')
    expect(setupResult.notices).toContainEqual({ kind: 'recovered', path: 'notes/a.md' })
  })

  it('opens the leftover edit at its conflict when the note changed since', async () => {
    const setupResult = await setup()
    await setupResult.fs.write('notes/a.md', 'A\n')
    await closeWithPendingEdit(setupResult, 'notes/a.md', 'Minha versão\n')
    await setupResult.fs.write('notes/a.md', 'Versão de outra aba\n')

    const recoveryPage = setupResult.device.openPage()
    const next = createNotesWorkspace({
      vaultId: setupResult.vaultId,
      fs: setupResult.fs,
      local: setupResult.platform.local,
      recovery: recoveryPage.recovery(setupResult.vaultId),
      index: () => setupResult.index,
      subscribeIndex: () => () => undefined,
      registerPendingWrite: () => () => undefined,
      now: () => now,
    })
    cleanup.push(() => {
      next.dispose()
    })
    const { attention } = await next.start()

    expect(attention).toBe('notes/a.md')
    const buffer = await bufferOf(next, 'notes/a.md')
    expect(buffer.getState().status.kind).toBe('conflict')
    expect(buffer.mine()).toBe('Minha versão\n')
    expect((await setupResult.fs.readText('notes/a.md')).text).toBe('Versão de outra aba\n')
  })

  it('applies a leftover to a note this page already shows with nothing unsaved', async () => {
    const setupResult = await setup()
    await setupResult.fs.write('notes/a.md', 'A\n')
    setupResult.workspace.show('notes/a.md')
    const shown = await bufferOf(setupResult.workspace, 'notes/a.md')
    await closeWithPendingEdit(setupResult, 'notes/a.md', 'A com o fim\n')

    await setupResult.workspace.recover()

    expect((await setupResult.fs.readText('notes/a.md')).text).toBe('A com o fim\n')
    const now = await bufferOf(setupResult.workspace, 'notes/a.md')
    expect(now).not.toBe(shown)
    expect(now.getState().unsaved).toBe(false)
    expect(setupResult.notices).toContainEqual({ kind: 'recovered', path: 'notes/a.md' })
  })

  it('leaves a note opened and edited here while the leftover was being read alone', async () => {
    const setupResult = await setup()
    await setupResult.fs.write('notes/a.md', 'A\n')
    await closeWithPendingEdit(setupResult, 'notes/a.md', 'Rascunho de uma página fechada\n')
    // The first read of the note (the recovery's) waits until released.
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let readsOfA = 0
    const base = setupResult.fs
    const fs: VaultFS = {
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readBytes: (...args) => base.readBytes(...args),
      write: (...args) => base.write(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      async readText(path) {
        if (path === 'notes/a.md' && readsOfA++ === 0) await held
        return base.readText(path)
      },
    }
    const recoveryPage = setupResult.device.openPage()
    const next = createNotesWorkspace({
      vaultId: setupResult.vaultId,
      fs,
      local: setupResult.platform.local,
      recovery: recoveryPage.recovery(setupResult.vaultId),
      index: () => setupResult.index,
      subscribeIndex: () => () => undefined,
      registerPendingWrite: () => () => undefined,
      now: () => now,
      saveDelayMs: 50,
    })
    cleanup.push(() => {
      next.dispose()
      void recoveryPage.close()
    })

    const starting = next.start()
    await vi.waitFor(() => {
      expect(readsOfA).toBe(1)
    })
    next.show('notes/a.md')
    const live = await bufferOf(next, 'notes/a.md')
    live.edit(docOf('Digitado nesta página\n'))
    release()
    await starting

    expect(next.getSnapshot().entries.get('notes/a.md')).toEqual({ kind: 'ready', buffer: live })
    expect(await live.flush()).toBe(true)
    expect((await base.readText('notes/a.md')).text).toBe('Digitado nesta página\n')
  })

  it('leaves the edits of a page still open alone', async () => {
    const setupResult = await setup()
    await setupResult.fs.write('notes/a.md', 'A\n')
    setupResult.workspace.show('notes/a.md')
    ;(await bufferOf(setupResult.workspace, 'notes/a.md')).edit(docOf('Ainda digitando\n'))

    const other = await setupResult.page()

    expect(other.getSnapshot().entries.size).toBe(0)
    expect((await setupResult.fs.readText('notes/a.md')).text).toBe('A\n')
  })
})

describe('this page renaming, moving and deleting', () => {
  it('adds a tab without showing it, after the active one', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    workspace.show('notes/a.md')

    workspace.addTab('notes/b.md')
    workspace.addTab('notes/b.md')

    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md', 'notes/b.md'])
    expect(workspace.getSnapshot().active).toBe('notes/a.md')
  })

  it('does not check notes under a held path, and checks them again once released', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/x/a.md', 'A\n')
    workspace.show('notes/x/a.md')
    const buffer = await bufferOf(workspace, 'notes/x/a.md')

    const release = workspace.hold('notes/x')
    await fs.write('notes/x/a.md', 'A mudada em outro lugar\n')
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(buffer.getState().note.body).toBe('A\n')

    release()
    release()
    await fs.write('notes/x/a.md', 'A mudada de novo\n')
    await vi.waitFor(() => {
      expect(buffer.getState().note.body).toBe('A mudada de novo\n')
    })
  })

  it('follows a folder that moved: open notes keep their buffer, unloaded tabs are renamed', async () => {
    const { fs, workspace, notices } = await setup()
    await fs.write('notes/x/a.md', 'A\n')
    await fs.write('notes/x/b.md', 'B\n')
    workspace.show('notes/x/a.md')
    const buffer = await bufferOf(workspace, 'notes/x/a.md')
    workspace.addTab('notes/x/b.md')

    const release = workspace.hold('notes/x')
    await fs.rename('notes/x', 'arquivo/x')
    await workspace.relocate('notes/x', 'arquivo/x')
    release()

    expect(workspace.getSnapshot().tabs).toEqual(['arquivo/x/a.md', 'arquivo/x/b.md'])
    expect(workspace.getSnapshot().active).toBe('arquivo/x/a.md')
    expect(buffer.path).toBe('arquivo/x/a.md')
    expect(notices).toContainEqual({ kind: 'moved', from: 'notes/x', to: 'arquivo/x' })
  })

  it('lets the disk decide when a note is not where the move says', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    workspace.show('notes/a.md')
    const buffer = await bufferOf(workspace, 'notes/a.md')
    await fs.remove('notes/a.md')

    await workspace.relocate('notes/a.md', 'notes/b.md')

    await vi.waitFor(() => {
      expect(buffer.getView().status.kind).toBe('missing')
    })
  })

  it('closes the tabs under a deleted folder, shows a neighbour, and reopens them on undo', async () => {
    const { fs, workspace, notices } = await setup()
    for (const name of ['a', 'x/b', 'x/c', 'd']) await fs.write(`notes/${name}.md`, `${name}\n`)
    workspace.show('notes/a.md')
    workspace.show('notes/x/b.md')
    workspace.show('notes/x/c.md')
    workspace.show('notes/d.md')
    workspace.show('notes/x/c.md')

    const result = workspace.closeWithin('notes/x')

    expect(result).toEqual({ closed: ['notes/x/b.md', 'notes/x/c.md'], active: 'notes/x/c.md' })
    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md', 'notes/d.md'])
    expect(workspace.getSnapshot().active).toBe('notes/d.md')
    expect(notices).toContainEqual({
      kind: 'closed',
      paths: ['notes/x/b.md', 'notes/x/c.md'],
      next: 'notes/d.md',
    })
    expect(workspace.closeWithin('notes/nada')).toEqual({ closed: [], active: null })

    workspace.reopen(['notes/x/b.md', 'notes/x/c.md'])
    workspace.reopen(['notes/x/b.md'])
    expect(workspace.getSnapshot().tabs).toEqual([
      'notes/a.md',
      'notes/d.md',
      'notes/x/b.md',
      'notes/x/c.md',
    ])
  })
})
