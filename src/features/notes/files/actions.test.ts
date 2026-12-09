import { getSchema, type JSONContent } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform, createMemoryRecoveryDevice } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import {
  addTreeSection,
  createVault,
  listTrash,
  placeTreeFolder,
  readNotesTreeLayout,
  type RenameResult,
} from '@/vault'
import { keepPreviousVersion } from '@/vault/trash'
import type { NoteBuffer } from '@/features/notes/buffer/note-buffer'
import { parseMarkdown } from '@/features/notes/markdown/codec'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import {
  createNotesWorkspace,
  type NotesWorkspace,
  type WorkspaceNotice,
} from '@/features/notes/workspace/workspace'
import { createFileActions, relocationFeedback, type Feedback } from './actions'
import { checkName, editableName } from './names'

const schema = getSchema(noteSchemaExtensions())
const now = new Date('2026-12-01T22:10:03.120Z')

function docOf(body: string): JSONContent {
  return schema.nodeFromJSON(parseMarkdown(body)).toJSON() as JSONContent
}

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const run of cleanup.splice(0)) run()
})

async function setup(options: { refuseFlush?: boolean } = {}) {
  const device = createMemoryRecoveryDevice()
  const platform = createMemoryPlatform({ recoveryDevice: device })
  const fs = await platform.restoreVault()
  if (fs === null) throw new Error('memory platform always has a vault')
  const vault = await createVault(fs, now)
  const pending = new Map<VaultPath, () => Promise<boolean>>()
  const notices: WorkspaceNotice[] = []
  const page = device.openPage()
  const workspace: NotesWorkspace = createNotesWorkspace({
    vaultId: vault.info.vaultId,
    fs,
    local: platform.local,
    recovery: page.recovery(vault.info.vaultId),
    index: () => null,
    subscribeIndex: () => () => undefined,
    registerPendingWrite: (path, flush) => {
      pending.set(path, flush)
      return () => {
        if (pending.get(path) === flush) pending.delete(path)
      }
    },
    now: () => now,
    followWaitMs: 50,
  })
  workspace.onNotice((notice) => notices.push(notice))
  cleanup.push(() => {
    workspace.dispose()
  })
  await workspace.start()
  const reports: Feedback[] = []
  const opened: VaultPath[] = []
  const followed: [VaultPath, VaultPath][] = []
  const removed: VaultPath[] = []
  let shown: VaultPath | null = null
  const flushPending = async (path?: VaultPath) => {
    if (options.refuseFlush === true) return false
    const chosen = [...pending].filter(([key]) => path === undefined || key === path)
    const results = await Promise.all(chosen.map(([, flush]) => flush()))
    return results.every(Boolean)
  }
  const actions = createFileActions({
    fs,
    flushPending,
    workspace: () => Promise.resolve(workspace),
    report: (feedback) => reports.push(feedback),
    open: (path) => {
      opened.push(path)
      shown = path
    },
    isShown: (path) => path === shown,
    relocated: (from, to) => followed.push([from, to]),
    removed: (path) => removed.push(path),
    now: () => now,
  })
  const show = (path: VaultPath) => {
    shown = path
    workspace.show(path)
  }
  return { fs, workspace, actions, reports, opened, notices, show, followed, removed }
}

async function bufferOf(workspace: NotesWorkspace, path: VaultPath): Promise<NoteBuffer> {
  return vi.waitFor(() => {
    const entry = workspace.getSnapshot().entries.get(path)
    if (entry?.kind !== 'ready') throw new Error(`not loaded: ${entry?.kind ?? 'none'}`)
    return entry.buffer
  })
}

