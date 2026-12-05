import { describe, expect, it } from 'vitest'
import type { NoteMarker, NotesTreeLayout, TreeEntry } from '@/vault'
import {
  PINNED_GROUP,
  arrangeNotesTree,
  dropFolder,
  importantOnly,
  isTopFolder,
  openFolders,
  placeOfFolder,
  sectionPath,
  shiftFolder,
} from './tree-arrange'
import { buildTree, viewTree, visibleRows, type TreeNode } from './tree-model'

function file(path: string, mtime = 1): TreeEntry {
  return { path, kind: 'file', size: 10, mtime }
}

function dir(path: string): TreeEntry {
  return { path, kind: 'dir', size: 0, mtime: 0 }
}

const NONE: NotesTreeLayout = { sections: [], loose: [] }
const LABELS = { pinned: 'Fixadas' }

function notesTree(entries: TreeEntry[], markers: [string, NoteMarker][] = []): TreeNode {
  return viewTree(buildTree(entries, new Map(), new Map(markers)), 'notes')
}

const paths = (nodes: TreeNode[]) => nodes.map((node) => node.path)

const VAULT = [
  dir('daily'),
  file('daily/2026-12-01.md'),
  dir('notes/Cálculo'),
  file('notes/Cálculo/Limites.md'),
  dir('notes/Física'),
  file('notes/Física/Ondas.md'),
  dir('notes/Pessoal'),
  dir('notes/Receitas'),
  file('notes/Ideias.md'),
  dir('courses/algo'),
]

describe('arrangeNotesTree', () => {
  it('without separators or pins, is the notes view as it was', () => {
    const view = notesTree(VAULT)
    const arranged = arrangeNotesTree(view, NONE, LABELS)
    expect(paths(arranged.children)).toEqual(paths(view.children))
  })

  it('puts loose folders first (in their manual order), the loose notes, then each separator', () => {
    const layout: NotesTreeLayout = {
      sections: [
        { id: 'fac', name: 'Faculdade', folders: ['notes/Física', 'notes/Cálculo'] },
        { id: 'vazio', name: 'Trabalho', folders: [] },
      ],
      loose: ['notes/Receitas'],
    }
    const arranged = arrangeNotesTree(notesTree(VAULT), layout, LABELS)
    expect(paths(arranged.children)).toEqual([
      'daily',
      'notes/Receitas',
      'notes/Pessoal',
      'notes/Ideias.md',
      sectionPath('fac'),
      sectionPath('vazio'),
    ])
    const faculdade = findGroup(arranged, sectionPath('fac'))
    expect(faculdade.name).toBe('Faculdade')
    expect(faculdade.group).toEqual({ type: 'section', id: 'fac' })
    expect(paths(faculdade.children)).toEqual(['notes/Física', 'notes/Cálculo'])
    // A separator counts the notes of its folders.
    expect(faculdade.notes).toBe(2)
    expect(findGroup(arranged, sectionPath('vazio')).children).toEqual([])
  })

  it('shows pinned notes first, under "Fixadas", without taking them from their folder', () => {
    const arranged = arrangeNotesTree(
      notesTree(VAULT, [
        ['notes/Física/Ondas.md', { importance: null, pinned: true }],
        ['notes/Cálculo/Limites.md', { importance: 'alta', pinned: true }],
        ['notes/Ideias.md', { importance: 'media', pinned: false }],
      ]),
      NONE,
      LABELS,
    )
    const pinned = arranged.children[0]
    expect(pinned?.path).toBe(PINNED_GROUP)
    expect(pinned?.name).toBe('Fixadas')
    // Pinned with a level first.
    expect(paths(pinned?.children ?? [])).toEqual([
      'notes/Cálculo/Limites.md',
      'notes/Física/Ondas.md',
    ])
    expect(pinned?.children.every((node) => node.alias === true)).toBe(true)
    const fisica = arranged.children.find((node) => node.path === 'notes/Física')
    expect(paths(fisica?.children ?? [])).toEqual(['notes/Física/Ondas.md'])
    expect(fisica?.children[0]?.alias).toBeUndefined()
  })
})

function findGroup(root: TreeNode, path: string): TreeNode {
  const found = root.children.find((node) => node.path === path)
  if (found === undefined) throw new Error(`no group ${path}`)
  return found
}

