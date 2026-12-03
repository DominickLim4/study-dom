import {
  MAX_POSITION,
  roadmapEdges,
  slugKey,
  type Roadmap,
  type RoadmapEdgeStyle,
  type RoadmapLink,
  type RoadmapNode,
  type RoadmapResource,
  type RoadmapSide,
} from '@/vault'

// What the roadmap editor does to a roadmap, one pure step at a time: add a block, rename it,
// move it, link two blocks, delete. Every step returns a new Roadmap (the old one is never
// changed), so the editor's undo is a list of the roadmaps it has been. Keys stay as they are,
// except for a block made in this session and not yet saved, which follows its new name.

/** The grid blocks snap to while dragged, in canvas units. */
export const GRID = 16

/** `value` on the grid, within the positions a file can hold. */
export function snap(value: number, grid = GRID): number {
  const snapped = Math.round(value / grid) * grid
  return Math.max(-MAX_POSITION, Math.min(MAX_POSITION, snapped)) + 0
}

/** A key for a block named `title` no other block of `roadmap` has (but `except`). */
export function uniqueKey(roadmap: Roadmap, title: string, except?: string): string {
  const used = new Set(roadmap.nodes.map((node) => node.key))
  if (except !== undefined) used.delete(except)
  const base = slugKey(title)
  let key = base
  for (let number = 2; used.has(key); number++) key = `${base}-${String(number)}`
  return key
}

/** The block `key` and every block under it, in the roadmap's order. */
export function subtree(roadmap: Roadmap, key: string): string[] {
  const below = new Set([key])
  // Topics come after their parent in reading order, but not always in the list: go until stable.
  for (let grew = true; grew;) {
    grew = false
    for (const node of roadmap.nodes) {
      if (!below.has(node.key) && node.parent !== undefined && below.has(node.parent)) {
        below.add(node.key)
        grew = true
      }
    }
  }
  return roadmap.nodes.filter((node) => below.has(node.key)).map((node) => node.key)
}

/** The index in `roadmap.nodes` right after the block `key` and every block under it. */
function afterSubtree(roadmap: Roadmap, key: string): number {
  const keys = new Set(subtree(roadmap, key))
  let last = -1
  roadmap.nodes.forEach((node, index) => {
    if (keys.has(node.key)) last = index
  })
  return last + 1
}

function insert(roadmap: Roadmap, at: number, node: RoadmapNode): Roadmap {
  const nodes = [...roadmap.nodes]
  nodes.splice(at, 0, node)
  return { ...roadmap, nodes }
}

function blank(key: string, title: string, kind: RoadmapNode['kind']): RoadmapNode {
  return { key, title, kind, body: '', links: [], resources: [] }
}

export interface Added {
  roadmap: Roadmap
  key: string
}

/**
 * A new main block on the spine: right after the main block `after` (and its topics), or at the
 * end; at `position` when given.
 */
export function addMain(
  roadmap: Roadmap,
  input: {
    title: string
    after?: string | null
    /** Before every other block. */
    first?: boolean
    position?: { x: number; y: number }
  },
): Added {
  const key = uniqueKey(roadmap, input.title)
  const node = blank(key, input.title, 'main')
  if (input.position !== undefined) node.position = { ...input.position }
  const after = input.after ?? null
  const at =
    input.first === true
      ? 0
      : after !== null && roadmap.nodes.some((other) => other.key === after)
        ? afterSubtree(roadmap, after)
        : roadmap.nodes.length
  return { roadmap: insert(roadmap, at, node), key }
}

/**
 * A new topic under the block `parent`: after its last topic, or right after the topic `after`
 * (a sibling below it); on `side` of the spine when the parent is a main block.
 */
export function addTopic(
  roadmap: Roadmap,
  input: {
    parent: string
    title: string
    side?: RoadmapSide
    after?: string
    position?: { x: number; y: number }
  },
): Added {
  const parent = roadmap.nodes.find((node) => node.key === input.parent)
  if (parent === undefined) throw new Error(`no block "${input.parent}"`)
  const key = uniqueKey(roadmap, input.title)
  const node = blank(key, input.title, 'topic')
  node.parent = parent.key
  if (input.side !== undefined && parent.kind === 'main') node.side = input.side
  if (input.position !== undefined) node.position = { ...input.position }
  const at =
    input.after !== undefined && roadmap.nodes.some((other) => other.key === input.after)
      ? afterSubtree(roadmap, input.after)
      : afterSubtree(roadmap, parent.key)
  return { roadmap: insert(roadmap, at, node), key }
}

function rekey(roadmap: Roadmap, from: string, to: string): Roadmap {
  if (from === to) return roadmap
  return {
    ...roadmap,
    nodes: roadmap.nodes.map((node) => ({
      ...node,
      ...(node.key === from ? { key: to } : {}),
      ...(node.parent === from ? { parent: to } : {}),
    })),
    edges: roadmap.edges.map((edge) => ({
      ...edge,
      from: edge.from === from ? to : edge.from,
      to: edge.to === from ? to : edge.to,
    })),
  }
}