describe('checkName', () => {
  it('shows the file name the vault will write and refuses names that give nothing', () => {
    expect(checkName('note', 'Grafos')).toEqual({ ok: true, fileName: 'Grafos.md', changed: false })
    expect(checkName('note', '  Grafos.md ')).toEqual({
      ok: true,
      fileName: 'Grafos.md',
      changed: false,
    })
    expect(checkName('note', 'C# básico')).toEqual({
      ok: true,
      fileName: 'C básico.md',
      changed: true,
    })
    expect(checkName('note', 'a:b [x]^y')).toEqual({
      ok: true,
      fileName: 'a b x y.md',
      changed: true,
    })
    expect(checkName('note', '#[]^')).toEqual({ ok: false, reason: 'unusable' })
    expect(checkName('note', '   ')).toEqual({ ok: false, reason: 'empty' })
    expect(checkName('dir', 'estruturas/árvores')).toEqual({
      ok: true,
      fileName: 'estruturas árvores',
      changed: true,
    })
    expect(checkName('dir', '???')).toEqual({ ok: false, reason: 'unusable' })
    expect(checkName('file', 'diagrama.png')).toEqual({
      ok: true,
      fileName: 'diagrama.png',
      changed: false,
    })
  })
})

describe('editableName', () => {
  it('starts a note rename without its extension and a file rename with it', () => {
    expect(editableName('note', 'Grafos.md')).toBe('Grafos')
    expect(editableName('file', 'foto.png')).toBe('foto.png')
    expect(editableName('dir', 'pasta.md')).toBe('pasta.md')
  })
})

describe('relocationFeedback', () => {
  it('counts the links and the notes they were in', () => {
    const result: RenameResult = {
      updatedLinks: [
        { path: 'notes/a.md', count: 2 },
        { path: 'notes/b.md', count: 1 },
      ],
      skipped: [],
    }
    const feedback = relocationFeedback(
      'note',
      { from: 'notes/Grafos.md', to: 'notes/Árvores.md', result },
      'rename',
    )
    expect(feedback).toEqual({
      message: '“Grafos” agora se chama “Árvores”. 3 links atualizados em 2 notas.',
      tone: 'positive',
    })
  })

  it('says how many notes were skipped and lists each with its reason', () => {
    const result: RenameResult = {
      updatedLinks: [{ path: 'notes/a.md', count: 1 }],
      skipped: [
        { path: 'notes/b.md', reason: 'changed' },
        { path: 'notes/c.md', reason: 'unreadable' },
      ],
    }
    const feedback = relocationFeedback('dir', { from: 'notes/x', to: 'arquivo/x', result }, 'move')
    expect(feedback.tone).toBe('negative')
    expect(feedback.message).toBe(
      '“x” foi para “arquivo”. 1 link atualizado em 1 nota. 2 notas não foram atualizadas; veja os detalhes.',
    )
    expect(feedback.details?.items).toEqual([
      'notes/b.md: mudou durante a renomeação; os links nela ainda apontam para o nome antigo',
      'notes/c.md: não pôde ser lida',
    ])
  })

  it('says when no link had to change', () => {
    const feedback = relocationFeedback(
      'note',
      { from: 'a.md', to: 'b.md', result: { updatedLinks: [], skipped: [] } },
      'rename',
    )
    expect(feedback.message).toBe('“a” agora se chama “b”. Nenhum link precisou mudar.')
  })
})