describe('visibleRows of the arranged tree', () => {
  const arranged = arrangeNotesTree(
    notesTree(VAULT, [['notes/Cálculo/Limites.md', { importance: null, pinned: true }]]),
    { sections: [{ id: 'fac', name: 'Faculdade', folders: ['notes/Cálculo'] }], loose: [] },
    LABELS,
  )

  it('keeps groups open unless collapsed, and keys a pinned note apart from its own row', () => {
    const rows = visibleRows(arranged, new Set(['notes/Cálculo']))
    const keys = rows.map((row) => row.key)
    expect(keys).toContain(`${PINNED_GROUP}/notes/Cálculo/Limites.md`)
    expect(keys).toContain('notes/Cálculo/Limites.md')
    expect(new Set(keys).size).toBe(keys.length)
    const indent = (key: string) => rows.find((row) => row.key === key)?.indent
    expect(indent(sectionPath('fac'))).toBe(0)
    expect(indent('notes/Cálculo')).toBe(0)
    expect(indent('notes/Cálculo/Limites.md')).toBe(1)
    const collapsed = visibleRows(
      arranged,
      new Set(['notes/Cálculo']),
      new Set([sectionPath('fac')]),
    )
    expect(collapsed.map((row) => row.key)).not.toContain('notes/Cálculo')
  })
})

describe('importantOnly', () => {
  it('keeps only the important notes and the folders and separators that hold them', () => {
    const arranged = arrangeNotesTree(
      notesTree(VAULT, [['notes/Física/Ondas.md', { importance: 'baixa', pinned: false }]]),
      {
        sections: [
          { id: 'fac', name: 'Faculdade', folders: ['notes/Física', 'notes/Cálculo'] },
          { id: 'trab', name: 'Trabalho', folders: [] },
        ],
        loose: [],
      },
      LABELS,
    )
    const only = importantOnly(arranged)
    expect(paths(only.children)).toEqual([sectionPath('fac')])
    expect(paths(only.children[0]?.children ?? [])).toEqual(['notes/Física'])
    expect(openFolders(only)).toEqual(new Set([sectionPath('fac'), 'notes/Física']))
  })
})

describe('moving top-level folders among separators', () => {
  const layout: NotesTreeLayout = {
    sections: [{ id: 'fac', name: 'Faculdade', folders: ['notes/Física', 'notes/Cálculo'] }],
    loose: [],
  }
  const arranged = arrangeNotesTree(notesTree(VAULT), layout, LABELS)

  it('tells the list a folder is shown in', () => {
    expect(placeOfFolder(arranged, 'notes/Cálculo')).toEqual({
      section: 'fac',
      folders: ['notes/Física', 'notes/Cálculo'],
    })
    expect(placeOfFolder(arranged, 'notes/Pessoal')).toEqual({
      section: null,
      folders: ['notes/Pessoal', 'notes/Receitas'],
    })
    // The app's own folders and folders deeper down are not ordered.
    expect(placeOfFolder(arranged, 'daily')).toBeNull()
  })

  it('moves a folder one place up or down in its list; null at the edge', () => {
    expect(shiftFolder(arranged, 'notes/Cálculo', -1)).toEqual({
      section: 'fac',
      folders: ['notes/Cálculo', 'notes/Física'],
    })
    expect(shiftFolder(arranged, 'notes/Cálculo', 1)).toBeNull()
    expect(shiftFolder(arranged, 'notes/Física', -1)).toBeNull()
  })

  it('drops a folder before or after another, in that one’s list', () => {
    expect(dropFolder(arranged, 'notes/Receitas', 'notes/Física', 'after')).toEqual({
      section: 'fac',
      folders: ['notes/Física', 'notes/Receitas', 'notes/Cálculo'],
    })
    expect(dropFolder(arranged, 'notes/Cálculo', 'notes/Física', 'before')).toEqual({
      section: 'fac',
      folders: ['notes/Cálculo', 'notes/Física'],
    })
    // Onto a separator: at its end.
    expect(dropFolder(arranged, 'notes/Pessoal', sectionPath('fac'), 'after')).toEqual({
      section: 'fac',
      folders: ['notes/Física', 'notes/Cálculo', 'notes/Pessoal'],
    })
    expect(dropFolder(arranged, 'notes/Física', 'notes/Física', 'before')).toBeNull()
  })
})

describe('isTopFolder', () => {
  it('is a folder at the first level of the notes view', () => {
    expect(isTopFolder('notes/Cálculo')).toBe(true)
    expect(isTopFolder('Pessoal')).toBe(true)
    expect(isTopFolder('notes/Cálculo/Limites')).toBe(false)
    expect(isTopFolder('notes')).toBe(false)
    expect(isTopFolder('daily')).toBe(false)
    expect(isTopFolder('courses')).toBe(false)
    expect(isTopFolder(sectionPath('x'))).toBe(false)
  })
})
