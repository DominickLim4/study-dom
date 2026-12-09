import { describe, expect, it } from 'vitest'
import type { NoteIssue, TreeEntry } from '@/vault'
import {
  allFolders,
  ancestorsOf,
  buildTree,
  countWithin,
  findNode,
  isHiddenIn,
  notesViewFolderName,
  placeIn,
  claimedByHand,
  closedByHand,
  revealFolders,
  typeAhead,
  viewRoot,
  viewTree,
  visibleRows,
  type TreeNode,
} from './tree-model'
import { isTypeAheadKey, treeKeyAction, type TreeKey } from './tree-keys'

function file(path: string, size = 10): TreeEntry {
  return { path, kind: 'file', size, mtime: 1 }
}

function dir(path: string): TreeEntry {
  return { path, kind: 'dir', size: 0, mtime: 0 }
}

function names(nodes: TreeNode[]): string[] {
  return nodes.map((node) => node.name)
}

describe('buildTree', () => {
  it('puts folders first, then names as read: accents and case ignored, numbers by value', () => {
    const root = buildTree([
      file('zeta.md'),
      file('Árvore.md'),
      file('arvore B.md'),
      file('Nota 10.md'),
      file('nota 2.md'),
      file('imagem.png'),
      dir('Último'),
      dir('anexos'),
      dir('Busca'),
    ])
    expect(names(root.children)).toEqual([
      'anexos',
      'Busca',
      'Último',
      'Árvore',
      'arvore B',
      'imagem.png',
      'nota 2',
      'Nota 10',
      'zeta',
    ])
    expect(root.children.map((node) => node.kind)).toEqual([
      'dir',
      'dir',
      'dir',
      'note',
      'note',
      'file',
      'note',
      'note',
      'note',
    ])
  })

  it('shows notes without .md, other files with their extension, and empty folders', () => {
    const root = buildTree([dir('vazia'), file('notes/a/b.MD'), file('anexos/x.pdf')])
    expect(findNode(root, 'notes/a/b.MD')?.name).toBe('b')
    expect(findNode(root, 'anexos/x.pdf')?.name).toBe('x.pdf')
    expect(findNode(root, 'vazia')?.children).toEqual([])
    // Folders implied by a file are made even when the listing leaves them out.
    expect(findNode(root, 'notes/a')?.kind).toBe('dir')
  })

  it('marks notes the index could not read fully', () => {
    const issue: NoteIssue = { code: 'unreadable', message: 'not UTF-8' }
    const root = buildTree([file('a.md'), file('b.md')], new Map([['b.md', issue]]))
    expect(findNode(root, 'a.md')?.issue).toBeUndefined()
    expect(findNode(root, 'b.md')?.issue).toEqual(issue)
  })

  it("carries a folder's appearance and a note's marker", () => {
    const root = buildTree(
      [
        { ...dir('notes/Cálculo'), appearance: { icon: 'sigma', color: 'teal' } },
        file('notes/Cálculo/Limites.md'),
        file('notes/Cálculo/Derivadas.md'),
      ],
      new Map(),
      new Map([['notes/Cálculo/Limites.md', { importance: 'alta', pinned: true }]]),
    )
    expect(findNode(root, 'notes/Cálculo')?.appearance).toEqual({ icon: 'sigma', color: 'teal' })
    expect(findNode(root, 'notes/Cálculo/Limites.md')?.marker).toEqual({
      importance: 'alta',
      pinned: true,
    })
    expect(findNode(root, 'notes/Cálculo/Derivadas.md')?.marker).toBeUndefined()
  })

  it('counts the notes under each folder, at any depth, and their latest change', () => {
    const root = buildTree([
      { ...file('notes/a/x.md'), mtime: 5 },
      { ...file('notes/a/b/y.md'), mtime: 9 },
      { ...file('notes/a/b/z.png'), mtime: 99 },
      dir('notes/vazia'),
    ])
    expect(findNode(root, 'notes/a')?.notes).toBe(2)
    expect(findNode(root, 'notes/a')?.latest).toBe(9)
    expect(findNode(root, 'notes/a/b')?.notes).toBe(1)
    expect(findNode(root, 'notes/vazia')?.notes).toBe(0)
    expect(findNode(root, 'notes/vazia')?.latest).toBe(0)
    expect(findNode(root, 'notes/a/x.md')?.mtime).toBe(5)
  })
})