describe('renaming and moving', () => {
  it('renames a note, rewrites the links to it and the open tab follows', async () => {
    const { fs, workspace, actions, reports, notices, show } = await setup()
    await fs.write('notes/Grafos.md', 'Vértices.\n')
    await fs.write('notes/Origem.md', 'Ver [[Grafos]] e [[Grafos|o outro]].\n')
    show('notes/Grafos.md')
    const buffer = await bufferOf(workspace, 'notes/Grafos.md')

    const outcome = await actions.rename('notes/Grafos.md', 'note', 'Teoria dos grafos')

    expect(outcome).toMatchObject({ ok: true, to: 'notes/Teoria dos grafos.md' })
    expect((await fs.readText('notes/Origem.md')).text).toBe(
      'Ver [[Teoria dos grafos]] e [[Teoria dos grafos|o outro]].\n',
    )
    expect(reports.at(-1)?.message).toBe(
      '“Grafos” agora se chama “Teoria dos grafos”. 2 links atualizados em 1 nota.',
    )
    expect(workspace.getSnapshot().tabs).toEqual(['notes/Teoria dos grafos.md'])
    expect(workspace.getSnapshot().active).toBe('notes/Teoria dos grafos.md')
    expect(buffer.path).toBe('notes/Teoria dos grafos.md')
    expect(buffer.getView().status.kind).toBe('saved')
    expect(notices).toContainEqual({
      kind: 'moved',
      from: 'notes/Grafos.md',
      to: 'notes/Teoria dos grafos.md',
    })
    // No notice says the note vanished: the tab followed this page's own rename.
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(notices.some((notice) => notice.kind === 'closed-gone')).toBe(false)
    expect(buffer.getView().status.kind).toBe('saved')
  })

  it('saves unsaved text before renaming, so nothing typed is lost', async () => {
    const { fs, workspace, actions, show } = await setup()
    await fs.write('notes/Rascunho.md', 'Começo.\n')
    show('notes/Rascunho.md')
    const buffer = await bufferOf(workspace, 'notes/Rascunho.md')
    buffer.edit(docOf('Começo. E o resto digitado agora.\n'))

    await actions.rename('notes/Rascunho.md', 'note', 'Revisão')

    expect((await fs.readText('notes/Revisão.md')).text).toBe('Começo. E o resto digitado agora.\n')
    expect(await fs.stat('notes/Rascunho.md')).toBeNull()
    expect(buffer.getView().unsaved).toBe(false)
  })

  it('refuses to rename a note whose text could not be saved, and changes nothing', async () => {
    const { fs, actions, reports } = await setup({ refuseFlush: true })
    await fs.write('notes/a.md', 'A\n')

    const outcome = await actions.rename('notes/a.md', 'note', 'b')

    expect(outcome).toEqual({ ok: false, reason: 'unsaved' })
    expect(await fs.stat('notes/a.md')).not.toBeNull()
    expect(reports.at(-1)?.tone).toBe('negative')
  })

  it('refuses a name already taken and a name with nothing usable', async () => {
    const { fs, actions, reports } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')

    expect(await actions.rename('notes/a.md', 'note', 'B')).toEqual({
      ok: false,
      reason: 'exists',
    })
    expect(reports.at(-1)?.message).toBe('Já existe “B.md” nesse lugar. Escolha outro nome.')
    expect(await actions.rename('notes/a.md', 'note', '[[]]')).toEqual({
      ok: false,
      reason: 'unusable',
    })
    expect((await fs.readText('notes/a.md')).text).toBe('A\n')
  })

  it('moves a folder with an open note inside; the tab follows and links keep pointing', async () => {
    const { fs, workspace, actions, show } = await setup()
    await fs.write('notes/estruturas/Heaps.md', 'Heap.\n')
    await fs.write('notes/Índice.md', '[[notes/estruturas/Heaps]]\n')
    show('notes/estruturas/Heaps.md')
    await bufferOf(workspace, 'notes/estruturas/Heaps.md')

    const outcome = await actions.move('notes/estruturas', 'dir', 'arquivo')

    expect(outcome).toMatchObject({ ok: true, to: 'arquivo/estruturas' })
    expect(workspace.getSnapshot().tabs).toEqual(['arquivo/estruturas/Heaps.md'])
    expect((await fs.readText('notes/Índice.md')).text).toBe('[[arquivo/estruturas/Heaps]]\n')
  })

  it('does not move a folder into itself', async () => {
    const { fs, actions } = await setup()
    await fs.write('notes/a/x.md', 'x\n')

    expect(await actions.move('notes/a', 'dir', 'notes/a/b')).toEqual({
      ok: false,
      reason: 'into-itself',
    })
    expect(await fs.stat('notes/a/x.md')).not.toBeNull()
  })

  it('renames a tab that was restored but never loaded', async () => {
    const { fs, workspace, actions } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')
    workspace.addTab('notes/a.md')

    await actions.rename('notes/a.md', 'note', 'c')

    expect(workspace.getSnapshot().tabs).toEqual(['notes/c.md'])
  })
})

