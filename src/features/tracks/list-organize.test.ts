import { describe, expect, it } from 'vitest'
import type { IndexedRoadmapNode, IndexedTrack } from '@/vault'
import { MINI_MAP, miniMap, roadmapEntry } from './list-organize'

function node(
  key: string,
  kind: 'main' | 'topic',
  fields: Partial<IndexedRoadmapNode> = {},
): IndexedRoadmapNode {
  return {
    key,
    title: key,
    kind,
    status: null,
    source: 'none',
    done: 0,
    total: 0,
    items: [],
    ...fields,
  }
}

function track(nodes: IndexedRoadmapNode[], fields: Partial<IndexedTrack> = {}): IndexedTrack {
  const done = nodes.filter((one) => one.status === 'done').length
  const doing = nodes.filter((one) => one.status === 'doing').length
  const next = nodes.find((one) => one.status !== 'done' && one.status !== 'skip')
  return {
    path: 'tracks/Backend.md',
    title: 'Backend',
    items: [],
    repeated: [],
    done: 0,
    total: 0,
    next: null,
    size: 1,
    mtime: 1,
    issues: [],
    format: 'roadmap',
    nodes,
    roadmap: { done, doing, skipped: 0, total: nodes.length, next: next?.key ?? null },
    ...fields,
  }
}

const MAP = [
  node('web', 'main', { title: 'Fundamentos da web', status: 'done' }),
  node('http', 'topic', { parent: 'web', status: 'done' }),
  node('cache', 'topic', { parent: 'web' }),
  node('dados', 'main', { title: 'Bancos de dados', status: 'doing' }),
  node('tx', 'topic', { parent: 'dados', title: 'Transações' }),
  node('iso', 'topic', { parent: 'tx', title: 'Níveis de isolamento' }),
  node('prod', 'main', { title: 'Produção' }),
]

describe('roadmapEntry', () => {
  it('is dated by its latest block mark or an opening here, whichever is later', () => {
    expect(roadmapEntry(track(MAP, { markedAt: '2026-12-02' })).touchedAt).toBe('2026-12-02')
    expect(
      roadmapEntry(track(MAP, { markedAt: '2026-12-02' }), { at: '2026-12-05' }).touchedAt,
    ).toBe('2026-12-05')
    expect(roadmapEntry(track(MAP)).touchedAt).toBe('')
  })

  it('stands as begun with a block done or being studied, done when every block counted is', () => {
    expect(roadmapEntry(track(MAP)).state).toBe('doing')
    expect(roadmapEntry(track([node('a', 'main'), node('b', 'main')])).state).toBe('new')
    expect(roadmapEntry(track([node('a', 'main', { status: 'doing' })])).state).toBe('doing')
    expect(roadmapEntry(track([node('a', 'main', { status: 'done' })])).state).toBe('done')
    expect(roadmapEntry(track([node('a', 'main', { status: 'done' })])).share).toBe(1)
    // Without blocks there is nothing to go on with: opened, it is still not begun.
    expect(roadmapEntry(track([]), { at: '2026-12-05T10:00:00.000Z' }).state).toBe('new')
  })

  it('names the next block and, for a topic, the main block it hangs from', () => {
    const entry = roadmapEntry(
      track(MAP, {
        roadmap: { done: 2, doing: 1, skipped: 0, total: 7, next: 'iso' },
      }),
    )
    expect(entry.step).toEqual({
      key: 'iso',
      title: 'Níveis de isolamento',
      main: 'Bancos de dados',
    })
    const main = roadmapEntry(
      track(MAP, { roadmap: { done: 2, doing: 1, skipped: 0, total: 7, next: 'dados' } }),
    )
    expect(main.step).toEqual({ key: 'dados', title: 'Bancos de dados' })
    expect(roadmapEntry(track([node('a', 'main', { status: 'done' })])).step).toBeNull()
  })

  it('is searched by its title and its category', () => {
    expect(roadmapEntry(track(MAP, { category: 'Carreira' })).words).toEqual([
      'Backend',
      'Carreira',
    ])
  })
})

describe('miniMap', () => {
  const map = miniMap(MAP, 'dados')
  const dot = (key: string) => {
    const found = map.dots.find((one) => one.key === key)
    if (found === undefined) throw new Error(`no dot ${key}`)
    return found
  }
  const mid = MINI_MAP.height / 2

  it('lays the main blocks along one spine, evenly, from end to end', () => {
    const mains = ['web', 'dados', 'prod'].map(dot)
    expect(mains.map((one) => one.y)).toEqual([mid, mid, mid])
    expect((mains[1]?.x ?? 0) - (mains[0]?.x ?? 0)).toBeCloseTo(
      (mains[2]?.x ?? 0) - (mains[1]?.x ?? 0),
    )
    expect(map.spine).toEqual({ x1: mains[0]?.x, x2: mains[2]?.x, y: mid })
  })

  it('puts topics on both sides of their block, and a topic of a topic further out', () => {
    expect(dot('http').y).toBeLessThan(mid)
    expect(dot('cache').y).toBeGreaterThan(mid)
    expect(dot('tx').y).toBeLessThan(mid)
    expect(dot('iso').y).toBeLessThan(dot('tx').y)
    expect(map.links).toContainEqual({
      x1: dot('dados').x,
      y1: mid,
      x2: dot('tx').x,
      y2: dot('tx').y,
    })
    expect(map.links).toContainEqual({
      x1: dot('tx').x,
      y1: dot('tx').y,
      x2: dot('iso').x,
      y2: dot('iso').y,
    })
  })

  it('carries each block state and marks the next one', () => {
    expect([dot('web').status, dot('dados').status, dot('prod').status]).toEqual([
      'done',
      'doing',
      null,
    ])
    expect(map.dots.filter((one) => one.next).map((one) => one.key)).toEqual(['dados'])
    expect(dot('web').r).toBeGreaterThan(dot('http').r)
  })

  it('keeps every dot inside the picture, also for a long roadmap', () => {
    const long = Array.from({ length: 40 }, (_, n) => [
      node(`m${String(n)}`, 'main'),
      node(`t${String(n)}a`, 'topic', { parent: `m${String(n)}` }),
      node(`t${String(n)}b`, 'topic', { parent: `m${String(n)}` }),
      node(`t${String(n)}c`, 'topic', { parent: `m${String(n)}` }),
    ]).flat()
    for (const one of miniMap(long, null).dots) {
      expect(one.x - one.r).toBeGreaterThanOrEqual(0)
      expect(one.x + one.r).toBeLessThanOrEqual(MINI_MAP.width)
      expect(one.y - one.r).toBeGreaterThanOrEqual(0)
      expect(one.y + one.r).toBeLessThanOrEqual(MINI_MAP.height)
    }
  })

  it('draws an old track (blocks only) as a spine, and nothing for an empty roadmap', () => {
    const old = miniMap([node('a', 'main'), node('b', 'main')], null)
    expect(old.dots).toHaveLength(2)
    expect(miniMap([], null)).toEqual({ spine: null, links: [], dots: [] })
  })
})
