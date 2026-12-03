import { describe, expect, it } from 'vitest'
import type { RoadmapNode } from './roadmap-format'
import {
  LAYOUT,
  layoutRoadmap,
  nodeSize,
  type LayoutBox,
  type RoadmapLayout,
} from './roadmap-layout'

function node(patch: Partial<RoadmapNode> & Pick<RoadmapNode, 'key'>): RoadmapNode {
  return { title: patch.key, kind: 'main', body: '', links: [], resources: [], ...patch }
}

const topic = (key: string, parent: string, patch: Partial<RoadmapNode> = {}) =>
  node({ key, kind: 'topic', parent, ...patch })

/** A spine of `mains` blocks, each with `topics` topics, and two subtopics on every first topic. */
function sample(mains: number, topics: number): RoadmapNode[] {
  const nodes: RoadmapNode[] = []
  for (let m = 0; m < mains; m++) {
    const key = `m${String(m)}`
    nodes.push(node({ key, title: m % 2 === 0 ? 'Um bloco principal de título longo' : key }))
    for (let t = 0; t < topics; t++) {
      const child = `${key}-t${String(t)}`
      nodes.push(topic(child, key))
      if (t === 0) nodes.push(topic(`${child}-a`, child), topic(`${child}-b`, child))
    }
  }
  return nodes
}

function overlapping(layout: RoadmapLayout): string[] {
  const boxes = [...layout.boxes.entries()]
  const hits: string[] = []
  const meet = (a: LayoutBox, b: LayoutBox) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  boxes.forEach(([key, box], index) => {
    for (const [other, next] of boxes.slice(index + 1))
      if (meet(box, next)) hits.push(`${key}/${other}`)
  })
  return hits
}