describe('deleting', () => {
  it('moves a note to the trash, closes its tab, and undo brings both back', async () => {
    const { fs, workspace, actions, reports, opened, show } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')
    show('notes/a.md')
    show('notes/b.md')
    const buffer = await bufferOf(workspace, 'notes/b.md')
    buffer.edit(docOf('B com texto novo\n'))

    const outcome = await actions.trash('notes/b.md', 'note')

    expect(outcome.ok).toBe(true)
    expect(await fs.stat('notes/b.md')).toBeNull()
    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md'])
    expect(workspace.getSnapshot().active).toBe('notes/a.md')
    const [item] = await listTrash(fs)
    expect(item?.originalPath).toBe('notes/b.md')
    const report = reports.at(-1)
    expect(report?.message).toBe('“b” foi para a lixeira.')
    expect(report?.action?.label).toBe('Desfazer')

    if (!outcome.ok) throw new Error('trash failed')
    const undone = await actions.undoTrash(outcome)

    expect(undone).toEqual({ ok: true, restored: 'notes/b.md' })
    expect((await fs.readText('notes/b.md')).text).toBe('B com texto novo\n')
    expect(workspace.getSnapshot().tabs).toEqual(['notes/a.md', 'notes/b.md'])
    expect(opened.at(-1)).toBe('notes/b.md')
    expect(await listTrash(fs)).toEqual([])
  })

  it('deletes a folder with open notes and restores it under another name if taken', async () => {
    const { fs, workspace, actions, show } = await setup()
    await fs.write('notes/x/a.md', 'A\n')
    show('notes/x/a.md')
    await bufferOf(workspace, 'notes/x/a.md')

    const outcome = await actions.trash('notes/x', 'dir')
    if (!outcome.ok) throw new Error('trash failed')
    expect(workspace.getSnapshot().tabs).toEqual([])
    await fs.write('notes/x/novo.md', 'ocupando\n')

    const undone = await actions.undoTrash(outcome)

    expect(undone).toEqual({ ok: true, restored: 'notes/x 2' })
    expect(workspace.getSnapshot().tabs).toEqual(['notes/x 2/a.md'])
  })

  it('names a folder by the label it is given, and refuses while text inside is unsaved', async () => {
    const refusing = await setup({ refuseFlush: true })
    await refusing.fs.write('courses/grafos/course.md', 'curso\n')

    const refused = await refusing.actions.trash('courses/grafos', 'dir', { label: 'Grafos' })

    expect(refused).toEqual({ ok: false, reason: 'unsaved' })
    expect(await refusing.fs.stat('courses/grafos/course.md')).not.toBeNull()
    expect(refusing.reports.at(-1)?.message).toMatch(/^“Grafos” tem texto que não pôde ser salvo/u)

    const { fs, actions, reports, removed } = await setup()
    await fs.write('courses/grafos/course.md', 'curso\n')
    const outcome = await actions.trash('courses/grafos', 'dir', { label: 'Grafos' })
    expect(outcome.ok).toBe(true)
    expect(reports.at(-1)?.message).toBe('“Grafos” foi para a lixeira.')
    expect(removed).toEqual(['courses/grafos'])
  })

  it('restores and empties from the trash screen', async () => {
    const { fs, actions, reports } = await setup()
    await fs.write('notes/a.md', 'A\n')
    await fs.write('notes/b.md', 'B\n')
    await actions.trash('notes/a.md', 'note')
    await actions.trash('notes/b.md', 'note')
    const items = await listTrash(fs)

    const restoredA = items.find((item) => item.originalPath === 'notes/a.md')
    if (restoredA === undefined) throw new Error('missing item')
    expect(await actions.restore(restoredA)).toEqual({ ok: true, restored: 'notes/a.md' })
    expect(await actions.emptyTrash()).toEqual({ ok: true })

    expect(await listTrash(fs)).toEqual([])
    expect(await fs.stat('notes/a.md')).not.toBeNull()
    expect(await fs.stat('notes/b.md')).toBeNull()
    expect(reports.at(-1)?.message).toBe('Lixeira esvaziada.')
  })

  it('says a previous version comes back beside the current file, and a deletion as before', async () => {
    const { fs, actions, reports } = await setup()
    await fs.write('notes/Aula.md', 'atual\n')
    await fs.write('notes/Solta.md', 'solta\n')
    await keepPreviousVersion(fs, 'notes/Aula.md', 'antes\n', now)
    await actions.trash('notes/Solta.md', 'note')
    const items = await listTrash(fs)
    const version = items.find((item) => item.replaced === true)
    const deleted = items.find((item) => item.replaced === undefined)
    if (version === undefined || deleted === undefined) throw new Error('missing item')

    expect(await actions.restore(version)).toEqual({ ok: true, restored: 'notes/Aula 2.md' })
    expect(reports.at(-1)?.message).toBe(
      'A versão anterior de “Aula” voltou como notes/Aula 2.md, ao lado da atual.',
    )
    expect((await fs.readText('notes/Aula.md')).text).toBe('atual\n')
    expect(await actions.restore(deleted)).toEqual({ ok: true, restored: 'notes/Solta.md' })
    expect(reports.at(-1)?.message).toBe('“Solta” voltou da lixeira.')
  })

  it('puts a previous version back in its place when the current file is gone', async () => {
    const { fs, actions, reports } = await setup()
    await fs.write('notes/Aula.md', 'atual\n')
    await keepPreviousVersion(fs, 'notes/Aula.md', 'antes\n', now)
    await fs.remove('notes/Aula.md')
    const [version] = await listTrash(fs)
    if (version === undefined) throw new Error('missing item')

    expect(await actions.restore(version)).toEqual({ ok: true, restored: 'notes/Aula.md' })
    expect(reports.at(-1)?.message).toBe('A versão anterior de “Aula” voltou para notes/Aula.md.')
  })
})

