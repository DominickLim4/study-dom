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
  readNote,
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
        groups: { p1: { tabs: ['notes/a.md', 'notes/b.md', 'notes/c.md'], active: 'notes/b.md' } },
        last: 'p1',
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

describe('groups of tabs', () => {
  function groupsOf(
    workspace: NotesWorkspace,
  ): Record<string, { tabs: string[]; active: string | null }> {
    const result: Record<string, { tabs: string[]; active: string | null }> = {}
    for (const [id, group] of workspace.getSnapshot().groups) {
      result[id] = { tabs: [...group.tabs], active: group.active }
    }
    return result
  }

  /** Every open note, with how many groups have it: always one (P2). */
  function expectOneGroupPerNote(workspace: NotesWorkspace): void {
    const all = [...workspace.getSnapshot().groups.values()].flatMap((group) => group.tabs)
    expect(new Set(all).size).toBe(all.length)
  }

  it('keeps one tab list per group, with the notes shared by path', async () => {
    const { fs, workspace } = await setup()
    for (const name of ['a', 'b', 'c']) await fs.write(`notes/${name}.md`, `${name}\n`)

    expect(workspace.openIn('p1', 'notes/a.md')).toEqual({ group: 'p1' })
    expect(workspace.openIn('p2', 'notes/b.md')).toEqual({ group: 'p2' })
    workspace.openIn('p2', 'notes/c.md')

    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: ['notes/a.md'], active: 'notes/a.md' },
      p2: { tabs: ['notes/b.md', 'notes/c.md'], active: 'notes/c.md' },
    })
    expect(workspace.group('p2').active).toBe('notes/c.md')
    expect(workspace.group('p9')).toEqual({ tabs: [], active: null })
    expect(workspace.groupOf('notes/b.md')).toBe('p2')
    expect(workspace.groupOf('notes/z.md')).toBeNull()
    expect(workspace.neighbor(1, 'p2')).toBe('notes/b.md')
    expect(workspace.getSnapshot().active).toBe('notes/c.md')
    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md', 'notes/b.md', 'notes/c.md'])
  })

  it('never puts a note in a second group: opening it elsewhere names its group (P2)', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    workspace.openIn('p1', 'notes/a.md')
    workspace.openIn('p2', null)

    expect(workspace.openIn('p2', 'notes/a.md')).toEqual({ group: 'p1' })
    workspace.addTab('notes/a.md', 'p2')
    workspace.show('notes/a.md', 'p2')

    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: ['notes/a.md'], active: 'notes/a.md' },
      p2: { tabs: [], active: null },
    })
  })

  it('moves a tab to another group with its buffer and unsaved text (P1, P2)', async () => {
    const { fs, workspace } = await setup()
    for (const name of ['a', 'b', 'c']) await fs.write(`notes/${name}.md`, `${name}\n`)
    workspace.openIn('p1', 'notes/a.md')
    workspace.openIn('p1', 'notes/b.md')
    workspace.openIn('p2', 'notes/c.md')
    const buffer = await bufferOf(workspace, 'notes/b.md')
    buffer.edit(docOf('B no meio da edição\n'))

    workspace.moveTab('notes/b.md', 'p2', 0)

    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: ['notes/a.md'], active: 'notes/a.md' },
      p2: { tabs: ['notes/b.md', 'notes/c.md'], active: 'notes/b.md' },
    })
    expect(await bufferOf(workspace, 'notes/b.md')).toBe(buffer)
    expect(buffer.getView().unsaved).toBe(true)
    workspace.moveTab('notes/b.md', 'p2', 1)
    expect(workspace.group('p2').tabs).toEqual(['notes/c.md', 'notes/b.md'])
    workspace.moveTab('notes/z.md', 'p1')
    workspace.moveTab('notes/a.md', 'p3')
    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: [], active: null },
      p2: { tabs: ['notes/c.md', 'notes/b.md'], active: 'notes/b.md' },
      p3: { tabs: ['notes/a.md'], active: 'notes/a.md' },
    })
    expectOneGroupPerNote(workspace)
  })

  it('closing a group saves its notes and moves the ones it could not save (P1)', async () => {
    const { fs, workspace } = await setup()
    for (const name of ['a', 'b', 'c', 'd']) await fs.write(`notes/${name}.md`, `${name}\n`)
    workspace.openIn('p1', 'notes/a.md')
    workspace.openIn('p2', 'notes/b.md')
    workspace.openIn('p2', 'notes/c.md')
    workspace.openIn('p2', 'notes/d.md')
    // b: edited, saves on close. c: edited while another page changed it, a conflict. d: clean.
    const b = await bufferOf(workspace, 'notes/b.md')
    const c = await bufferOf(workspace, 'notes/c.md')
    await bufferOf(workspace, 'notes/d.md')
    b.edit(docOf('B editada\n'))
    await fs.write('notes/c.md', 'C de outra aba\n')
    c.edit(docOf('C minha, não perca\n'))

    const result = await workspace.closeGroup('p2', 'p1')

    expect(result).toEqual({ moved: ['notes/c.md'] })
    expect((await fs.readText('notes/b.md')).text).toBe('B editada\n')
    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: ['notes/a.md', 'notes/c.md'], active: 'notes/a.md' },
    })
    // The same buffer, with the text that could not be saved, still open.
    expect(await bufferOf(workspace, 'notes/c.md')).toBe(c)
    expect(c.getView().unsaved).toBe(true)
    expect(workspace.getSnapshot().entries.has('notes/b.md')).toBe(false)
    expect(await workspace.closeGroup('p9', 'p1')).toEqual({ moved: [] })
    expect(await workspace.closeGroup('p1', 'p1')).toEqual({ moved: [] })
  })

  it('moves a note whose save fails instead of closing it (P1)', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')
    workspace.openIn('p1', 'notes/a.md')
    workspace.openIn('p2', 'notes/b.md')
    const buffer = await bufferOf(workspace, 'notes/b.md')
    await fs.remove('notes/b.md')
    buffer.edit(docOf('B que ficou sem arquivo\n'))

    expect(await workspace.closeGroup('p2', 'p1')).toEqual({ moved: ['notes/b.md'] })
    expect(workspace.group('p1').tabs).toEqual(['notes/a.md', 'notes/b.md'])
    expect(buffer.getView().unsaved).toBe(true)
  })

  it('folds groups without a view into another one, keeping every tab', async () => {
    const { fs, workspace } = await setup()
    for (const name of ['a', 'b', 'c']) await fs.write(`notes/${name}.md`, `${name}\n`)
    workspace.openIn('p1', 'notes/a.md')
    workspace.openIn('p2', 'notes/b.md')
    workspace.openIn('p3', 'notes/c.md')
    const b = await bufferOf(workspace, 'notes/b.md')

    workspace.retainGroups(['p3'], 'p3')

    expect(groupsOf(workspace)).toEqual({
      p3: { tabs: ['notes/c.md', 'notes/a.md', 'notes/b.md'], active: 'notes/c.md' },
    })
    expect(await bufferOf(workspace, 'notes/b.md')).toBe(b)
    workspace.retainGroups(['p3'], 'p3')
    expectOneGroupPerNote(workspace)
  })

  it('remembers the groups, and restores them with each note in one group only (P2)', async () => {
    const { platform, vaultId, page } = await setup()
    await platform.local.set(`note-tabs:${vaultId}`, {
      groups: {
        p1: { tabs: ['notes/a.md', 'notes/b.md', 7], active: 'notes/b.md' },
        p2: { tabs: ['notes/b.md', 'notes/c.md', '../fora.md'], active: 'notes/b.md' },
        'p3/../x': { tabs: ['notes/d.md'], active: null },
        p4: 'nada',
        p5: { tabs: 'notes/e.md' },
      },
      last: 'p2',
    })

    const workspace = await page()

    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: ['notes/a.md', 'notes/b.md'], active: 'notes/b.md' },
      p2: { tabs: ['notes/c.md'], active: null },
    })
    expect(workspace.getSnapshot().active).toBeNull()
    expectOneGroupPerNote(workspace)
  })

  it('reads the single list of tabs of earlier versions as the default group', async () => {
    const { platform, vaultId, page } = await setup()
    await platform.local.set(`note-tabs:${vaultId}`, { tabs: ['notes/a.md'], active: 'notes/a.md' })
    expect(groupsOf(await page())).toEqual({
      p1: { tabs: ['notes/a.md'], active: 'notes/a.md' },
    })
    await platform.local.set(`note-tabs:${vaultId}`, 'garbage')
    expect(groupsOf(await page())).toEqual({})
  })

  it('a renamed note keeps its group, and never ends up in two (P2)', async () => {
    const { fs, workspace } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')
    workspace.openIn('p1', 'notes/a.md')
    workspace.openIn('p2', 'notes/b.md')
    const a = await bufferOf(workspace, 'notes/a.md')

    await fs.rename('notes/a.md', 'notes/x/a.md')
    await a.retarget(await readNote(fs, 'notes/x/a.md'))

    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: ['notes/x/a.md'], active: 'notes/x/a.md' },
      p2: { tabs: ['notes/b.md'], active: 'notes/b.md' },
    })
    expectOneGroupPerNote(workspace)
  })

  it('follows a folder moved by this page in every group', async () => {
    const { fs, workspace } = await setup()
    for (const name of ['x/a', 'x/b', 'c']) await fs.write(`notes/${name}.md`, `${name}\n`)
    workspace.openIn('p1', 'notes/x/a.md')
    workspace.openIn('p2', 'notes/c.md')
    workspace.addTab('notes/x/b.md', 'p2')
    await bufferOf(workspace, 'notes/x/a.md')
    const release = workspace.hold('notes/x')
    await fs.rename('notes/x', 'arquivo/x')
    await workspace.relocate('notes/x', 'arquivo/x')
    release()

    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: ['arquivo/x/a.md'], active: 'arquivo/x/a.md' },
      p2: { tabs: ['notes/c.md', 'arquivo/x/b.md'], active: 'notes/c.md' },
    })
  })

  it('a delete closes tabs in every group, and undo puts each back in its group (P2)', async () => {
    const { fs, workspace } = await setup()
    for (const name of ['a', 'x/b', 'x/c', 'd']) await fs.write(`notes/${name}.md`, `${name}\n`)
    workspace.openIn('p1', 'notes/a.md')
    workspace.openIn('p1', 'notes/x/b.md')
    workspace.openIn('p2', 'notes/d.md')
    workspace.openIn('p2', 'notes/x/c.md')

    const { closed } = workspace.closeWithin('notes/x')

    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: ['notes/a.md'], active: 'notes/a.md' },
      p2: { tabs: ['notes/d.md'], active: 'notes/d.md' },
    })
    workspace.openIn('p1', 'notes/x/c.md')
    workspace.reopen(closed)
    expect(groupsOf(workspace)).toEqual({
      p1: { tabs: ['notes/a.md', 'notes/x/c.md', 'notes/x/b.md'], active: 'notes/x/c.md' },
      p2: { tabs: ['notes/d.md'], active: 'notes/d.md' },
    })
    expectOneGroupPerNote(workspace)
  })

  it('a recovered draft of a note open in a group stays in that group (P2)', async () => {
    const setupResult = await setup()
    await setupResult.fs.write('notes/a.md', 'A\n')
    await setupResult.fs.write('notes/b.md', 'B\n')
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
    doomed.openIn('p1', 'notes/a.md')
    doomed.openIn('p2', 'notes/b.md')
    ;(await bufferOf(doomed, 'notes/b.md')).edit(docOf('B que ia se perder\n'))
    doomed.dispose()
    await recoveryPage.close()

    const next = await setupResult.page()

    expect(groupsOf(next)).toEqual({
      p1: { tabs: ['notes/a.md'], active: 'notes/a.md' },
      p2: { tabs: ['notes/b.md'], active: 'notes/b.md' },
    })
    expect((await setupResult.fs.readText('notes/b.md')).text).toBe('B que ia se perder\n')
    expectOneGroupPerNote(next)
  })
})