/**
 * The block `key` named `title`. Its key stays (the file writes it out when the name no longer
 * gives it), unless `follow`: a block nobody has saved yet takes the key of its new name.
 * Returns the block's key after the change.
 */
export function renameNode(roadmap: Roadmap, key: string, title: string, follow = false): Added {
  const renamed = {
    ...roadmap,
    nodes: roadmap.nodes.map((node) => (node.key === key ? { ...node, title } : node)),
  }
  if (!follow) return { roadmap: renamed, key }
  const next = uniqueKey(renamed, title, key)
  return { roadmap: rekey(renamed, key, next), key: next }
}

/** The block `key` with its text, items, resources or side changed. */
export function updateNode(
  roadmap: Roadmap,
  key: string,
  patch: {
    body?: string
    links?: RoadmapLink[]
    resources?: RoadmapResource[]
    side?: RoadmapSide | null
  },
): Roadmap {
  return {
    ...roadmap,
    nodes: roadmap.nodes.map((node) => {
      if (node.key !== key) return node
      const next: RoadmapNode = { ...node }
      if (patch.body !== undefined) next.body = patch.body
      if (patch.links !== undefined) next.links = patch.links
      if (patch.resources !== undefined) next.resources = patch.resources
      if (patch.side === null) delete next.side
      else if (patch.side !== undefined) next.side = patch.side
      return next
    }),
  }
}

/** Without the blocks `keys`, every block under them, and every line touching them. */
export function removeNodes(roadmap: Roadmap, keys: Iterable<string>): Roadmap {
  const gone = new Set<string>()
  for (const key of keys) for (const below of subtree(roadmap, key)) gone.add(below)
  return {
    ...roadmap,
    nodes: roadmap.nodes.filter((node) => !gone.has(node.key)),
    edges: roadmap.edges.filter((edge) => !gone.has(edge.from) && !gone.has(edge.to)),
  }
}

/** The blocks of `positions` put there (whole numbers). */
export function moveNodes(
  roadmap: Roadmap,
  positions: ReadonlyMap<string, { x: number; y: number }>,
): Roadmap {
  return {
    ...roadmap,
    nodes: roadmap.nodes.map((node) => {
      const at = positions.get(node.key)
      return at === undefined
        ? node
        : { ...node, position: { x: Math.round(at.x), y: Math.round(at.y) } }
    }),
  }
}

/** Every block back where the automatic layout puts it (the sides chosen stay). */
export function clearPositions(roadmap: Roadmap): Roadmap {
  return {
    ...roadmap,
    nodes: roadmap.nodes.map((node) => {
      if (node.position === undefined) return node
      const next = { ...node }
      delete next.position
      return next
    }),
  }
}

/** True when some block has a position of its own. */
export function hasPositions(roadmap: Roadmap): boolean {
  return roadmap.nodes.some((node) => node.position !== undefined)
}

/** The line the tree draws between `a` and `b` (either way), or null. */
function treeLine(roadmap: Roadmap, a: string, b: string) {
  return (
    roadmapEdges({ ...roadmap, edges: [] }).find(
      (edge) => (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a),
    ) ?? null
  )
}

export type LineKind = 'tree' | 'extra'

/** Whether a line joins `a` and `b`: one of the tree's, one added, or none. */
export function lineBetween(roadmap: Roadmap, a: string, b: string): LineKind | null {
  if (treeLine(roadmap, a, b) !== null) return 'tree'
  return roadmap.edges.some(
    (edge) => (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a),
  )
    ? 'extra'
    : null
}

/** The style a new line between two blocks starts with: solid between main blocks, else dotted. */
export function defaultStyle(roadmap: Roadmap, from: string, to: string): RoadmapEdgeStyle {
  const kind = (key: string) => roadmap.nodes.find((node) => node.key === key)?.kind
  return kind(from) === 'main' && kind(to) === 'main' ? 'solid' : 'dotted'
}

const withoutPair = (roadmap: Roadmap, a: string, b: string) =>
  roadmap.edges.filter(
    (edge) => !((edge.from === a && edge.to === b) || (edge.from === b && edge.to === a)),
  )

/**
 * A line from `from` to `to` drawn `style`. Between two blocks the tree already joins, it only
 * sets the style of the tree's line (and the tree's own style needs nothing written). Otherwise
 * it adds the line, or changes the style of the one already there.
 */
export function setLine(
  roadmap: Roadmap,
  from: string,
  to: string,
  style: RoadmapEdgeStyle,
): Roadmap {
  if (from === to) return roadmap
  const keys = new Set(roadmap.nodes.map((node) => node.key))
  if (!keys.has(from) || !keys.has(to)) return roadmap
  const tree = treeLine(roadmap, from, to)
  if (tree !== null) {
    const edges = withoutPair(roadmap, from, to)
    if (style !== tree.style) edges.push({ from: tree.from, to: tree.to, style })
    return { ...roadmap, edges }
  }
  const existing = roadmap.edges.find(
    (edge) => (edge.from === from && edge.to === to) || (edge.from === to && edge.to === from),
  )
  if (existing !== undefined) {
    return {
      ...roadmap,
      edges: roadmap.edges.map((edge) => (edge === existing ? { ...edge, style } : edge)),
    }
  }
  return { ...roadmap, edges: [...roadmap.edges, { from, to, style }] }
}

