import type { RoadmapNode } from './roadmap-format'

// Where each block of a roadmap goes on the canvas, for the blocks the person has not placed: the
// spine of main blocks down the middle, each main block's topics beside it on the left and on the
// right, their subtopics in further columns outward. Pure and deterministic; nothing computed here
// is ever written to the file (only a position the person sets is, see RoadmapNode.position).

export interface LayoutSize {
  width: number
  height: number
}

/** Where a block is drawn: its top-left corner and size, in canvas units. */
export interface LayoutBox extends LayoutSize {
  x: number
  y: number
  /** 'center' for a main block (and a block outside the tree), else its side of the spine. */
  side: 'left' | 'right' | 'center'
  /** 'saved': the block's own position; 'auto': placed here. */
  placed: 'saved' | 'auto'
  /** 0 for a main block, 1 for its topics, 2 for their subtopics… */
  depth: number
}

export interface RoadmapLayout {
  /** By block key, every block of the roadmap. */
  boxes: Map<string, LayoutBox>
  /** The smallest rectangle around every box (all 0 for no block). */
  bounds: { x: number; y: number; width: number; height: number }
}

export interface LayoutOptions {
  /** The size of a block as drawn; nodeSize when absent. */
  size?: (node: RoadmapNode) => LayoutSize
  /** Between the spine and the first column of topics, and between columns. */
  gapX?: number
  /** Between topics stacked in a column. */
  gapY?: number
  /** Between one main block's band (it and its topics) and the next. */
  bandGap?: number
}

/** The sizes nodeSize estimates and the gaps layoutRoadmap uses by default. */
export const LAYOUT = {
  mainWidth: 240,
  topicWidth: 200,
  /** Characters of a title per line, main block and topic. */
  mainChars: 26,
  topicChars: 21,
  lineHeight: 20,
  padding: 12,
  maxLines: 3,
  gapX: 64,
  gapY: 12,
  bandGap: 40,
} as const

/** A block's size estimated from its title: a fixed width, one to three lines of text. */
export function nodeSize(node: RoadmapNode): LayoutSize {
  const main = node.kind === 'main'
  const chars = main ? LAYOUT.mainChars : LAYOUT.topicChars
  const lines = Math.min(LAYOUT.maxLines, Math.max(1, Math.ceil(node.title.length / chars)))
  return {
    width: main ? LAYOUT.mainWidth : LAYOUT.topicWidth,
    height: LAYOUT.padding * 2 + lines * LAYOUT.lineHeight,
  }
}

interface Placed {
  node: RoadmapNode
  size: LayoutSize
  depth: number
  side: LayoutBox['side']
  x: number
  y: number
}

