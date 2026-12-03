import { describe, expect, it } from 'vitest'
import { checkRoadmap, readRoadmap, roadmapEdges, serializeRoadmap, type Roadmap } from '@/vault'
import {
  addMain,
  addTopic,
  canMoveUnder,
  clearPositions,
  defaultStyle,
  hasPositions,
  lineBetween,
  moveNodes,
  moveUnder,
  placeNew,
  removeLine,
  removeNodes,
  renameNode,
  setLine,
  snap,
  subtree,
  uniqueKey,
  updateNode,
} from './roadmap-edit'

function node(key: string, kind: 'main' | 'topic', parent?: string) {
  return {
    key,
    title: (key[0] ?? '').toUpperCase() + key.slice(1),
    kind,
    body: '',
    links: [],
    resources: [],
    ...(parent === undefined ? {} : { parent }),
  }
}

// Fundamentos (variaveis, tipos (listas)), Funcoes (escopo), Classes
const BASE: Roadmap = {
  description: '',
  nodes: [
    node('fundamentos', 'main'),
    node('variaveis', 'topic', 'fundamentos'),
    node('tipos', 'topic', 'fundamentos'),
    node('listas', 'topic', 'tipos'),
    node('funcoes', 'main'),
    node('escopo', 'topic', 'funcoes'),
    node('classes', 'main'),
  ],
  edges: [],
  extraLines: [],
}

const keys = (roadmap: Roadmap) => roadmap.nodes.map((item) => item.key)

