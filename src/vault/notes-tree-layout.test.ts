import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { expectUntouched, withHooks } from '@/vault/testing/fs-helpers'
import {
  NOTES_TREE_LIMITS,
  addTreeSection,
  groupTopFolders,
  isNotesTreeError,
  notesTreeLayoutOf,
  orderTreeFolders,
  orderTreeSections,
  placeTreeFolder,
  readNotesTreeLayout,
  removeTreeSection,
  renameTreeSection,
  treeFolderMoved,
  treeFolderPlacement,
  type NotesTreeLayout,
} from './notes-tree-layout'
import { SETTINGS_PATH } from './settings'

async function withSettings(value: unknown): Promise<VaultFS> {
  const fs = createMemoryVaultFS()
  await fs.write(SETTINGS_PATH, typeof value === 'string' ? value : JSON.stringify(value))
  return fs
}

async function settingsOf(fs: VaultFS): Promise<Record<string, unknown>> {
  return JSON.parse((await fs.readText(SETTINGS_PATH)).text) as Record<string, unknown>
}

async function refusal(promise: Promise<unknown>): Promise<string | null> {
  const error = await promise.catch((caught: unknown) => caught)
  return isNotesTreeError(error) ? error.code : null
}

const A = 'notes/Cálculo'
const B = 'notes/Física'
const C = 'notes/Pessoal'
const D = 'notes/Trabalho'

describe('notes tree layout: reading', () => {
  it('is empty when the settings have none, or are unreadable', async () => {
    expect(await readNotesTreeLayout(createMemoryVaultFS())).toEqual({
      sections: [],
      loose: [],
      unreadable: false,
    })
    expect(await readNotesTreeLayout(await withSettings('{ cortado'))).toEqual({
      sections: [],
      loose: [],
      unreadable: true,
    })
  })

  it('reads sections and loose order, skipping what is not one, each folder once', () => {
    const layout = notesTreeLayoutOf({
      notesTree: {
        sections: [
          { id: 's1', name: 'Faculdade', folders: [A, B, 42, '', '.studydom/log', 'a/../b'] },
          { id: 's2', name: '  Trabalho  ', folders: [D, A] },
          { id: 's1', name: 'Repetida', folders: [] },
          { name: 'Sem id', folders: [] },
          'texto',
        ],
        loose: [C, B],
      },
    })
    expect(layout).toEqual({
      sections: [
        { id: 's1', name: 'Faculdade', folders: [A, B] },
        { id: 's2', name: 'Trabalho', folders: [D] },
      ],
      loose: [C],
    })
  })
})

describe('notes tree layout: grouping the top-level folders', () => {
  const layout: NotesTreeLayout = {
    sections: [
      { id: 's1', name: 'Faculdade', folders: [B, A, 'notes/Sumiu'] },
      { id: 's2', name: 'Trabalho', folders: [] },
    ],
    loose: [D],
  }

  it('puts each folder in its section, in the manual order; missing folders are skipped', () => {
    const items = [A, B, C, D, 'notes/Nova'].map((path) => ({ path }))
    const grouped = groupTopFolders(items, (item) => item.path, layout)
    expect(grouped.sections).toEqual([
      { id: 's1', name: 'Faculdade', items: [{ path: B }, { path: A }] },
      // An empty separator still shows.
      { id: 's2', name: 'Trabalho', items: [] },
    ])
    // Loose: the manual order first, then new folders in the order given.
    expect(grouped.loose.map((item) => item.path)).toEqual([D, C, 'notes/Nova'])
  })

  it('matches folders without case, as the vault does', () => {
    const grouped = groupTopFolders(['notes/CÁLCULO'], (path) => path, layout)
    expect(grouped.sections[0]?.items).toEqual(['notes/CÁLCULO'])
  })

  it('with no layout, everything is loose in the order given', () => {
    const grouped = groupTopFolders([B, A], (path) => path, { sections: [], loose: [] })
    expect(grouped).toEqual({ sections: [], loose: [B, A] })
  })
})