describe('visibleRows', () => {
  const root = buildTree([
    file('notes/estruturas/Grafos.md'),
    file('notes/estruturas/Heaps.md'),
    file('notes/Índice.md'),
    file('daily/2026-12-01.md'),
  ])

  it('lists only the top level when nothing is expanded', () => {
    const rows = visibleRows(root, new Set())
    expect(rows.map((row) => row.node.path)).toEqual(['daily', 'notes'])
    expect(rows.map((row) => [row.level, row.posInSet, row.setSize])).toEqual([
      [1, 1, 2],
      [1, 2, 2],
    ])
  })

  it('opens expanded folders with their level, position and parent row', () => {
    const rows = visibleRows(root, new Set(['notes', 'notes/estruturas']))
    expect(rows.map((row) => row.node.path)).toEqual([
      'daily',
      'notes',
      'notes/estruturas',
      'notes/estruturas/Grafos.md',
      'notes/estruturas/Heaps.md',
      'notes/Índice.md',
    ])
    expect(rows[3]).toMatchObject({ level: 3, parent: 2, posInSet: 1, setSize: 2 })
    expect(rows[5]).toMatchObject({ level: 2, parent: 1, posInSet: 2, setSize: 2 })
    expect(rows[1]?.expanded).toBe(true)
  })

  it('ignores expanded folders whose parent is closed', () => {
    const rows = visibleRows(root, new Set(['notes/estruturas']))
    expect(rows.map((row) => row.node.path)).toEqual(['daily', 'notes'])
  })
})

describe('helpers', () => {
  it('finds ancestors, folders and counts', () => {
    const root = buildTree([file('a/b/c.md'), file('a/d.png'), file('a/f.excalidraw'), dir('a/e')])
    expect(ancestorsOf('a/b/c.md')).toEqual(['a', 'a/b'])
    expect(allFolders(root).map((node) => node.path)).toEqual(['a', 'a/b', 'a/e'])
    const a = findNode(root, 'A')
    expect(a?.path).toBe('a')
    expect(a === null ? null : countWithin(a)).toEqual({
      notes: 1,
      drawings: 1,
      files: 1,
      folders: 2,
    })
    expect(findNode(root, 'a/zz.md')).toBeNull()
  })

  it('type-ahead jumps to the next name starting with the typed text, ignoring accents', () => {
    const rows = visibleRows(
      buildTree([file('Árvore.md'), file('arco.md'), file('busca.md')]),
      new Set(),
    )
    expect(rows.map((row) => row.node.name)).toEqual(['arco', 'Árvore', 'busca'])
    expect(typeAhead(rows, 0, 'b')).toBe(2)
    expect(typeAhead(rows, 0, 'a')).toBe(1)
    expect(typeAhead(rows, 1, 'aa')).toBe(0)
    expect(typeAhead(rows, 0, 'arv')).toBe(1)
    expect(typeAhead(rows, 0, 'x')).toBe(-1)
  })
})

