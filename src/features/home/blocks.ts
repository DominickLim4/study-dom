import type { ReactNode } from 'react'
import type { ArrangedBlock } from '@/vault'

// Início's blocks: what "Organizar Início" shows, hides and orders. The greeting with the date is
// not one of them: it is the screen's heading, always first. The ids are what the vault's settings
// keep (`home.blocks`, see '@/vault/home-layout'), so they never change once released; a new
// block is a new id, which a list saved before it does not name, so it shows at its place here.

/** Every block, in the default order: Início as it was before it could be arranged, then the day's closing. */
export const HOME_BLOCKS = [
  'study-now',
  'first-steps',
  'retention',
  'today',
  'continue',
  'close-day',
] as const

export type HomeBlockId = (typeof HOME_BLOCKS)[number]

export function isHomeBlock(id: string): id is HomeBlockId {
  return (HOME_BLOCKS as readonly string[]).includes(id)
}

/** A block from outside the home feature (a module's), ready to draw. */
export interface HomeExtraBlock {
  /** What the vault keeps in `home.blocks`. */
  id: string
  /** Its name in "Organizar Início". */
  label: string
  /** The line under its name in "Organizar Início", as the app's own blocks have. */
  description?: string
  /** Its place by default among Início's blocks, which are at 10, 20, … */
  order: number
  /** The area whose hiding from the navigation takes the block away; null: it always shows. */
  area: string | null
  content: ReactNode
}

/** The app's blocks sit at 10, 20, … in the order of HOME_BLOCKS. */
const APP_ORDER_STEP = 10

/**
 * The default order of every block: the app's at 10, 20, … and the extra ones at theirs (a tie: the
 * app's first, then by id).
 */
export function defaultBlockOrder(extra: readonly { id: string; order: number }[]): string[] {
  const ranked = [
    ...HOME_BLOCKS.map((id, at) => ({ id, order: (at + 1) * APP_ORDER_STEP, app: 0 })),
    ...extra.map(({ id, order }) => ({ id, order, app: 1 })),
  ]
  ranked.sort(
    (a, b) => a.order - b.order || a.app - b.app || (a.id === b.id ? 0 : a.id < b.id ? -1 : 1),
  )
  return ranked.map(({ id }) => id)
}

/** "Para hoje" takes 8 of the 12 columns and "Continuar" 4 when they are neighbours. */
const PAIRED: ReadonlySet<string> = new Set<HomeBlockId>(['today', 'continue'])

/**
 * The rows of Início: "Para hoje" and "Continuar" share a row when one comes right after the
 * other; every other block, and either of them alone, takes a whole row.
 */
export function homeRows(visible: readonly string[]): string[][] {
  const rows: string[][] = []
  for (let at = 0; at < visible.length; at++) {
    const id = visible[at]
    if (id === undefined) continue
    const next = visible[at + 1]
    if (next !== undefined && PAIRED.has(id) && PAIRED.has(next) && id !== next) {
      rows.push([id, next])
      at++
    } else rows.push([id])
  }
  return rows
}

/** The ids of the blocks shown, in order (only blocks the app knows, its own and the modules', are arranged). */
export function visibleBlocks(blocks: readonly ArrangedBlock[]): string[] {
  return blocks.flatMap((block) => (block.hidden ? [] : [block.id]))
}

/**
 * The areas of the app (as the navigation names them) whose content each block shows: a block goes
 * when every one of its areas is hidden from the navigation. Blocks not listed show anyway.
 */
const BLOCK_AREAS: Partial<Record<HomeBlockId, readonly string[]>> = {
  today: ['tasks'],
  retention: ['review'],
  continue: ['review', 'notes'],
}

/**
 * `visible` without the blocks whose areas are all hidden (`hiddenAreas`: the areas' ids). A module's
 * block (`extra`) goes when its module's area is hidden; one with no area stays.
 */
export function withoutHiddenAreas(
  visible: readonly string[],
  hiddenAreas: ReadonlySet<string>,
  extra: readonly { id: string; area: string | null }[] = [],
): string[] {
  return visible.filter((id) => {
    if (isHomeBlock(id)) {
      const areas = BLOCK_AREAS[id]
      return areas?.every((area) => hiddenAreas.has(area)) !== true
    }
    const area = extra.find((block) => block.id === id)?.area ?? null
    return area === null || !hiddenAreas.has(area)
  })
}

/** The list with the block at `from` moved to `to`. */
export function moveBlock<T>(blocks: readonly T[], from: number, to: number): T[] {
  const next = [...blocks]
  const [moved] = next.splice(from, 1)
  if (moved !== undefined) next.splice(to, 0, moved)
  return next
}

/** "Fechar o dia" stands out from this hour (local time) until midnight. */
export const CLOSE_DAY_HOUR = 18

export function closeDayEmphasis(now: Date): boolean {
  return now.getHours() >= CLOSE_DAY_HOUR
}