describe('layoutRoadmap', () => {
  it('puts the spine down the middle and the topics on both sides, without overlaps', () => {
    const nodes = sample(5, 4)
    const layout = layoutRoadmap({ nodes })
    expect(layout.boxes.size).toBe(nodes.length)
    expect(overlapping(layout)).toEqual([])
    const mains = nodes
      .filter((item) => item.kind === 'main')
      .map((item) => layout.boxes.get(item.key))
    for (const box of mains) {
      expect(box?.side).toBe('center')
      expect((box?.x ?? 0) + (box?.width ?? 0) / 2).toBe(0)
    }
    // Down the page, in order.
    const tops = mains.map((box) => box?.y ?? 0)
    expect(tops).toEqual([...tops].sort((a, b) => a - b))
    // Topics alternate sides; subtopics further out, on their topic's side.
    expect(layout.boxes.get('m0-t0')?.side).toBe('right')
    expect(layout.boxes.get('m0-t1')?.side).toBe('left')
    const first = layout.boxes.get('m0-t0')
    const sub = layout.boxes.get('m0-t0-a')
    expect(sub?.side).toBe('right')
    expect(sub?.depth).toBe(2)
    expect((sub?.x ?? 0) > (first?.x ?? 0) + (first?.width ?? 0)).toBe(true)
    const left = layout.boxes.get('m0-t1')
    expect((left?.x ?? 0) + (left?.width ?? 0)).toBeLessThan(-(LAYOUT.mainWidth / 2))
    // A main block sits in the middle of its topics.
    const main = layout.boxes.get('m1')
    const beside = ['m1-t0', 'm1-t2'].map((key) => layout.boxes.get(key))
    const top = Math.min(...beside.map((box) => box?.y ?? 0))
    const bottom = Math.max(...beside.map((box) => (box?.y ?? 0) + (box?.height ?? 0)))
    expect((main?.y ?? 0) + (main?.height ?? 0) / 2).toBeCloseTo((top + bottom) / 2)
    expect(layout.bounds.width).toBeGreaterThan(LAYOUT.mainWidth)
  })

  it('is deterministic', () => {
    const nodes = sample(4, 3)
    const a = layoutRoadmap({ nodes })
    const b = layoutRoadmap({ nodes: structuredClone(nodes) })
    expect([...a.boxes.entries()]).toEqual([...b.boxes.entries()])
  })

  it('follows a side given, and balances the rest', () => {
    const nodes = [
      node({ key: 'm' }),
      topic('a', 'm', { side: 'left' }),
      topic('b', 'm', { side: 'left' }),
      topic('c', 'm'),
      topic('d', 'm'),
    ]
    const layout = layoutRoadmap({ nodes })
    expect(['a', 'b', 'c', 'd'].map((key) => layout.boxes.get(key)?.side)).toEqual([
      'left',
      'left',
      'right',
      'right',
    ])
    expect(overlapping(layout)).toEqual([])
  })

  it('keeps saved positions and fits the other blocks in without overlaps', () => {
    const nodes = sample(3, 3)
    const full = layoutRoadmap({ nodes })
    const moved = nodes.map((item) =>
      item.key === 'm0-t0'
        ? { ...item, position: { x: 900, y: 0 } }
        : item.key === 'm1'
          ? { ...item, position: { x: -120, y: 40 } }
          : item,
    )
    const layout = layoutRoadmap({ nodes: moved })
    expect(layout.boxes.get('m0-t0')).toMatchObject({
      x: 900,
      y: 0,
      placed: 'saved',
      side: 'right',
    })
    expect(layout.boxes.get('m1')).toMatchObject({
      x: -120,
      y: 40,
      placed: 'saved',
      side: 'center',
    })
    expect(layout.boxes.get('m2')?.placed).toBe('auto')
    // Subtopics follow their topic.
    const sub = layout.boxes.get('m0-t0-a')
    const fullSub = full.boxes.get('m0-t0-a')
    const fullTopic = full.boxes.get('m0-t0')
    expect((sub?.x ?? 0) - 900).toBe((fullSub?.x ?? 0) - (fullTopic?.x ?? 0))
    expect(overlapping(layout)).toEqual([])
    expect([...layoutRoadmap({ nodes: moved }).boxes]).toEqual([...layout.boxes])
  })

  it('places blocks outside the tree under the spine, and an empty roadmap', () => {
    const layout = layoutRoadmap({
      nodes: [node({ key: 'm' }), topic('x', 'gone'), node({ key: 'n', kind: 'topic' })],
    })
    expect(layout.boxes.get('x')?.side).toBe('center')
    expect((layout.boxes.get('x')?.y ?? 0) > (layout.boxes.get('m')?.y ?? 0)).toBe(true)
    expect(overlapping(layout)).toEqual([])
    expect(layoutRoadmap({ nodes: [] })).toEqual({
      boxes: new Map(),
      bounds: { x: 0, y: 0, width: 0, height: 0 },
    })
  })

  it('takes sizes and gaps from the caller', () => {
    const nodes = [node({ key: 'm' }), topic('a', 'm'), topic('b', 'm')]
    const layout = layoutRoadmap(
      { nodes },
      { size: () => ({ width: 100, height: 30 }), gapX: 10, gapY: 5, bandGap: 0 },
    )
    expect(layout.boxes.get('m')).toMatchObject({ x: -50, width: 100, height: 30 })
    expect(layout.boxes.get('a')).toMatchObject({ x: 60, side: 'right' })
    expect(layout.boxes.get('b')).toMatchObject({ x: -160, side: 'left' })
  })

  it('estimates a block by its title', () => {
    expect(nodeSize(node({ key: 'a', title: 'curto' }))).toEqual({ width: 240, height: 44 })
    expect(nodeSize(node({ key: 'a', kind: 'topic', title: 'x'.repeat(30) }))).toEqual({
      width: 200,
      height: 64,
    })
    expect(nodeSize(node({ key: 'a', title: 'x'.repeat(500) })).height).toBe(84)
  })
})