describe('a note written outside the tabs (a lesson on its course screen, L7)', () => {
  it('opens the buffer without a tab, registers it, and saves and closes it on release', async () => {
    const { fs, workspace, pending } = await setup()
    await fs.write('courses/c/01.md', 'Aula\n')
    const owner = {}

    const release = workspace.attach('courses/c/01.md', owner)
    const buffer = await bufferOf(workspace, 'courses/c/01.md')
    expect(workspace.getSnapshot().tabs).toEqual([])
    expect(workspace.writerOf('courses/c/01.md')).toBe(owner)
    expect(pending.has('courses/c/01.md')).toBe(true)
    buffer.edit(docOf('Aula escrita\n'))

    expect(await release()).toBe(true)

    expect((await fs.readText('courses/c/01.md')).text).toBe('Aula escrita\n')
    expect(workspace.getSnapshot().entries.has('courses/c/01.md')).toBe(false)
    expect(workspace.writerOf('courses/c/01.md')).toBeNull()
    expect(pending.has('courses/c/01.md')).toBe(false)
  })

  it('is saved when the page is hidden, like any open note', async () => {
    const { fs, workspace } = await setup()
    await fs.write('courses/c/01.md', 'Aula\n')
    workspace.attach('courses/c/01.md', {})
    const buffer = await bufferOf(workspace, 'courses/c/01.md')
    buffer.edit(docOf('Antes de esconder\n'))

    expect(await workspace.flushAll()).toBe(true)
    expect((await fs.readText('courses/c/01.md')).text).toBe('Antes de esconder\n')
  })

  it('keeps text it could not save: the note stays open in a tab, and says so', async () => {
    const { fs, workspace, notices } = await setup()
    await fs.write('courses/c/01.md', 'Aula\n')
    const release = workspace.attach('courses/c/01.md', {})
    const buffer = await bufferOf(workspace, 'courses/c/01.md')
    await fs.write('courses/c/01.md', 'Aula de outra aba\n')
    buffer.edit(docOf('Aula minha, não perca\n'))

    expect(await release()).toBe(false)

    expect(workspace.getSnapshot().tabs).toEqual(['courses/c/01.md'])
    expect(await bufferOf(workspace, 'courses/c/01.md')).toBe(buffer)
    expect(buffer.getView().unsaved).toBe(true)
    expect(notices).toContainEqual({ kind: 'kept', path: 'courses/c/01.md' })
    expect((await fs.readText('courses/c/01.md')).text).toBe('Aula de outra aba\n')
  })

  it('leaves the buffer to a tab opened on it meanwhile, and to a second writer', async () => {
    const { fs, workspace } = await setup()
    await fs.write('courses/c/01.md', 'Aula\n')
    const first = {}
    const second = {}
    const releaseFirst = workspace.attach('courses/c/01.md', first)
    const releaseSecond = workspace.attach('courses/c/01.md', second)
    const buffer = await bufferOf(workspace, 'courses/c/01.md')
    // One writer at a time: two editors on one buffer would each keep their own text.
    expect(workspace.writerOf('courses/c/01.md')).toBe(first)

    expect(await releaseFirst()).toBe(true)
    expect(workspace.writerOf('courses/c/01.md')).toBe(second)
    expect(await bufferOf(workspace, 'courses/c/01.md')).toBe(buffer)

    // "Abrir no editor de notas": the tab takes the same buffer; releasing does not close it.
    workspace.show('courses/c/01.md')
    buffer.edit(docOf('Na aba\n'))
    expect(await releaseSecond()).toBe(true)
    expect(await bufferOf(workspace, 'courses/c/01.md')).toBe(buffer)
    expect(workspace.getSnapshot().tabs).toEqual(['courses/c/01.md'])
    expect((await fs.readText('courses/c/01.md')).text).toBe('Na aba\n')
  })

  it('releases once, whatever the caller does twice', async () => {
    const { fs, workspace } = await setup()
    await fs.write('courses/c/01.md', 'Aula\n')
    const release = workspace.attach('courses/c/01.md', {})
    const other = workspace.attach('courses/c/01.md', {})
    await bufferOf(workspace, 'courses/c/01.md')
    await release()
    await release()
    expect(workspace.getSnapshot().entries.has('courses/c/01.md')).toBe(true)
    await other()
    expect(workspace.getSnapshot().entries.has('courses/c/01.md')).toBe(false)
  })
})
