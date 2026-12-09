import { describe, expect, it } from 'vitest'
import type { NoteMarker, NoteMeta, NotesTreeLayout, TreeEntry } from '@/vault'
import { arrangeNotesTree } from '@/features/notes/files/tree-arrange'
import { buildTree, viewTree, visibleRows, type TreeNode } from '@/features/notes/files/tree-model'
import {
  canDropInto,
  folderContents,
  folderShelves,
  folderSummary,
  markedNotes,
  recentNotes,
} from './entry-model'

function file(path: string, mtime = 1): TreeEntry {
  return { path, kind: 'file', size: 10, mtime }
}

function dir(path: string): TreeEntry {
  return { path, kind: 'dir', size: 0, mtime: 0 }
}

function meta(path: string, mtime: number, marker?: NoteMarker): NoteMeta {
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '')
  return {
    path,
    title,
    mtime,
    size: 1,
    tags: [],
    headings: [],
    links: [],
    ...(marker === undefined ? {} : { marker }),
  }
}

const VAULT = [
  dir('daily'),
  file('daily/2026-12-01.md'),
  dir('notes/Cálculo'),
  file('notes/Cálculo/Limites.md', 5),
  dir('notes/Cálculo/Derivadas'),
  file('notes/Cálculo/Derivadas/Regra da cadeia.md', 9),
  dir('notes/Física'),
  file('notes/Física/Ondas.md', 3),
  dir('notes/Receitas'),
  file('notes/Ideias.md', 2),
]

const LAYOUT: NotesTreeLayout = {
  sections: [{ id: 'fac', name: 'Faculdade', folders: ['notes/Física', 'notes/Cálculo'] }],
  loose: [],
}

function arranged(layout: NotesTreeLayout = LAYOUT): TreeNode {
  return arrangeNotesTree(viewTree(buildTree(VAULT), 'notes'), layout, { pinned: 'Fixadas' })
}

describe('folderShelves', () => {
  it('lists the folders not in a separator first, then each separator with its folders in order', () => {
    const shelves = folderShelves(arranged())
    expect(
      shelves.map((shelf) => [shelf.section?.name ?? null, shelf.folders.map((f) => f.path)]),
    ).toEqual([
      [null, ['daily', 'notes/Receitas']],
      ['Faculdade', ['notes/Física', 'notes/Cálculo']],
    ])
  })

  it('carries each folder’s count of notes and latest change', () => {
    const [, faculdade] = folderShelves(arranged())
    const calculo = faculdade?.folders[1]
    expect(calculo?.notes).toBe(2)
    expect(calculo?.latest).toBe(9)
  })

  it('leaves out a separator with no folders and a shelf with nothing', () => {
    const layout: NotesTreeLayout = {
      sections: [{ id: 'vazio', name: 'Trabalho', folders: [] }],
      loose: [],
    }
    const shelves = folderShelves(arranged(layout))
    expect(shelves.map((shelf) => shelf.section?.name ?? null)).toEqual([null])
  })
})

describe('folderSummary', () => {
  const card = (entries: TreeEntry[], path: string) => {
    const folder = folderShelves(
      arrangeNotesTree(viewTree(buildTree(entries), 'notes'), LAYOUT, {
        pinned: 'Fixadas',
      }),
    )
      .flatMap((shelf) => shelf.folders)
      .find((node) => node.path === path)
    if (folder === undefined) throw new Error(`no card for ${path}`)
    return folderSummary(folder)
  }

  it('counts the drawings and other files the tree shows, not only the notes', () => {
    expect(
      card([file('drawings/Grafo.excalidraw'), file('drawings/Fila.excalidraw')], 'drawings'),
    ).toBe('2 desenhos')
    expect(
      card(
        [
          file('notes/Aula/Resumo.md'),
          file('notes/Aula/Quadro.excalidraw'),
          file('notes/Aula/slides.pdf'),
        ],
        'notes/Aula',
      ),
    ).toBe('1 nota, 1 desenho e 1 arquivo')
    expect(card([file('notes/Aula/a.md'), file('notes/Aula/sub/b.md')], 'notes/Aula')).toBe(
      '2 notas',
    )
  })

  it('says a folder is empty only when nothing is in it', () => {
    expect(card([dir('notes/Vazia')], 'notes/Vazia')).toBe('Pasta vazia')
    expect(card([dir('notes/Só pastas/a'), dir('notes/Só pastas/b')], 'notes/Só pastas')).toBe(
      '2 pastas',
    )
  })
})