async function seedTwo(fs: VaultFS): Promise<void> {
  await fs.write('notes/Cálculo/a.md', 'A')
  await fs.write('notes/Física/b.md', 'B')
}

describe('the separators of the tree follow top-level folders', () => {
  it('keeps a renamed folder in its separator, at its place', async () => {
    const { fs, actions } = await setup()
    await seedTwo(fs)
    const { id } = await addTreeSection(fs, 'Faculdade')
    await placeTreeFolder(fs, 'notes/Cálculo', id)
    await placeTreeFolder(fs, 'notes/Física', id)

    await actions.rename('notes/Cálculo', 'dir', 'Cálculo I')

    expect((await readNotesTreeLayout(fs)).sections[0]?.folders).toEqual([
      'notes/Cálculo I',
      'notes/Física',
    ])
  })

  it('takes a folder moved deeper out of its separator', async () => {
    const { fs, actions } = await setup()
    await seedTwo(fs)
    const { id } = await addTreeSection(fs, 'Faculdade')
    await placeTreeFolder(fs, 'notes/Cálculo', id)

    await actions.move('notes/Cálculo', 'dir', 'notes/Física')

    expect((await readNotesTreeLayout(fs)).sections[0]?.folders).toEqual([])
  })

  it('puts a folder brought back from the trash in its separator again', async () => {
    const { fs, actions } = await setup()
    await seedTwo(fs)
    const { id } = await addTreeSection(fs, 'Faculdade')
    await placeTreeFolder(fs, 'notes/Física', id)
    await placeTreeFolder(fs, 'notes/Cálculo', id)

    const outcome = await actions.trash('notes/Física', 'dir')
    if (!outcome.ok) throw new Error('trash failed')
    expect((await readNotesTreeLayout(fs)).sections[0]?.folders).toEqual(['notes/Cálculo'])
    await actions.undoTrash(outcome)

    expect((await readNotesTreeLayout(fs)).sections[0]?.folders).toEqual([
      'notes/Física',
      'notes/Cálculo',
    ])
  })

  it('puts a folder restored from the Trash screen in its separator again, at its place', async () => {
    const { fs, actions } = await setup()
    await seedTwo(fs)
    const { id } = await addTreeSection(fs, 'Faculdade')
    await placeTreeFolder(fs, 'notes/Física', id)
    await placeTreeFolder(fs, 'notes/Cálculo', id)

    const outcome = await actions.trash('notes/Física', 'dir')
    if (!outcome.ok) throw new Error('trash failed')
    // Later, from the Trash screen: what it lists is all it has.
    const [item] = await listTrash(fs)
    if (item === undefined) throw new Error('nothing in the trash')
    await actions.restore(item)

    expect((await readNotesTreeLayout(fs)).sections[0]?.folders).toEqual([
      'notes/Física',
      'notes/Cálculo',
    ])
  })
})