describe('treeKeyAction', () => {
  const root = buildTree([file('notes/a/x.md'), file('notes/b.md'), dir('vazia')])
  const rows = visibleRows(root, new Set(['notes', 'notes/a']))
  // notes, notes/a, notes/a/x.md, notes/b.md, vazia
  const key = (name: string, extra: Partial<TreeKey> = {}): TreeKey => ({
    key: name,
    shiftKey: false,
    altKey: false,
    modKey: false,
    ...extra,
  })

  it('moves with the arrows, Home and End', () => {
    expect(treeKeyAction(key('ArrowDown'), rows, 0)).toEqual({ type: 'focus', index: 1 })
    expect(treeKeyAction(key('ArrowDown'), rows, 4)).toBeNull()
    expect(treeKeyAction(key('ArrowUp'), rows, 2)).toEqual({ type: 'focus', index: 1 })
    expect(treeKeyAction(key('ArrowUp'), rows, 0)).toBeNull()
    expect(treeKeyAction(key('Home'), rows, 3)).toEqual({ type: 'focus', index: 0 })
    expect(treeKeyAction(key('End'), rows, 0)).toEqual({ type: 'focus', index: 4 })
    expect(treeKeyAction(key('ArrowDown'), rows, -1)).toEqual({ type: 'focus', index: 0 })
  })

  it('asks to move a row up or down among its siblings with Alt and the arrows', () => {
    expect(treeKeyAction(key('ArrowUp', { altKey: true }), rows, 1)).toEqual({
      type: 'reorder',
      path: 'notes/a',
      delta: -1,
    })
    expect(treeKeyAction(key('ArrowDown', { altKey: true }), rows, 4)).toEqual({
      type: 'reorder',
      path: 'vazia',
      delta: 1,
    })
    expect(treeKeyAction(key('ArrowDown', { altKey: true, modKey: true }), rows, 4)).toBeNull()
  })

  it('indents rows by their depth, folders under a separator as if at the top', () => {
    expect(rows.map((row) => row.indent)).toEqual([0, 1, 2, 1, 0])
  })

  it('opens and closes folders with Right and Left, and goes to the parent', () => {
    expect(treeKeyAction(key('ArrowRight'), rows, 1)).toEqual({ type: 'focus', index: 2 })
    expect(treeKeyAction(key('ArrowRight'), rows, 4)).toEqual({ type: 'expand', path: 'vazia' })
    expect(treeKeyAction(key('ArrowRight'), rows, 2)).toBeNull()
    expect(treeKeyAction(key('ArrowLeft'), rows, 1)).toEqual({ type: 'collapse', path: 'notes/a' })
    expect(treeKeyAction(key('ArrowLeft'), rows, 2)).toEqual({ type: 'focus', index: 1 })
    expect(treeKeyAction(key('ArrowLeft'), rows, 4)).toBeNull()
  })

  it('opens notes with Enter, in a background tab with the modifier, and toggles folders', () => {
    expect(treeKeyAction(key('Enter'), rows, 3)).toEqual({
      type: 'open',
      path: 'notes/b.md',
      background: false,
    })
    expect(treeKeyAction(key('Enter', { modKey: true }), rows, 3)).toMatchObject({
      background: true,
    })
    expect(treeKeyAction(key('Enter'), rows, 0)).toEqual({ type: 'collapse', path: 'notes' })
    expect(treeKeyAction(key('Enter'), rows, 4)).toEqual({ type: 'expand', path: 'vazia' })
  })

  it('renames with F2, deletes with Delete or Mod+Backspace, opens the menu', () => {
    expect(treeKeyAction(key('F2'), rows, 3)).toEqual({ type: 'rename', path: 'notes/b.md' })
    expect(treeKeyAction(key('Delete'), rows, 3)).toEqual({ type: 'delete', path: 'notes/b.md' })
    expect(treeKeyAction(key('Backspace'), rows, 3)).toBeNull()
    expect(treeKeyAction(key('Backspace', { modKey: true }), rows, 3)).toEqual({
      type: 'delete',
      path: 'notes/b.md',
    })
    expect(treeKeyAction(key('F10', { shiftKey: true }), rows, 3)).toEqual({
      type: 'menu',
      path: 'notes/b.md',
    })
    expect(treeKeyAction(key('ContextMenu'), rows, 0)).toEqual({ type: 'menu', path: 'notes' })
  })

  it('expands every closed sibling folder with *', () => {
    expect(treeKeyAction(key('*'), rows, 0)).toEqual({ type: 'expand-all', paths: ['vazia'] })
    expect(treeKeyAction(key('*'), rows, 3)).toBeNull()
  })

  it('leaves letters to type-ahead and modified keys to the app', () => {
    expect(isTypeAheadKey(key('a'))).toBe(true)
    expect(isTypeAheadKey(key('A', { shiftKey: true }))).toBe(true)
    expect(isTypeAheadKey(key('k', { modKey: true }))).toBe(false)
    expect(isTypeAheadKey(key('ArrowDown'))).toBe(false)
    expect(treeKeyAction(key('a'), rows, 0)).toBeNull()
  })
})