describe('roadmap edits', () => {
  it('snaps to the grid without a negative zero', () => {
    expect(snap(7)).toBe(0)
    expect(snap(9)).toBe(16)
    expect(snap(-7)).toBe(0)
    expect(Object.is(snap(-7), -0)).toBe(false)
    expect(snap(-25)).toBe(-32)
    expect(snap(5e9)).toBe(1_000_000)
  })

  it('finds free keys and the blocks under a block', () => {
    expect(uniqueKey(BASE, 'Tipos')).toBe('tipos-2')
    expect(uniqueKey(BASE, 'Tipos', 'tipos')).toBe('tipos')
    expect(uniqueKey(BASE, 'Novo bloco')).toBe('novo-bloco')
    expect(subtree(BASE, 'fundamentos')).toEqual(['fundamentos', 'variaveis', 'tipos', 'listas'])
    expect(subtree(BASE, 'classes')).toEqual(['classes'])
  })

  it('adds main blocks on the spine, after a block and its topics, first or last', () => {
    const after = addMain(BASE, { title: 'Novo bloco', after: 'fundamentos' })
    expect(after.key).toBe('novo-bloco')
    expect(keys(after.roadmap).slice(3, 6)).toEqual(['listas', 'novo-bloco', 'funcoes'])
    const last = addMain(BASE, { title: 'Fim', position: { x: 16, y: 32 } })
    expect(keys(last.roadmap).at(-1)).toBe('fim')
    expect(last.roadmap.nodes.at(-1)?.position).toEqual({ x: 16, y: 32 })
    expect(keys(addMain(BASE, { title: 'Início', first: true }).roadmap)[0]).toBe('inicio')
    expect(keys(addMain(BASE, { title: 'X', after: 'sumiu' }).roadmap).at(-1)).toBe('x')
    expect(BASE.nodes).toHaveLength(7)
  })

  it('adds topics under a block, on a side, or right after a sibling', () => {
    const left = addTopic(BASE, { parent: 'fundamentos', title: 'Laços', side: 'left' })
    expect(left.roadmap.nodes.find((item) => item.key === 'lacos')).toMatchObject({
      kind: 'topic',
      parent: 'fundamentos',
      side: 'left',
    })
    expect(keys(left.roadmap).indexOf('lacos')).toBe(4)
    const sibling = addTopic(BASE, { parent: 'fundamentos', title: 'Nomes', after: 'variaveis' })
    expect(keys(sibling.roadmap).slice(1, 3)).toEqual(['variaveis', 'nomes'])
    // A side only means something beside a main block.
    const sub = addTopic(BASE, {
      parent: 'tipos',
      title: 'Tuplas',
      side: 'right',
      position: { x: 1, y: 2 },
    })
    const tuplas = sub.roadmap.nodes.find((item) => item.key === 'tuplas')
    expect(tuplas?.side).toBeUndefined()
    expect(tuplas?.position).toEqual({ x: 1, y: 2 })
    expect(() => addTopic(BASE, { parent: 'sumiu', title: 'X' })).toThrow()
  })

  it('renames keeping the key, or following the name for a block not saved yet', () => {
    const kept = renameNode(BASE, 'tipos', 'Tipos de dados')
    expect(kept.key).toBe('tipos')
    expect(kept.roadmap.nodes.find((item) => item.key === 'tipos')?.title).toBe('Tipos de dados')
    // The file writes the old key out, so it reads back the same.
    const text = serializeRoadmap(kept.roadmap)
    expect(text).toContain('- Tipos de dados ^tipos')
    expect(readRoadmap(text).roadmap.nodes.map((item) => item.key)).toEqual(keys(BASE))

    const linked = setLine(BASE, 'tipos', 'classes', 'dotted')
    const followed = renameNode(linked, 'tipos', 'Coleções', true)
    expect(followed.key).toBe('colecoes')
    expect(followed.roadmap.nodes.find((item) => item.key === 'listas')?.parent).toBe('colecoes')
    expect(followed.roadmap.edges).toEqual([{ from: 'colecoes', to: 'classes', style: 'dotted' }])
    expect(renameNode(BASE, 'tipos', 'Tipos', true).roadmap.nodes[2]?.key).toBe('tipos')
  })

  it('changes a block’s text, items, resources and side', () => {
    let next = updateNode(BASE, 'variaveis', {
      body: 'Nomes e valores.',
      links: [{ target: 'Variáveis' }],
      resources: [{ title: 'Docs', url: 'https://docs.python.org/3/' }],
      side: 'right',
    })
    const changed = next.nodes.find((item) => item.key === 'variaveis')
    expect(changed).toMatchObject({ body: 'Nomes e valores.', side: 'right' })
    expect(changed?.links).toHaveLength(1)
    next = updateNode(next, 'variaveis', { side: null })
    expect(next.nodes.find((item) => item.key === 'variaveis')?.side).toBeUndefined()
    expect(next.nodes[0]).toBe(BASE.nodes[0])
    expect(checkRoadmap(next)).toEqual([])
  })

  it('removes blocks with everything under them and their lines', () => {
    const linked = setLine(
      setLine(BASE, 'listas', 'escopo', 'solid'),
      'funcoes',
      'classes',
      'dotted',
    )
    const next = removeNodes(linked, ['tipos', 'funcoes'])
    expect(keys(next)).toEqual(['fundamentos', 'variaveis', 'classes'])
    expect(next.edges).toEqual([])
    expect(checkRoadmap(next)).toEqual([])
  })

  it('moves blocks to whole positions and clears them', () => {
    const moved = moveNodes(BASE, new Map([['tipos', { x: 10.4, y: -3.6 }]]))
    expect(moved.nodes.find((item) => item.key === 'tipos')?.position).toEqual({ x: 10, y: -4 })
    expect(hasPositions(moved)).toBe(true)
    const cleared = clearPositions(moved)
    expect(hasPositions(cleared)).toBe(false)
    expect(cleared.nodes[0]).toBe(moved.nodes[0])
  })

  it('links two blocks, restyles the tree’s own lines, and removes added lines', () => {
    expect(lineBetween(BASE, 'fundamentos', 'funcoes')).toBe('tree')
    expect(lineBetween(BASE, 'tipos', 'fundamentos')).toBe('tree')
    expect(lineBetween(BASE, 'variaveis', 'escopo')).toBeNull()
    expect(defaultStyle(BASE, 'fundamentos', 'classes')).toBe('solid')
    expect(defaultStyle(BASE, 'fundamentos', 'tipos')).toBe('dotted')

    const added = setLine(BASE, 'variaveis', 'escopo', 'dotted')
    expect(added.edges).toEqual([{ from: 'variaveis', to: 'escopo', style: 'dotted' }])
    expect(lineBetween(added, 'escopo', 'variaveis')).toBe('extra')
    const restyled = setLine(added, 'escopo', 'variaveis', 'solid')
    expect(restyled.edges).toEqual([{ from: 'variaveis', to: 'escopo', style: 'solid' }])
    expect(removeLine(restyled, 'escopo', 'variaveis').edges).toEqual([])

    // The tree's line between a block and its topic: a style other than its own is written,
    // its own style needs nothing.
    const tree = setLine(BASE, 'fundamentos', 'tipos', 'solid')
    expect(tree.edges).toEqual([{ from: 'fundamentos', to: 'tipos', style: 'solid' }])
    expect(roadmapEdges(tree).find((edge) => edge.to === 'tipos')?.style).toBe('solid')
    expect(setLine(tree, 'tipos', 'fundamentos', 'dotted').edges).toEqual([])

    expect(setLine(BASE, 'tipos', 'tipos', 'solid')).toBe(BASE)
    expect(setLine(BASE, 'tipos', 'sumiu', 'solid')).toBe(BASE)
  })

  it('moves a block to another place in the tree', () => {
    expect(canMoveUnder(BASE, 'tipos', 'listas')).toBe(false)
    expect(canMoveUnder(BASE, 'tipos', 'funcoes')).toBe(true)
    expect(canMoveUnder(BASE, 'tipos', null)).toBe(true)
    expect(canMoveUnder(BASE, 'sumiu', null)).toBe(false)
    expect(canMoveUnder(BASE, 'tipos', 'sumiu')).toBe(false)

    const under = moveUnder(BASE, 'tipos', 'funcoes')
    expect(keys(under)).toEqual([
      'fundamentos',
      'variaveis',
      'funcoes',
      'escopo',
      'tipos',
      'listas',
      'classes',
    ])
    expect(under.nodes.find((item) => item.key === 'tipos')?.parent).toBe('funcoes')
    expect(checkRoadmap(under)).toEqual([])

    const spine = moveUnder(setLine(BASE, 'fundamentos', 'tipos', 'solid'), 'tipos', null)
    const tipos = spine.nodes.find((item) => item.key === 'tipos')
    expect(tipos?.kind).toBe('main')
    expect(tipos?.parent).toBeUndefined()
    expect(keys(spine).slice(-2)).toEqual(['tipos', 'listas'])
    expect(spine.edges).toEqual([])
    expect(checkRoadmap(spine)).toEqual([])

    const topic = moveUnder(BASE, 'classes', 'variaveis')
    expect(topic.nodes.find((item) => item.key === 'classes')).toMatchObject({
      kind: 'topic',
      parent: 'variaveis',
    })
    expect(moveUnder(BASE, 'tipos', 'fundamentos')).toBe(BASE)
    expect(moveUnder(BASE, 'tipos', 'listas')).toBe(BASE)
  })

  it('places a block made on the canvas on the spine or beside the nearest main block', () => {
    const boxes = new Map([
      ['fundamentos', { x: -120, y: 0, width: 240, height: 44 }],
      ['funcoes', { x: -120, y: 200, width: 240, height: 44 }],
      ['classes', { x: -120, y: 400, width: 240, height: 44 }],
    ])
    const size = { main: { width: 240, height: 44 }, topic: { width: 200, height: 44 } }
    expect(placeNew(BASE, boxes, { x: 10, y: 300 }, size)).toEqual({
      kind: 'main',
      after: 'funcoes',
      first: false,
      position: { x: -112, y: 272 },
    })
    expect(placeNew(BASE, boxes, { x: 0, y: -100 }, size)).toMatchObject({
      kind: 'main',
      after: null,
      first: true,
    })
    expect(placeNew(BASE, boxes, { x: -400, y: 190 }, size)).toEqual({
      kind: 'topic',
      parent: 'funcoes',
      side: 'left',
      position: { x: -496, y: 176 },
    })
    expect(placeNew(BASE, boxes, { x: 400, y: 10 }, size)).toMatchObject({
      kind: 'topic',
      parent: 'fundamentos',
      side: 'right',
    })
    const empty: Roadmap = { description: '', nodes: [], edges: [], extraLines: [] }
    expect(placeNew(empty, new Map(), { x: 500, y: 500 }, size)).toMatchObject({
      kind: 'main',
      after: null,
      first: false,
    })
  })
})