describe('marking notes and dressing folders', () => {
  it('marks a note on its own frontmatter line and says so', async () => {
    const { fs, actions, reports } = await setup()
    const lines = (...parts: string[]) => parts.map((part) => `${part}\n`).join('')
    await fs.write('notes/Limites.md', lines('---', 'id: x', 'tags: [a]', '---', '# Limites'))

    const outcome = await actions.mark('notes/Limites.md', { importance: 'alta', pinned: true })

    expect(outcome).toEqual({ ok: true })
    const written = (await fs.readText('notes/Limites.md')).text
    expect(written).toBe(
      lines('---', 'id: x', 'tags: [a]', 'marker: ["fixada","alta"]', '---', '# Limites'),
    )
    expect(reports.at(-1)).toEqual({
      message: '“Limites”: fixada, importância alta.',
      tone: 'positive',
    })
  })

  it('says why a marker could not be written', async () => {
    const { fs, actions, reports } = await setup()
    const old = ['---', 'marker:', '  - alta', '---', 'Texto', ''].join('\n')
    await fs.write('notes/Velha.md', old)

    const outcome = await actions.mark('notes/Velha.md', { importance: 'baixa', pinned: false })

    expect(outcome).toEqual({ ok: false, reason: 'refused' })
    expect(reports.at(-1)?.tone).toBe('negative')
    expect((await fs.readText('notes/Velha.md')).text).toBe(old)
  })

  it('gives a folder an icon and a colour, in its own file', async () => {
    const { fs, actions, reports } = await setup()
    await fs.write('notes/Cálculo/a.md', 'A')

    const outcome = await actions.dress('notes/Cálculo', { icon: 'sigma', color: 'teal' })

    expect(outcome).toEqual({ ok: true })
    expect(JSON.parse((await fs.readText('notes/Cálculo/.folder.json')).text)).toEqual({
      icon: 'sigma',
      color: 'teal',
    })
    expect(reports.at(-1)).toEqual({
      message: 'A pasta “Cálculo” mudou de ícone e cor.',
      tone: 'positive',
    })
  })
})

describe('creating', () => {
  it('creates notes and folders and opens the daily note once', async () => {
    const { fs, actions, opened } = await setup()

    expect(await actions.createNote('notes/estruturas', 'C# básico')).toEqual({
      ok: true,
      path: 'notes/estruturas/C básico.md',
    })
    expect(await actions.createFolder('notes', 'Árvores')).toEqual({
      ok: true,
      path: 'notes/Árvores',
    })
    expect(await actions.createFolder('notes', 'Árvores')).toEqual({
      ok: false,
      reason: 'exists',
    })
    const first = await actions.openDaily()
    await fs.write('daily/2026-12-01.md', '---\nid: x\n---\nJá escrevi hoje.\n')
    const second = await actions.openDaily()

    expect(first).toEqual(second)
    expect((await fs.readText('daily/2026-12-01.md')).text).toContain('Já escrevi hoje.')
    expect(opened).toEqual([
      'notes/estruturas/C básico.md',
      'daily/2026-12-01.md',
      'daily/2026-12-01.md',
    ])
  })
})