describe('the notes view', () => {
  const key = (name: string): TreeKey => ({
    key: name,
    shiftKey: false,
    altKey: false,
    modKey: false,
  })
  const vault = buildTree([
    file('notes/Grafos.md'),
    file('notes/estruturas/Heaps.md'),
    file('notes/estruturas/Fila.excalidraw'),
    file('notes/lista.pdf'),
    file('daily/2026-12-01.md'),
    file('drawings/Desenho.excalidraw'),
    file('courses/grafos/course.md'),
    file('courses/grafos/01-introducao.md'),
    file('problems/Ilhas/problem.md'),
    file('problems/Ilhas/tests.json'),
    file('tracks/Grafos do zero.md'),
    file('flashcards/Idiomas/Verbos/deck.md'),
    file('attachments/bfs.png'),
    file('Leia-me.md'),
    file('projetos/ideias.md'),
  ])

  it('shows the inside of notes/, the daily notes and drawings first, and nothing of the areas', () => {
    const shown = viewTree(vault, 'notes')
    expect(shown.children.map((node) => [node.name, node.path])).toEqual([
      ['Diário', 'daily'],
      ['Desenhos', 'drawings'],
      ['estruturas', 'notes/estruturas'],
      ['projetos', 'projetos'],
      ['Grafos', 'notes/Grafos.md'],
      ['Leia-me', 'Leia-me.md'],
      ['lista.pdf', 'notes/lista.pdf'],
    ])
    expect(shown.children.map((node) => node.fixed)).toEqual([
      'daily',
      'drawings',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    const rows = visibleRows(shown, new Set(['notes/estruturas', 'drawings']))
    expect(rows.map((row) => [row.node.name, row.level])).toEqual([
      ['Diário', 1],
      ['Desenhos', 1],
      ['Desenho', 2],
      ['estruturas', 1],
      ['Fila', 2],
      ['Heaps', 2],
      ['projetos', 1],
      ['Grafos', 1],
      ['Leia-me', 1],
      ['lista.pdf', 1],
    ])
    // Paths stay real: the row of a drawing still opens its file.
    expect(rows[4]?.node.path).toBe('notes/estruturas/Fila.excalidraw')
  })

  it('shows every file in the full view, unchanged', () => {
    expect(viewTree(vault, 'all')).toBe(vault)
    expect(viewTree(vault, 'all').children.map((node) => node.name)).toEqual([
      'attachments',
      'courses',
      'daily',
      'drawings',
      'flashcards',
      'notes',
      'problems',
      'projetos',
      'tracks',
      'Leia-me',
    ])
  })

  it("names the app's reading folder Leituras, with the other folders the app keeps", () => {
    const shown = viewTree(
      buildTree([file('reading/Artigo.md'), file('drawings/D.excalidraw'), file('notes/A.md')]),
      'notes',
    )
    expect(shown.children.map((node) => [node.name, node.path, node.fixed])).toEqual([
      ['Desenhos', 'drawings', 'drawings'],
      ['Leituras', 'reading', 'readings'],
      ['A', 'notes/A.md', undefined],
    ])
    expect(notesViewFolderName('reading')).toBe('Leituras')
  })

  it('hides a folder holding only areas, and an empty vault shows nothing', () => {
    const areas = buildTree([file('courses/c/course.md'), file('tracks/t.md')])
    expect(viewTree(areas, 'notes').children).toEqual([])
    expect(viewTree(buildTree([]), 'notes').children).toEqual([])
  })

  it('knows what each view leaves out', () => {
    for (const path of [
      'courses/grafos/course.md',
      'problems/Ilhas',
      'Tracks/x.md',
      'questions/Redes.md',
      'attachments',
    ]) {
      expect(isHiddenIn('notes', path)).toBe(true)
      expect(isHiddenIn('all', path)).toBe(false)
    }
    for (const path of ['notes/Grafos.md', 'daily/2026-12-01.md', 'Leia-me.md', 'projetos/a.md']) {
      expect(isHiddenIn('notes', path)).toBe(false)
    }
  })

  it('reveals the open note by its folders, without notes/ and never inside an area', () => {
    expect(revealFolders('notes', 'notes/estruturas/árvores/AVL.md')).toEqual([
      'notes/estruturas',
      'notes/estruturas/árvores',
    ])
    expect(revealFolders('all', 'notes/estruturas/AVL.md')).toEqual(['notes', 'notes/estruturas'])
    expect(revealFolders('notes', 'daily/2026-12-01.md')).toEqual(['daily'])
    expect(revealFolders('notes', 'courses/grafos/01-introducao.md')).toEqual([])
    expect(revealFolders('all', 'courses/grafos/01-introducao.md')).toEqual([
      'courses',
      'courses/grafos',
    ])
  })

  it('hands over to the person a revealed folder they open, or open something inside', () => {
    const revealed = new Set(['notes/estruturas', 'notes/estruturas/árvores'])
    // Opening a folder inside a revealed one: the revealed folders above it are claimed with it.
    expect(claimedByHand(revealed, 'notes/estruturas/grafos')).toEqual([
      'notes/estruturas',
      'notes/estruturas/grafos',
    ])
    expect(claimedByHand(revealed, 'notes/estruturas/árvores')).toEqual([
      'notes/estruturas',
      'notes/estruturas/árvores',
    ])
    // Elsewhere, only the folder itself.
    expect(claimedByHand(revealed, 'notes/cozinha')).toEqual(['notes/cozinha'])
    expect(claimedByHand(new Set(), 'notes/a/b')).toEqual(['notes/a/b'])
  })

  it('closes a revealed folder by hand with what was revealed inside it', () => {
    const revealed = new Set(['notes/estruturas', 'notes/estruturas/árvores', 'notes/cozinha'])
    expect([...closedByHand(revealed, 'notes/estruturas')]).toEqual(['notes/cozinha'])
    expect([...closedByHand(revealed, 'notes/estruturas/árvores')]).toEqual([
      'notes/estruturas',
      'notes/cozinha',
    ])
    // Nothing revealed there: the same set, so nothing renders again.
    expect(closedByHand(revealed, 'notes/algoritmos')).toBe(revealed)
  })

  it('creates and drops at the top of the notes view into notes/', () => {
    expect(viewRoot('notes')).toBe('notes')
    expect(viewRoot('all')).toBe('')
    expect(placeIn('notes', '')).toBe('notes')
    expect(placeIn('notes', 'courses/grafos')).toBe('notes')
    expect(placeIn('notes', 'projetos')).toBe('projetos')
    expect(placeIn('all', '')).toBe('')
    expect(placeIn('all', 'courses/grafos')).toBe('courses/grafos')
  })

  it('keeps the keyboard model: the same keys act on the rows of the notes view', () => {
    const rows = visibleRows(viewTree(vault, 'notes'), new Set(['notes/estruturas']))
    expect(treeKeyAction(key('ArrowRight'), rows, 0)).toEqual({ type: 'expand', path: 'daily' })
    expect(treeKeyAction(key('ArrowRight'), rows, 2)).toEqual({ type: 'focus', index: 3 })
    expect(treeKeyAction(key('ArrowLeft'), rows, 3)).toEqual({ type: 'focus', index: 2 })
    expect(treeKeyAction(key('Enter'), rows, 3)).toEqual({
      type: 'open',
      path: 'notes/estruturas/Fila.excalidraw',
      background: false,
    })
    expect(typeAhead(rows, 0, 'h')).toBe(4)
  })
})

describe('notesViewFolderName', () => {
  it('names folders as the notes view shows them', () => {
    expect(notesViewFolderName('notes')).toBe('Minhas notas')
    expect(notesViewFolderName('')).toBe('Minhas notas')
    expect(notesViewFolderName('notes/estruturas/árvores')).toBe('estruturas/árvores')
    expect(notesViewFolderName('daily')).toBe('Diário')
    expect(notesViewFolderName('drawings/rascunhos')).toBe('Desenhos/rascunhos')
    expect(notesViewFolderName('arquivo/2025')).toBe('arquivo/2025')
  })

  it('has no name for the areas the view leaves out', () => {
    expect(notesViewFolderName('courses/grafos')).toBeNull()
    expect(notesViewFolderName('problems/Ilhas')).toBeNull()
    expect(notesViewFolderName('tracks')).toBeNull()
    expect(notesViewFolderName('attachments')).toBeNull()
  })
})