function overlaps(a: LayoutBox, b: LayoutBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/**
 * Places every block of `roadmap`. With no saved position anywhere, the whole roadmap is laid out:
 * main blocks down the spine (centered on x = 0) in order, each in a band as tall as it and its
 * topics; topics with a `side` go there, the others to the side with less height so far (right on
 * a tie), each topic centered beside its subtopics. Nothing overlaps.
 *
 * Blocks with a saved position keep it. A block without one is put where the full layout puts it
 * relative to its parent (a main block: to the main block before it), then moved down until it
 * overlaps nothing placed before it. Blocks outside the tree (a topic whose parent is missing) go
 * in a column under the spine. The same roadmap and options always give the same layout.
 */
export function layoutRoadmap(
  roadmap: { nodes: readonly RoadmapNode[] },
  options: LayoutOptions = {},
): RoadmapLayout {
  const sizeOf = options.size ?? nodeSize
  const gapX = options.gapX ?? LAYOUT.gapX
  const gapY = options.gapY ?? LAYOUT.gapY
  const bandGap = options.bandGap ?? LAYOUT.bandGap

  const keys = new Set(roadmap.nodes.map((node) => node.key))
  const children = new Map<string, RoadmapNode[]>()
  for (const node of roadmap.nodes) {
    if (node.kind !== 'topic' || node.parent === undefined || !keys.has(node.parent)) continue
    const list = children.get(node.parent) ?? []
    list.push(node)
    children.set(node.parent, list)
  }
  const mains = roadmap.nodes.filter((node) => node.kind === 'main')

  // Depth of each block reached from a main block; the rest is outside the tree.
  const depth = new Map<string, number>()
  const sizes = new Map<string, LayoutSize>()
  const walk = (node: RoadmapNode, level: number) => {
    if (depth.has(node.key)) return
    depth.set(node.key, level)
    sizes.set(node.key, sizeOf(node))
    for (const child of children.get(node.key) ?? []) walk(child, level + 1)
  }
  for (const main of mains) walk(main, 0)
  const outside = roadmap.nodes.filter((node) => !depth.has(node.key))
  for (const node of outside) sizes.set(node.key, sizeOf(node))
  const size = (node: RoadmapNode): LayoutSize => sizes.get(node.key) ?? sizeOf(node)

  // Column widths: the widest block at each depth, the spine as wide as its widest block.
  const widths: number[] = []
  for (const node of roadmap.nodes) {
    const level = depth.get(node.key) ?? 0
    widths[level] = Math.max(widths[level] ?? 0, size(node).width)
  }
  const half = (widths[0] ?? 0) / 2
  const columnStart: number[] = [0]
  for (let level = 1; level < widths.length; level++) {
    columnStart[level] =
      level === 1 ? half + gapX : (columnStart[level - 1] ?? 0) + (widths[level - 1] ?? 0) + gapX
  }

  const heights = new Map<string, number>()
  const subtree = (node: RoadmapNode): number => {
    const known = heights.get(node.key)
    if (known !== undefined) return known
    const list = children.get(node.key) ?? []
    const below =
      list.reduce((sum, child) => sum + subtree(child), 0) + gapY * Math.max(0, list.length - 1)
    const height = Math.max(size(node).height, below)
    heights.set(node.key, height)
    return height
  }

  const auto = new Map<string, Placed>()
  const place = (node: RoadmapNode, side: 'left' | 'right', top: number) => {
    const level = depth.get(node.key) ?? 1
    const { width, height } = size(node)
    const height_ = subtree(node)
    const start = columnStart[level] ?? 0
    auto.set(node.key, {
      node,
      size: { width, height },
      depth: level,
      side,
      x: side === 'right' ? start : -start - width,
      y: top + (height_ - height) / 2,
    })
    const list = children.get(node.key) ?? []
    const below =
      list.reduce((sum, child) => sum + subtree(child), 0) + gapY * Math.max(0, list.length - 1)
    let at = top + (height_ - below) / 2
    for (const child of list) {
      place(child, side, at)
      at += subtree(child) + gapY
    }
  }

  let bandTop = 0
  for (const main of mains) {
    const sides: Record<'left' | 'right', RoadmapNode[]> = { left: [], right: [] }
    const load = { left: 0, right: 0 }
    for (const topic of children.get(main.key) ?? []) {
      const side = topic.side ?? (load.left < load.right ? 'left' : 'right')
      sides[side].push(topic)
      load[side] += subtree(topic) + (sides[side].length > 1 ? gapY : 0)
    }
    const { width, height } = size(main)
    const band = Math.max(height, load.left, load.right)
    auto.set(main.key, {
      node: main,
      size: { width, height },
      depth: 0,
      side: 'center',
      x: -width / 2,
      y: bandTop + (band - height) / 2,
    })
    for (const side of ['left', 'right'] as const) {
      let at = bandTop + (band - load[side]) / 2
      for (const topic of sides[side]) {
        place(topic, side, at)
        at += subtree(topic) + gapY
      }
    }
    bandTop += band + bandGap
  }
  for (const node of outside) {
    const { width, height } = size(node)
    auto.set(node.key, {
      node,
      size: { width, height },
      depth: 0,
      side: 'center',
      x: -width / 2,
      y: bandTop,
    })
    bandTop += height + gapY
  }

  const boxes = new Map<string, LayoutBox>()
  const boxOf = (placed: Placed, x: number, y: number, how: LayoutBox['placed']): LayoutBox => ({
    x,
    y,
    width: placed.size.width,
    height: placed.size.height,
    side: placed.side,
    placed: how,
    depth: placed.depth,
  })
  const order = [...auto.values()]
  if (!roadmap.nodes.some((node) => node.position !== undefined)) {
    for (const placed of order)
      boxes.set(placed.node.key, boxOf(placed, placed.x, placed.y, 'auto'))
    return { boxes, bounds: boundsOf(boxes) }
  }

  // Saved positions first; then each other block, in reading order, near its anchor.
  const fixed: LayoutBox[] = []
  for (const placed of order) {
    const position = placed.node.position
    if (position === undefined) continue
    const side: LayoutBox['side'] =
      placed.depth === 0 ? 'center' : position.x + placed.size.width / 2 < 0 ? 'left' : 'right'
    const box = { ...boxOf(placed, position.x, position.y, 'saved'), side }
    boxes.set(placed.node.key, box)
    fixed.push(box)
  }
  const reading = roadmap.nodes.filter((node) => auto.has(node.key))
  let previousMain: string | null = null
  for (const node of reading) {
    const placed = auto.get(node.key)
    if (placed === undefined) continue
    const anchor =
      node.kind === 'topic' && node.parent !== undefined && depth.has(node.key)
        ? node.parent
        : previousMain
    if (node.kind === 'main') previousMain = node.key
    if (node.position !== undefined) continue
    const from = anchor === null ? undefined : auto.get(anchor)
    const to = anchor === null ? undefined : boxes.get(anchor)
    const box = boxOf(
      placed,
      from !== undefined && to !== undefined ? to.x + placed.x - from.x : placed.x,
      from !== undefined && to !== undefined ? to.y + placed.y - from.y : placed.y,
      'auto',
    )
    for (let moves = 0; moves <= fixed.length; moves++) {
      const hit = fixed.filter((other) => overlaps(box, other))
      if (hit.length === 0) break
      box.y = Math.max(...hit.map((other) => other.y + other.height)) + gapY
    }
    boxes.set(node.key, box)
    fixed.push(box)
  }
  return { boxes, bounds: boundsOf(boxes) }
}

function boundsOf(boxes: ReadonlyMap<string, LayoutBox>): RoadmapLayout['bounds'] {
  if (boxes.size === 0) return { x: 0, y: 0, width: 0, height: 0 }
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const box of boxes.values()) {
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.width)
    bottom = Math.max(bottom, box.y + box.height)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}
