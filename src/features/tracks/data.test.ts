import { describe, expect, it } from 'vitest'
import type { IndexedTrack, IndexedTrackItem } from '@/vault'
import { blockItems, itemSituation, itemTarget, linkItems, sameLinks, trackAt } from './data'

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

  it('opens a module of a course at it, and a note at a heading as the note', () => {
    expect(
      itemTarget(
        item({
          target: 'grafos',
          heading: 'Busca',
          kind: 'course',
          path: 'courses/grafos/course.md',
        }),
      ),
    ).toEqual({ kind: 'course', dir: 'courses/grafos', module: 'Busca' })
    expect(
      itemTarget(item({ target: 'Grafos', heading: 'BFS', kind: 'note', path: 'notes/Grafos.md' })),
    ).toEqual({ kind: 'note', path: 'notes/Grafos.md' })
  })

  it('says where the person is with an item', () => {
    expect(ITEMS.slice(0, 5).map(itemSituation)).toEqual(['done', 'new', null, 'new', 'new'])
    expect(
      itemSituation(item({ target: 'x', kind: 'course', status: 'open', started: true })),
    ).toBe('doing')
  })

  it("lists a block's items in its order, and nothing for an unknown block", () => {
    const track: IndexedTrack = {
      ...TRACK,
      nodes: [
        {
          key: 'a',
          title: 'A',
          kind: 'main',
          status: null,
          source: 'none',
          done: 0,
          total: 0,
          items: [4, 0, 99],
        },
      ],
    }
    expect(blockItems(track, 'a').map((found) => found.target)).toEqual(['grafos', 'Grafos'])
    expect(blockItems(track, 'b')).toEqual([])
    expect(blockItems(null, 'a')).toEqual([])
  })

  it("finds the index's item of each link of a block", () => {
    const grafos = item({ target: 'Grafos', kind: 'note', path: 'notes/Grafos.md' })
    const heaps = item({ target: 'Heaps', kind: 'note', path: 'notes/Heaps.md' })
    const rascunho = item({ target: 'Rascunho', kind: 'note', path: 'notes/Rascunho.md' })
    const module = item({ target: 'grafos', heading: 'Busca', kind: 'course', path: 'c.md' })
    expect(sameLinks({ target: 'GRAFOS', heading: ' busca ' }, module)).toBe(true)
    expect(sameLinks({ target: 'grafos' }, module)).toBe(false)
    // By target and heading, in the block, then in the track; a link unknown yet gets nothing.
    expect(
      linkItems(
        [{ target: 'grafos', heading: 'busca' }, { target: 'heaps' }, { target: 'Novo' }],
        [module],
        [grafos, heaps],
      ),
    ).toEqual([module, heaps, undefined])
    // Another way to write the same file takes the block's item at its place, if free.
    expect(
      linkItems([{ target: 'notes/Grafos' }, { target: 'Rascunho' }], [grafos, rascunho], []),
    ).toEqual([grafos, rascunho])
    expect(linkItems([{ target: 'x' }, { target: 'Grafos' }], [grafos, rascunho], [])).toEqual([
      undefined,
      grafos,
    ])
    expect(linkItems([{ target: 'x' }, { target: 'Grafos' }], [rascunho, grafos], [])).toEqual([
      rascunho,
      grafos,
    ])
    expect(linkItems([{ target: 'x' }], [grafos, heaps], [])).toEqual([undefined])
  })

  it('finds a track by path', () => {
    expect(trackAt([TRACK], 'tracks/algoritmos.md')).toBe(TRACK)
    expect(trackAt([TRACK], 'tracks/Outra.md')).toBeNull()
  })
})