/**
 * Without the added line between `a` and `b`. A line of the tree cannot go (it is the shape of
 * the roadmap): only its style goes back to the tree's own.
 */
export function removeLine(roadmap: Roadmap, a: string, b: string): Roadmap {
  return { ...roadmap, edges: withoutPair(roadmap, a, b) }
}

/** What a block's place in the tree can change to (see moveUnder). */
export function canMoveUnder(roadmap: Roadmap, key: string, parent: string | null): boolean {
  const node = roadmap.nodes.find((other) => other.key === key)
  if (node === undefined) return false
  if (parent === null) return true
  if (!roadmap.nodes.some((other) => other.key === parent)) return false
  return !subtree(roadmap, key).includes(parent)
}

/**
 * The block `key` (with what is under it) moved in the tree: to the spine as a main block (after
 * the last one) when `parent` is null, else under `parent` as its last topic. Lines of the old
 * tree that were restyled go away with it.
 */
export function moveUnder(roadmap: Roadmap, key: string, parent: string | null): Roadmap {
  if (!canMoveUnder(roadmap, key, parent)) return roadmap
  const node = roadmap.nodes.find((other) => other.key === key)
  if (node === undefined || (node.parent ?? null) === parent) return roadmap
  const moving = new Set(subtree(roadmap, key))
  const rest = roadmap.nodes.filter((other) => !moving.has(other.key))
  const moved = roadmap.nodes
    .filter((other) => moving.has(other.key))
    .map((other) => {
      if (other.key !== key) return other
      const next: RoadmapNode = { ...other, kind: parent === null ? 'main' : 'topic' }
      delete next.side
      if (parent === null) delete next.parent
      else next.parent = parent
      return next
    })
  let at = rest.length
  if (parent !== null) {
    const scratch = { ...roadmap, nodes: rest }
    at = afterSubtree(scratch, parent)
  }
  const nodes = [...rest]
  nodes.splice(at, 0, ...moved)
  const oldParent = node.parent
  const edges =
    oldParent === undefined ? roadmap.edges : withoutPair({ ...roadmap }, oldParent, key)
  return { ...roadmap, nodes, edges }
}

/** Where a block made at a point of the canvas goes in the tree (see placeNew). */
export type NewPlace =
  | { kind: 'main'; after: string | null; first: boolean; position: { x: number; y: number } }
  | { kind: 'topic'; parent: string; side: RoadmapSide; position: { x: number; y: number } }

/**
 * What a block made at `point` (a double click on the empty canvas) is: on the spine (a main
 * block, after the last main block above the point) when the point is in the spine's column or
 * there is no main block yet; else a topic of the nearest main block, on the point's side. The
 * new block is centered on the point, on the grid.
 */
export function placeNew(
  roadmap: Roadmap,
  boxes: ReadonlyMap<string, { x: number; y: number; width: number; height: number }>,
  point: { x: number; y: number },
  size: { main: { width: number; height: number }; topic: { width: number; height: number } },
): NewPlace {
  const mains = roadmap.nodes
    .filter((node) => node.kind === 'main')
    .flatMap((node) => {
      const box = boxes.get(node.key)
      return box === undefined ? [] : [{ key: node.key, box }]
    })
  const at = (width: number, height: number) => ({
    x: snap(point.x - width / 2),
    y: snap(point.y - height / 2),
  })
  let nearest: {
    key: string
    box: { x: number; y: number; width: number; height: number }
  } | null = null
  let best = Infinity
  for (const main of mains) {
    const cx = main.box.x + main.box.width / 2
    const cy = main.box.y + main.box.height / 2
    const distance = Math.hypot(point.x - cx, point.y - cy)
    if (distance < best) {
      best = distance
      nearest = main
    }
  }
  const inSpine =
    nearest === null ||
    Math.abs(point.x - (nearest.box.x + nearest.box.width / 2)) <= nearest.box.width / 2 + GRID * 2
  if (inSpine || nearest === null) {
    const above = mains.filter((main) => main.box.y <= point.y)
    const after = above.length === 0 ? null : (above[above.length - 1]?.key ?? null)
    return {
      kind: 'main',
      after,
      first: mains.length > 0 && after === null,
      position: at(size.main.width, size.main.height),
    }
  }
  const parent = nearest
  return {
    kind: 'topic',
    parent: parent.key,
    side: point.x < parent.box.x + parent.box.width / 2 ? 'left' : 'right',
    position: at(size.topic.width, size.topic.height),
  }
}
