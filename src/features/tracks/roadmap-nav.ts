import type { LayoutBox, Roadmap, RoadmapNodeStatus } from '@/vault'

// Moving through a roadmap with the keyboard, as a tree: the reading order (each main block, then
// its topics, depth first), where each block sits in the tree (for the screen reader), and where
// an arrow key goes from a block. Pure.

export interface TreePlace {
  /** 1 for a main block, 2 for its topics… */
  level: number
  parent: string | null
  children: string[]
  /** 1-based place among its siblings, and how many siblings there are. */
  position: number
  siblings: number
}

function childrenOf(roadmap: Roadmap): Map<string, string[]> {
  const keys = new Set(roadmap.nodes.map((node) => node.key))
  const children = new Map<string, string[]>()
  for (const node of roadmap.nodes) {
    if (node.kind !== 'topic' || node.parent === undefined || !keys.has(node.parent)) continue
    const list = children.get(node.parent) ?? []
    list.push(node.key)
    children.set(node.parent, list)
  }
  return children
}

/**
 * Every block in reading order: each main block followed by its topics, depth first; blocks
 * outside the tree (a topic whose parent is missing) last, in the roadmap's order.
 */
export function readingOrder(roadmap: Roadmap): string[] {
  const children = childrenOf(roadmap)
  const order: string[] = []
  const seen = new Set<string>()
  const visit = (key: string) => {
    if (seen.has(key)) return
    seen.add(key)
    order.push(key)
    for (const child of children.get(key) ?? []) visit(child)
  }
  for (const node of roadmap.nodes) if (node.kind === 'main') visit(node.key)
  for (const node of roadmap.nodes) if (!seen.has(node.key)) visit(node.key)
  return order
}

/** Each block's place in the tree, by key. Blocks outside the tree are top-level. */
export function treePlaces(roadmap: Roadmap): Map<string, TreePlace> {
  const children = childrenOf(roadmap)
  const places = new Map<string, TreePlace>()
  const byKey = new Map(roadmap.nodes.map((node) => [node.key, node]))
  const tops = readingOrder(roadmap).filter((key) => {
    const parent = byKey.get(key)?.parent
    return parent === undefined || !byKey.has(parent)
  })
  const visit = (key: string, level: number, parent: string | null, list: string[]) => {
    if (places.has(key)) return
    const mine = children.get(key) ?? []
    places.set(key, {
      level,
      parent,
      children: mine,
      position: list.indexOf(key) + 1,
      siblings: list.length,
    })
    for (const child of mine) visit(child, level + 1, key, mine)
  }
  for (const key of tops) visit(key, 1, null, tops)
  return places
}

export type NavKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End'

export function isNavKey(key: string): key is NavKey {
  return (
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'ArrowLeft' ||
    key === 'ArrowRight' ||
    key === 'Home' ||
    key === 'End'
  )
}

/**
 * Where `key` goes from the block `from`. Up and Down: the previous and next block in reading
 * order; Home and End: the first and last. Left and Right follow the drawing: from a main block,
 * to its first topic on that side; from a topic, outward to its first subtopic, inward to its
 * parent. Null when there is nowhere to go.
 */
export function moveFrom(
  roadmap: Roadmap,
  boxes: ReadonlyMap<string, Pick<LayoutBox, 'side'>>,
  from: string,
  key: NavKey,
): string | null {
  const order = readingOrder(roadmap)
  const at = order.indexOf(from)
  if (at < 0) return order[0] ?? null
  switch (key) {
    case 'ArrowUp':
      return order[at - 1] ?? null
    case 'ArrowDown':
      return order[at + 1] ?? null
    case 'Home':
      return order[0] ?? null
    case 'End':
      return order[order.length - 1] ?? null
    case 'ArrowLeft':
    case 'ArrowRight': {
      const toward = key === 'ArrowLeft' ? 'left' : 'right'
      const place = treePlaces(roadmap).get(from)
      if (place === undefined) return null
      const side = boxes.get(from)?.side ?? 'center'
      if (side === 'center') {
        return (
          place.children.find((child) => (boxes.get(child)?.side ?? 'right') === toward) ?? null
        )
      }
      if (side === toward) return place.children[0] ?? null
      return place.parent
    }
  }
}

const STATUS_WORDS: Record<NonNullable<RoadmapNodeStatus>, string> = {
  done: 'feito',
  doing: 'estudando',
  skip: 'pulado',
}

/** The name a block is announced by: "Bloco: Variáveis, feito, próximo". */
export function nodeLabel(title: string, status: RoadmapNodeStatus, next: boolean): string {
  const parts = [`Bloco: ${title.trim() === '' ? 'sem nome' : title}`]
  // "próximo" right after the name: the badge's word follows the name on screen too.
  if (next) parts.push('próximo')
  if (status !== null) parts.push(STATUS_WORDS[status])
  return parts.join(', ')
}
