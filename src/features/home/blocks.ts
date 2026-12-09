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

/** "Para hoje" takes 8 of the 12 columns and "Continuar" 4 when they are neighbours. */
const PAIRED: ReadonlySet<string> = new Set<HomeBlockId>(['today', 'continue'])

/**
 * The rows of Início: "Para hoje" and "Continuar" share a row when one comes right after the
 * other; every other block, and either of them alone, takes a whole row.
 */
export function homeRows(visible: readonly HomeBlockId[]): HomeBlockId[][] {
  const rows: HomeBlockId[][] = []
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

/** The ids of the blocks shown, in order (only the app's own blocks are ever arranged). */
export function visibleBlocks(blocks: readonly ArrangedBlock[]): HomeBlockId[] {
  return blocks.flatMap((block) => (!block.hidden && isHomeBlock(block.id) ? [block.id] : []))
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

/** `visible` without the blocks whose areas are all hidden (`hiddenAreas`: the areas' ids). */
export function withoutHiddenAreas(
  visible: readonly HomeBlockId[],
  hiddenAreas: ReadonlySet<string>,
): HomeBlockId[] {
  return visible.filter((id) => {
    const areas = BLOCK_AREAS[id]
    return areas?.every((area) => hiddenAreas.has(area)) !== true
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