describe('notes tree layout: changing it', () => {
  it('adds, renames, orders and removes sections, keeping every other key', async () => {
    const fs = await withSettings({ review: { newPerDay: 5 }, notesTree: { extra: true } })
    const first = await addTreeSection(fs, '  Faculdade ')
    const second = await addTreeSection(fs, 'Trabalho')
    expect(first.layout.sections.map((section) => section.name)).toEqual(['Faculdade'])
    expect(second.layout.sections.map((section) => section.id)).toEqual([first.id, second.id])
    await renameTreeSection(fs, first.id, 'Universidade')
    await orderTreeSections(fs, [second.id, first.id])
    let read = await readNotesTreeLayout(fs)
    expect(read.sections.map((section) => section.name)).toEqual(['Trabalho', 'Universidade'])
    await placeTreeFolder(fs, A, first.id)
    await removeTreeSection(fs, first.id)
    read = await readNotesTreeLayout(fs)
    // The folders of a removed section become loose; nothing else is lost.
    expect(read.sections.map((section) => section.id)).toEqual([second.id])
    expect(read.loose).toEqual([A])
    const settings = await settingsOf(fs)
    expect(settings['review']).toEqual({ newPerDay: 5 })
    expect(settings['notesTree']).toMatchObject({ extra: true })
  })

  it('refuses a bad or repeated name, an unknown section, and too many', async () => {
    const fs = createMemoryVaultFS()
    const { id } = await addTreeSection(fs, 'Faculdade')
    await expectUntouched(fs, async () => {
      expect(await refusal(addTreeSection(fs, '   '))).toBe('invalid')
      expect(await refusal(addTreeSection(fs, 'x'.repeat(NOTES_TREE_LIMITS.nameLength + 1)))).toBe(
        'invalid',
      )
      expect(await refusal(addTreeSection(fs, 'Linha\nquebrada'))).toBe('invalid')
      expect(await refusal(addTreeSection(fs, 'FACULDADE'))).toBe('duplicate')
      expect(await refusal(renameTreeSection(fs, 'nenhuma', 'X'))).toBe('not-found')
      expect(await refusal(placeTreeFolder(fs, A, 'nenhuma'))).toBe('not-found')
      expect(await refusal(placeTreeFolder(fs, '', id))).toBe('invalid')
    })
    // Renaming to its own name in another case is fine.
    await renameTreeSection(fs, id, 'faculdade')
    for (let count = 1; count < NOTES_TREE_LIMITS.sections; count++) {
      await addTreeSection(fs, `S${String(count)}`)
    }
    expect(await refusal(addTreeSection(fs, 'Uma a mais'))).toBe('full')
  })

  it('places a folder in a section or loose, at a position, taking it from where it was', async () => {
    const fs = createMemoryVaultFS()
    const { id } = await addTreeSection(fs, 'Faculdade')
    await placeTreeFolder(fs, A, id)
    await placeTreeFolder(fs, B, id, 0)
    await placeTreeFolder(fs, C, null)
    expect(await readNotesTreeLayout(fs)).toMatchObject({
      sections: [{ id, folders: [B, A] }],
      loose: [C],
    })
    await placeTreeFolder(fs, A, null, 0)
    expect(await readNotesTreeLayout(fs)).toMatchObject({
      sections: [{ id, folders: [B] }],
      loose: [A, C],
    })
  })

  it('orders the folders of a section as shown, keeping ones listed meanwhile elsewhere', async () => {
    const fs = createMemoryVaultFS()
    const { id } = await addTreeSection(fs, 'Faculdade')
    for (const folder of [A, B, C]) await placeTreeFolder(fs, folder, id)
    await orderTreeFolders(fs, id, [C, A])
    expect((await readNotesTreeLayout(fs)).sections[0]?.folders).toEqual([C, A, B])
    await orderTreeFolders(fs, null, [D])
    expect((await readNotesTreeLayout(fs)).loose).toEqual([D])
    // A folder given for one list leaves any other.
    await orderTreeFolders(fs, null, [B, D])
    expect(await readNotesTreeLayout(fs)).toMatchObject({
      sections: [{ folders: [C, A] }],
      loose: [B, D],
    })
  })

  it('follows a folder renamed or moved, and drops one deleted or moved down', async () => {
    const fs = createMemoryVaultFS()
    const { id } = await addTreeSection(fs, 'Faculdade')
    await placeTreeFolder(fs, A, id)
    await placeTreeFolder(fs, B, id)
    await treeFolderMoved(fs, A, 'notes/Cálculo I')
    expect((await readNotesTreeLayout(fs)).sections[0]?.folders).toEqual(['notes/Cálculo I', B])
    // A case-only rename is a rename too.
    await treeFolderMoved(fs, 'notes/cálculo i', 'notes/CÁLCULO I')
    expect((await readNotesTreeLayout(fs)).sections[0]?.folders).toEqual(['notes/CÁLCULO I', B])
    await treeFolderMoved(fs, B, null)
    expect((await readNotesTreeLayout(fs)).sections[0]?.folders).toEqual(['notes/CÁLCULO I'])
    // Nothing listed under that name: nothing is written.
    await expectUntouched(fs, () => treeFolderMoved(fs, 'notes/Outra', 'notes/Mais'))
  })

  it('never writes over an unreadable settings file', async () => {
    const fs = await withSettings('{ cortado')
    await expectUntouched(fs, async () => {
      expect(await refusal(addTreeSection(fs, 'Faculdade'))).toBe('unreadable')
    })
  })

  it('reapplies the change over one made meanwhile elsewhere', async () => {
    const base = createMemoryVaultFS()
    const { id } = await addTreeSection(base, 'Faculdade')
    let raced = false
    const fs = withHooks(base, {
      beforeWrite: async () => {
        if (raced) return
        raced = true
        await addTreeSection(base, 'Trabalho')
      },
    })
    await placeTreeFolder(fs, A, id)
    const read = await readNotesTreeLayout(base)
    expect(read.sections.map((section) => section.name)).toEqual(['Faculdade', 'Trabalho'])
    expect(read.sections[0]?.folders).toEqual([A])
  })
})

describe('treeFolderPlacement', () => {
  const layout: NotesTreeLayout = {
    sections: [{ id: 'fac', name: 'Faculdade', folders: [A, B] }],
    loose: [C],
  }

  it('tells the separator and place of a listed folder, paths compared as the vault does', () => {
    expect(treeFolderPlacement(layout, B)).toEqual({ section: 'fac', index: 1 })
    expect(treeFolderPlacement(layout, 'NOTES/pessoal')).toEqual({ section: null, index: 0 })
  })

  it('is null for a folder the layout does not list', () => {
    expect(treeFolderPlacement(layout, D)).toBeNull()
  })
})
