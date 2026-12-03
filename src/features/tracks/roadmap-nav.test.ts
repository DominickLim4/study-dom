import { describe, expect, it } from 'vitest'
import { layoutRoadmap, type Roadmap } from '@/vault'
import { isNavKey, moveFrom, nodeLabel, readingOrder, treePlaces } from './roadmap-nav'

function node(key: string, kind: 'main' | 'topic', parent?: string, side?: 'left' | 'right') {
  return {
    key,
    title: key,
    kind,
    body: '',
    links: [],
    resources: [],
    ...(parent === undefined ? {} : { parent }),
    ...(side === undefined ? {} : { side }),
  }
}

// a: left (l1 > l1a), right (r1, r2); b; and an orphan whose parent is gone.
const ROADMAP: Roadmap = {
  description: '',
  nodes: [
    node('a', 'main'),
    node('r1', 'topic', 'a', 'right'),
    node('l1', 'topic', 'a', 'left'),
    node('b', 'main'),
    node('l1a', 'topic', 'l1'),
    node('r2', 'topic', 'a', 'right'),
    node('orphan', 'topic', 'gone'),
  ],
  edges: [],
  extraLines: [],
}

describe('keyboard order of a roadmap', () => {
  it('reads each main block and then its topics, depth first; outsiders last', () => {
    expect(readingOrder(ROADMAP)).toEqual(['a', 'r1', 'l1', 'l1a', 'r2', 'b', 'orphan'])
  })

  it('knows each block’s level and place among its siblings', () => {
    const places = treePlaces(ROADMAP)
    expect(places.get('a')).toEqual({
      level: 1,
      parent: null,
      children: ['r1', 'l1', 'r2'],
      position: 1,
      siblings: 3,
    })
    expect(places.get('l1')).toMatchObject({ level: 2, parent: 'a', position: 2, siblings: 3 })
    expect(places.get('l1a')).toMatchObject({ level: 3, parent: 'l1', position: 1, siblings: 1 })
    expect(places.get('orphan')).toMatchObject({ level: 1, position: 3, siblings: 3 })
  })

  it('moves up and down in reading order, and sideways along the drawing', () => {
    const { boxes } = layoutRoadmap(ROADMAP)
    const go = (from: string, key: Parameters<typeof moveFrom>[3]) =>
      moveFrom(ROADMAP, boxes, from, key)
    expect(go('a', 'ArrowDown')).toBe('r1')
    expect(go('r1', 'ArrowUp')).toBe('a')
    expect(go('a', 'ArrowUp')).toBeNull()
    expect(go('orphan', 'ArrowDown')).toBeNull()
    expect(go('l1', 'Home')).toBe('a')
    expect(go('a', 'End')).toBe('orphan')
    expect(go('a', 'ArrowRight')).toBe('r1')
    expect(go('a', 'ArrowLeft')).toBe('l1')
    expect(go('l1', 'ArrowLeft')).toBe('l1a')
    expect(go('l1a', 'ArrowRight')).toBe('l1')
    expect(go('l1', 'ArrowRight')).toBe('a')
    expect(go('r2', 'ArrowLeft')).toBe('a')
    expect(go('r2', 'ArrowRight')).toBeNull()
    expect(go('b', 'ArrowLeft')).toBeNull()
    expect(go('sumiu', 'ArrowDown')).toBe('a')
    expect(moveFrom(ROADMAP, new Map(), 'orphan-x', 'ArrowLeft')).toBe('a')
    expect(moveFrom(ROADMAP, new Map(), 'a', 'ArrowLeft')).toBeNull()
  })

  it('tells navigation keys apart and names a block', () => {
    expect(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].every(isNavKey)).toBe(
      true,
    )
    expect(isNavKey('Enter')).toBe(false)
    expect(nodeLabel('Variáveis', 'done', false)).toBe('Bloco: Variáveis, feito')
    expect(nodeLabel('Laços', 'doing', true)).toBe('Bloco: Laços, próximo, estudando')
    expect(nodeLabel('Tipos', 'skip', false)).toBe('Bloco: Tipos, pulado')
    expect(nodeLabel(' ', null, false)).toBe('Bloco: sem nome')
  })
})