describe('what is said and refused', () => {
  it('reports a rename to the same name and a move to the same folder without touching files', async () => {
    const { fs, actions, reports, followed } = await setup()
    await fs.write('notes/a.md', 'A\n')
    const before = await fs.stat('notes/a.md')

    expect(await actions.rename('notes/a.md', 'note', ' a ')).toEqual({
      ok: true,
      from: 'notes/a.md',
      to: 'notes/a.md',
      result: null,
    })
    expect(reports.at(-1)?.message).toBe('O nome continua o mesmo.')
    expect(await actions.move('notes/a.md', 'note', 'notes')).toMatchObject({
      ok: true,
      result: null,
    })
    expect(reports.at(-1)?.message).toBe('“a” já está nessa pasta.')
    expect(await fs.stat('notes/a.md')).toEqual(before)
    expect(followed).toEqual([])
  })

  it('says what went wrong: gone, unusable names, empty names, unsaved text', async () => {
    const { fs, actions, reports } = await setup()
    expect(await actions.rename('notes/sumiu.md', 'note', 'outro')).toEqual({
      ok: false,
      reason: 'not-found',
    })
    expect(reports.at(-1)?.message).toBe('“outro” não existe mais; a lista vai se atualizar.')
    expect(await actions.createNote('notes', '#^[]')).toEqual({ ok: false, reason: 'unusable' })
    expect(await actions.createFolder('notes', '   ')).toEqual({ ok: false, reason: 'empty' })
    expect(reports.at(-1)?.message).toBe('Escreva um nome.')
    expect(await fs.list('notes').catch(() => [])).toEqual([])

    const refusing = await setup({ refuseFlush: true })
    await refusing.fs.write('notes/b.md', 'B\n')
    expect(await refusing.actions.trash('notes/b.md', 'note')).toEqual({
      ok: false,
      reason: 'unsaved',
    })
    expect(await refusing.fs.stat('notes/b.md')).not.toBeNull()
  })

  it('tells the screens what moved and what was deleted', async () => {
    const { fs, actions, followed, removed } = await setup()
    await fs.write('attachments/foto.png', new Uint8Array([1, 2, 3]))

    await actions.rename('attachments/foto.png', 'file', 'diagrama.png')
    await actions.trash('attachments/diagrama.png', 'file')

    expect(followed).toEqual([['attachments/foto.png', 'attachments/diagrama.png']])
    expect(removed).toEqual(['attachments/diagrama.png'])
  })

  it('refuses to restore an item that is no longer in the trash', async () => {
    const { fs, actions } = await setup()
    await fs.write('notes/a.md', 'A\n')
    const trashed = await actions.trash('notes/a.md', 'note')
    if (!trashed.ok) throw new Error('trash failed')
    await actions.emptyTrash()

    expect(await actions.restore(trashed.item)).toEqual({ ok: false, reason: 'not-found' })
  })

  it('passes requests to whoever listens, until they stop', async () => {
    const { actions } = await setup()
    const heard: string[] = []
    const stop = actions.onRequest((request) => heard.push(request.type))

    actions.request({ type: 'rename', path: 'notes/a.md' })
    stop()
    actions.request({ type: 'move', path: 'notes/a.md', kind: 'note' })

    expect(heard).toEqual(['rename'])
  })

  it('runs one operation at a time, in order', async () => {
    const { fs, actions } = await setup()
    await fs.write('notes/a.md', 'A\n')

    const [first, second] = await Promise.all([
      actions.rename('notes/a.md', 'note', 'b'),
      actions.rename('notes/b.md', 'note', 'c'),
    ])

    expect(first).toMatchObject({ ok: true, to: 'notes/b.md' })
    expect(second).toMatchObject({ ok: true, to: 'notes/c.md' })
    expect(await fs.stat('notes/c.md')).not.toBeNull()
  })
})
