import { describe, expect, it } from 'vitest'
import type { IndexedTrack, IndexedTrackItem } from '@/vault'
import { itemTarget, trackAt } from './data'

function item(
  patch: Partial<IndexedTrackItem> & Pick<IndexedTrackItem, 'target' | 'kind'>,
): IndexedTrackItem {
  return {
    text: '',
    line: 0,
    node: patch.target.toLowerCase(),
    path: null,
    title: patch.target,
    status: 'none',
    ...patch,
  }
}

const ITEMS: IndexedTrackItem[] = [
  item({ target: 'Grafos', kind: 'note', path: 'notes/Grafos.md', id: 'n1', status: 'done' }),
  item({ target: 'Heaps', kind: 'note', path: 'notes/Heaps.md', id: 'n2', status: 'open' }),
  item({ target: 'Rascunho', kind: 'note', path: 'notes/Rascunho.md', status: 'none' }),
  item({
    target: 'two-sum',
    kind: 'problem',
    path: 'problems/two-sum/problem.md',
    id: 'p1',
    status: 'open',
  }),
  item({ target: 'grafos', kind: 'course', path: 'courses/grafos/course.md', status: 'open' }),
  item({ target: '01-intro', kind: 'lesson', path: 'courses/grafos/01-intro.md', status: 'done' }),
  item({ target: 'bfs', kind: 'drawing', path: 'drawings/bfs.excalidraw' }),
  item({ target: 'pdf', kind: 'file', path: 'attachments/a.pdf' }),
  item({ target: 'Sumiu', kind: 'unresolved' }),
]

const TRACK: IndexedTrack = {
  path: 'tracks/Algoritmos.md',
  title: 'Algoritmos',
  id: 't1',
  items: ITEMS,
  repeated: [{ target: 'Grafos', line: 9 }],
  done: 2,
  total: 6,
  next: { target: 'Heaps', path: 'notes/Heaps.md', kind: 'note' },
  size: 1,
  mtime: 1,
  issues: [],
  format: 'track',
  nodes: [],
  roadmap: { done: 0, doing: 0, skipped: 0, total: 0, next: null },
}

describe('the roadmap screen data', () => {
  it('opens each kind of item on its own screen', () => {
    expect(ITEMS.map(itemTarget)).toEqual([
      { kind: 'note', path: 'notes/Grafos.md' },
      { kind: 'note', path: 'notes/Heaps.md' },
      { kind: 'note', path: 'notes/Rascunho.md' },
      { kind: 'problem', dir: 'problems/two-sum' },
      { kind: 'course', dir: 'courses/grafos' },
      { kind: 'note', path: 'courses/grafos/01-intro.md' },
      { kind: 'drawing', path: 'drawings/bfs.excalidraw' },
      { kind: 'file', path: 'attachments/a.pdf' },
      null,
    ])
  })

  it('finds a track by path', () => {
    expect(trackAt([TRACK], 'tracks/algoritmos.md')).toBe(TRACK)
    expect(trackAt([TRACK], 'tracks/Outra.md')).toBeNull()
  })
})
