import { describe, expect, it } from 'vitest'
import type { ReviewItem, ReviewQueue } from '@/vault'
import { interleaveBySource, mixQueue, sourceOf } from './mix'

// "Misturar assuntos": the same queue, reordered so that items in a row come from different
// sources, with the due items still before the new ones.

const NOW = '2026-12-01T12:00:00.000Z'

function card(id: string, note: string): ReviewItem {
  return {
    key: `card:${id}`,
    kind: 'card',
    id,
    memory: null,
    preview: [],
    card: {
      front: id,
      back: id,
      sources: [{ path: `notes/${note}.md`, title: note, line: 0, front: id, back: id }],
    },
  }
}

function problem(id: string): ReviewItem {
  return {
    key: `problem:${id}`,
    kind: 'problem',
    id,
    memory: null,
    preview: [],
    problem: { path: `problems/${id}/problem.md`, dir: `problems/${id}`, title: id, paths: [] },
  }
}

function queue(due: ReviewItem[], fresh: ReviewItem[] = []): ReviewQueue {
  return {
    now: NOW,
    today: '2026-12-01',
    due,
    fresh,
    counts: { due: due.length, fresh: fresh.length, unseen: 0, startedToday: 0, doneToday: 0 },
    forecast: [],
    duplicates: [],
    broken: [],
    skipped: [],
  }
}

const letter = (key: string) => key.charAt(0)
const ids = (items: readonly ReviewItem[]) => items.map((item) => item.id)

describe('interleaveBySource', () => {
  it('keeps the order when no two neighbours share a source', () => {
    expect(interleaveBySource(['a1', 'b1', 'a2', 'c1'], letter, null)).toEqual([
      'a1',
      'b1',
      'a2',
      'c1',
    ])
  })

  it('moves the next item of another source up between two of the same', () => {
    expect(interleaveBySource(['a1', 'a2', 'b1', 'c1'], letter, null)).toEqual([
      'a1',
      'b1',
      'a2',
      'c1',
    ])
  })

  it('takes a large source first when only that keeps it spread', () => {
    expect(interleaveBySource(['a1', 'a2', 'a3', 'b1', 'b2'], letter, null)).toEqual([
      'a1',
      'b1',
      'a2',
      'b2',
      'a3',
    ])
    expect(interleaveBySource(['b1', 'a1', 'a2', 'a3', 'c1'], letter, null)).toEqual([
      'a1',
      'b1',
      'a2',
      'c1',
      'a3',
    ])
  })

  it('keeps the order within each source', () => {
    const mixed = interleaveBySource(['a1', 'a2', 'a3', 'b1', 'b2', 'c1'], letter, null)
    expect(mixed.filter((key) => key.startsWith('a'))).toEqual(['a1', 'a2', 'a3'])
    expect(mixed.filter((key) => key.startsWith('b'))).toEqual(['b1', 'b2'])
  })

  it('never puts two of a source together when another order avoids it', () => {
    const items = ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'c1', 'c2', 'd1']
    const mixed = interleaveBySource(items, letter, null)
    expect([...mixed].sort()).toEqual([...items].sort())
    for (let index = 1; index < mixed.length; index++) {
      expect(letter(mixed[index] ?? '')).not.toBe(letter(mixed[index - 1] ?? ''))
    }
  })

  it('starts with another source than the one shown before', () => {
    expect(interleaveBySource(['a1', 'b1'], letter, 'a')).toEqual(['b1', 'a1'])
  })

  it('leaves a single source as it is', () => {
    expect(interleaveBySource(['a1', 'a2', 'a3'], letter, 'a')).toEqual(['a1', 'a2', 'a3'])
    expect(interleaveBySource([], letter, null)).toEqual([])
  })

  it('gives the same order for the same input', () => {
    const items = ['c1', 'a1', 'b1', 'a2', 'c2', 'a3']
    expect(interleaveBySource(items, letter, 'b')).toEqual(interleaveBySource(items, letter, 'b'))
  })
})

describe('sourceOf', () => {
  it('is the note a card comes from', () => {
    expect(sourceOf(card('x', 'Heaps'), new Map())).toBe('note:notes/heaps.md')
  })

  it("is a problem's first pattern, else its first topic, else the problem", () => {
    const facets = new Map([
      ['problems/a', { patterns: ['Dois ponteiros'], topics: ['arrays'] }],
      ['problems/b', { patterns: [], topics: ['Grafos'] }],
    ])
    expect(sourceOf(problem('a'), facets)).toBe('pattern:dois ponteiros')
    expect(sourceOf(problem('b'), facets)).toBe('topic:grafos')
    expect(sourceOf(problem('c'), facets)).toBe('problem:problems/c')
  })
})

describe('mixQueue', () => {
  it('mixes the due items and the new ones apart, due first', () => {
    const due = [card('d1', 'A'), card('d2', 'A'), card('d3', 'B')]
    const fresh = [card('f1', 'B'), card('f2', 'B'), card('f3', 'C')]
    const mixed = mixQueue(queue(due, fresh), new Map(), null)
    expect(ids(mixed.due)).toEqual(['d1', 'd3', 'd2'])
    // The new cards go on from the last due one's source (A): B can come first.
    expect(ids(mixed.fresh)).toEqual(['f1', 'f3', 'f2'])
  })

  it('starts away from the source shown before, and keeps the rest of the queue', () => {
    const q = queue([card('d1', 'A'), card('d2', 'B')])
    const mixed = mixQueue(q, new Map(), 'note:notes/a.md')
    expect(ids(mixed.due)).toEqual(['d2', 'd1'])
    expect(mixed.counts).toBe(q.counts)
    expect(mixed.forecast).toBe(q.forecast)
  })

  it('spreads problems of one pattern among the cards', () => {
    const facets = new Map([
      ['problems/p1', { patterns: ['Grafos'], topics: [] }],
      ['problems/p2', { patterns: ['grafos'], topics: [] }],
    ])
    const mixed = mixQueue(queue([problem('p1'), problem('p2'), card('c1', 'A')]), facets, null)
    expect(ids(mixed.due)).toEqual(['p1', 'c1', 'p2'])
  })
})
