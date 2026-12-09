import {
  progressState,
  type IndexedRoadmapNode,
  type IndexedTrack,
  type ListEntry,
  type Opened,
} from '@/vault'

// The Roadmaps list's own part of organising (see vault/list-view for the search, filter and
// order): when a roadmap was last touched, where it stands, its next block in words, and the
// small picture of its map on the card.

/** The next block of a roadmap, in words: its title and, for a topic, the main block above it. */
export interface RoadmapStep {
  key: string
  title: string
  main?: string
}

export interface RoadmapEntry extends ListEntry {
  track: IndexedTrack
  step: RoadmapStep | null
}

/** The main block a block hangs from (itself for a main block); null when it cannot be found. */
function mainOf(nodes: readonly IndexedRoadmapNode[], start: IndexedRoadmapNode) {
  const byKey = new Map(nodes.map((one) => [one.key, one]))
  let at: IndexedRoadmapNode | undefined = start
  for (let depth = 0; at !== undefined && at.kind !== 'main' && depth < nodes.length; depth++) {
    at = at.parent === undefined ? undefined : byKey.get(at.parent)
  }
  return at ?? null
}

function stepOf(track: IndexedTrack): RoadmapStep | null {
  const key = track.roadmap.next
  const next = key === null ? undefined : track.nodes.find((one) => one.key === key)
  if (next === undefined) return null
  const step: RoadmapStep = { key: next.key, title: next.title }
  const main = mainOf(track.nodes, next)
  if (main !== null && main !== next) step.main = main.title
  return step
}

/** A roadmap as the list shows it; `opened` is what this device remembers of opening it. */
export function roadmapEntry(track: IndexedTrack, opened?: Opened): RoadmapEntry {
  const marked = track.markedAt ?? ''
  const at = opened?.at ?? ''
  const touchedAt = marked > at ? marked : at
  const { done, doing, total } = track.roadmap
  const state = progressState(done, total, touchedAt)
  return {
    track,
    title: track.title,
    words: track.category === undefined ? [track.title] : [track.title, track.category],
    touchedAt,
    state: state === 'new' && doing > 0 ? 'doing' : state,
    share: total > 0 ? Math.min(1, done / total) : 0,
    step: stepOf(track),
  }
}

// ---- the small map -----------------------------------------------------------------------------

/** The picture's own units (an SVG viewBox), wide and low like a card's top. */
export const MINI_MAP = { width: 240, height: 56 } as const

export interface MiniDot {
  key: string
  x: number
  y: number
  r: number
  main: boolean
  status: IndexedRoadmapNode['status']
  next: boolean
}

export interface MiniMap {
  /** The line through the main blocks; null with fewer than one. */
  spine: { x1: number; x2: number; y: number } | null
  /** From a block to each of its topics. */
  links: { x1: number; y1: number; x2: number; y2: number }[]
  dots: MiniDot[]
}

const PAD = 8
/** How far a topic sits from the spine, and a topic of a topic. */
const RING = [0, 14, 23] as const

/**
 * A roadmap's map drawn small, turned on its side: the main blocks along a level spine (as the
 * map's spine runs down), each block's topics alternately above and below it (as the map puts
 * them left and right), a topic's own topics further out on the same side. Only the shape and
 * the states; titles, items and links between distant blocks are left out.
 */
export function miniMap(nodes: readonly IndexedRoadmapNode[], next: string | null): MiniMap {
  if (nodes.length === 0) return { spine: null, links: [], dots: [] }
  const mid = MINI_MAP.height / 2
  const mains = nodes.filter((one) => one.kind === 'main')
  const spineNodes = mains.length === 0 ? nodes : mains
  const gap = spineNodes.length === 1 ? 0 : (MINI_MAP.width - 2 * PAD) / (spineNodes.length - 1)
  const mainR = Math.max(1.6, Math.min(4, (gap || 12) / 3))
  const topicR = Math.max(1.2, mainR * 0.68)

  const placed = new Map<string, { x: number; y: number; side: -1 | 1; depth: number }>()
  const dots: MiniDot[] = []
  const links: MiniMap['links'] = []
  const clampX = (x: number, r: number) => Math.min(MINI_MAP.width - r, Math.max(r, x))

  spineNodes.forEach((one, at) => {
    const x = spineNodes.length === 1 ? MINI_MAP.width / 2 : PAD + at * gap
    placed.set(one.key, { x, y: mid, side: -1, depth: 0 })
  })

  // Topics in reading order, grouped by the block they hang from.
  const children = new Map<string, IndexedRoadmapNode[]>()
  let lastMain: string | undefined = spineNodes[0]?.key
  for (const one of nodes) {
    if (placed.has(one.key)) {
      lastMain = one.key
      continue
    }
    const parent = one.parent ?? lastMain
    if (parent === undefined) continue
    const own = children.get(parent)
    if (own === undefined) children.set(parent, [one])
    else own.push(one)
  }

  const place = (parentKey: string) => {
    const parent = placed.get(parentKey)
    const own = children.get(parentKey) ?? []
    if (parent === undefined || own.length === 0) return
    const depth = Math.min(parent.depth + 1, RING.length - 1)
    const step = Math.max(3, Math.min(8, (gap || 24) / Math.max(2, Math.ceil(own.length / 2) + 1)))
    own.forEach((child, at) => {
      // A main block's topics alternate up and down; a topic's stay on its parent's side.
      const side: -1 | 1 = parent.depth === 0 ? (at % 2 === 0 ? -1 : 1) : parent.side
      const slot = parent.depth === 0 ? Math.floor(at / 2) : at
      const onSide =
        parent.depth === 0 ? Math.ceil((own.length - (side === -1 ? 0 : 1)) / 2) : own.length
      const x = clampX(parent.x + (slot - (onSide - 1) / 2) * step, topicR)
      const y = mid + side * (RING[depth] ?? 0)
      placed.set(child.key, { x, y, side, depth })
      links.push({ x1: parent.x, y1: parent.y, x2: x, y2: y })
      place(child.key)
    })
  }
  for (const one of spineNodes) place(one.key)

  for (const one of nodes) {
    const at = placed.get(one.key)
    if (at === undefined) continue
    const main = at.depth === 0
    dots.push({
      key: one.key,
      x: at.x,
      y: at.y,
      r: main ? mainR : topicR,
      main,
      status: one.status,
      next: one.key === next,
    })
  }
  const first = spineNodes[0]
  const last = spineNodes.at(-1)
  const spine =
    first === undefined || last === undefined
      ? null
      : { x1: placed.get(first.key)?.x ?? 0, x2: placed.get(last.key)?.x ?? 0, y: mid }
  return { spine, links, dots }
}