describe('folderContents', () => {
  it('gives a folder’s subfolders and its notes, the latest changed first', () => {
    const contents = folderContents(arranged(), 'notes/Cálculo')
    expect(contents?.folder.name).toBe('Cálculo')
    expect(contents?.folders.map((f) => f.path)).toEqual(['notes/Cálculo/Derivadas'])
    expect(contents?.notes.map((n) => n.path)).toEqual(['notes/Cálculo/Limites.md'])
  })

  it('gives the trail of folders above it, for the way back', () => {
    const contents = folderContents(arranged(), 'notes/Cálculo/Derivadas')
    expect(contents?.trail.map((f) => f.name)).toEqual(['Cálculo'])
  })

  it('is null for a folder that is gone', () => {
    expect(folderContents(arranged(), 'notes/Química')).toBeNull()
  })
})

describe('markedNotes and recentNotes', () => {
  const notes = [
    meta('notes/a.md', 1, { importance: 'baixa', pinned: false }),
    meta('notes/b.md', 2, { importance: null, pinned: true }),
    meta('notes/c.md', 3),
    meta('notes/d.md', 4, { importance: 'alta', pinned: false }),
  ]

  it('lists the pinned, then by importance, leaving out notes with no marker', () => {
    expect(markedNotes(notes, 10).map((n) => n.path)).toEqual([
      'notes/b.md',
      'notes/d.md',
      'notes/a.md',
    ])
  })

  it('lists the notes changed last, up to the limit', () => {
    expect(recentNotes(notes, 2).map((n) => n.path)).toEqual(['notes/d.md', 'notes/c.md'])
  })

  it('leaves out what lives in an area of its own, as the tree of Minhas notas does', () => {
    const pinned = { importance: null, pinned: true }
    const elsewhere = [
      meta('questions/Redes/TCP.md', 9, pinned),
      meta('courses/py/01-intro.md', 8, pinned),
      meta('problems/two-sum/problem.md', 7, pinned),
      meta('daily/2026-12-09.md', 6, pinned),
      meta('Solta.md', 5, pinned),
    ]
    const mine = ['daily/2026-12-09.md', 'Solta.md']
    expect(recentNotes(elsewhere, 10).map((n) => n.path)).toEqual(mine)
    expect(markedNotes(elsewhere, 10).map((n) => n.path)).toEqual(mine)
  })
})

describe('canDropInto', () => {
  it('takes a note into another folder', () => {
    expect(canDropInto({ path: 'notes/Ideias.md', kind: 'note' }, 'notes/Física')).toBe(true)
  })

  it('refuses the folder the note is already in', () => {
    expect(canDropInto({ path: 'notes/Física/Ondas.md', kind: 'note' }, 'notes/Física')).toBe(false)
  })

  it('refuses a folder into itself or one of its own folders', () => {
    expect(canDropInto({ path: 'notes/Cálculo', kind: 'dir' }, 'notes/Cálculo')).toBe(false)
    expect(canDropInto({ path: 'notes/Cálculo', kind: 'dir' }, 'notes/Cálculo/Derivadas')).toBe(
      false,
    )
    expect(canDropInto({ path: 'notes/Cálculo', kind: 'dir' }, 'notes/Física')).toBe(true)
  })
})

describe('a large vault (measured)', () => {
  it('arranges 600 folders and 6,000 notes for the tree and the entry in well under a second', () => {
    const entries: TreeEntry[] = []
    const markers = new Map<string, NoteMarker>()
    for (let folder = 0; folder < 600; folder++) {
      entries.push(dir(`notes/Pasta ${String(folder)}`))
      for (let note = 0; note < 10; note++) {
        const path = `notes/Pasta ${String(folder)}/Nota ${String(note)}.md`
        entries.push(file(path, folder * 10 + note))
        if (note === 0 && folder % 3 === 0)
          markers.set(path, { importance: 'alta', pinned: folder % 30 === 0 })
      }
    }
    const layout: NotesTreeLayout = {
      sections: Array.from({ length: 12 }, (_, section) => ({
        id: `s${String(section)}`,
        name: `Separador ${String(section)}`,
        folders: Array.from({ length: 25 }, (_, at) => `notes/Pasta ${String(section * 25 + at)}`),
      })),
      loose: [],
    }
    const started = performance.now()
    const tree = arrangeNotesTree(
      viewTree(buildTree(entries, new Map(), markers), 'notes'),
      layout,
      {
        pinned: 'Fixadas',
      },
    )
    const shelves = folderShelves(tree)
    const open = new Set(entries.filter((entry) => entry.kind === 'dir').map((entry) => entry.path))
    const rows = visibleRows(tree, open)
    const took = performance.now() - started
    console.info(`[entry model] 600 folders, 6000 notes: ${took.toFixed(0)} ms`)
    expect(shelves).toHaveLength(13)
    expect(rows.length).toBeGreaterThan(6600)
    // Loose: catches an order-of-magnitude regression, not a slow machine.
    expect(took).toBeLessThan(1000)
  })
})
