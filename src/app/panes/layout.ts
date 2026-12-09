import { parseHash, routeHref, type Route } from '@/app/router'

// The panes of the sheet, as plain data: which exist, in which order, which one has the focus,
// which one is maximized and how the person sized the dividers. No DOM and no React: the shell
// draws whatever this describes, and every change goes through one of the functions below.

export const MAX_PANES = 4

export interface Pane {
  id: string
  route: Route
}

export interface PaneLayout {
  /** Arrangement order; 1 to MAX_PANES. */
  panes: readonly Pane[]
  /** Id of the pane navigation goes to; always one of `panes`, and always visible. */
  focused: string
  /** Id of the pane that fills the sheet, the others kept; null when none. */
  maximized: string | null
  /** Divider positions per divider group (see `GroupKey`), in percent; absent means equal. */
  sizes: Readonly<Record<string, readonly number[]>>
  /** Pane ids, most recently focused first: decides who stays visible and who gets reused. */
  recent: readonly string[]
}

/** 1 pane; 2 side by side; 1 large on the left and 2 stacked on the right; a 2×2 grid. */
export type Arrangement = 'one' | 'two' | 'three' | 'four'

/** The divider groups of each arrangement, as keys of `PaneLayout.sizes`. */
export type GroupKey = '2' | '3' | '3/right' | '4' | '4/left' | '4/right'

export const GROUP_KEYS: readonly GroupKey[] = ['2', '3', '3/right', '4', '4/left', '4/right']

export type Direction = 'left' | 'right' | 'up' | 'down'

const FIRST_ID = 'p1'
const ID_PATTERN = /^p[1-9][0-9]{0,2}$/
const STORED_VERSION = 1

export function arrangement(visible: number): Arrangement {
  if (visible <= 1) return 'one'
  if (visible === 2) return 'two'
  if (visible === 3) return 'three'
  return 'four'
}

/** How many panes fit side by side in a window this wide (CSS pixels). */
export function capacityFor(width: number): number {
  if (width <= 640) return 1
  if (width < 1100) return 2
  return MAX_PANES
}

export function initialLayout(route: Route): PaneLayout {
  return {
    panes: [{ id: FIRST_ID, route }],
    focused: FIRST_ID,
    maximized: null,
    sizes: {},
    recent: [FIRST_ID],
  }
}

export function paneById(layout: PaneLayout, id: string): Pane | undefined {
  return layout.panes.find((pane) => pane.id === id)
}

export function focusedPane(layout: PaneLayout): Pane {
  const pane = paneById(layout, layout.focused)
  if (pane === undefined) throw new Error('the focused pane is always one of the panes')
  return pane
}

export function sameRoute(a: Route, b: Route): boolean {
  return routeHref(a) === routeHref(b)
}

/**
 * The panes shown with room for `capacity` of them, in arrangement order. A maximized pane is
 * shown alone. When there are more panes than room, the focused one and the most recently
 * focused others are shown; the rest are kept, not closed, and come back when there is room.
 */
export function visiblePanes(layout: PaneLayout, capacity: number): Pane[] {
  const room = Math.max(1, Math.min(MAX_PANES, Math.floor(capacity)))
  if (layout.maximized !== null) {
    const pane = paneById(layout, layout.maximized)
    if (pane !== undefined) return [pane]
  }
  if (layout.panes.length <= room) return [...layout.panes]
  const chosen = new Set([layout.focused])
  for (const id of layout.recent) {
    if (chosen.size >= room) break
    chosen.add(id)
  }
  for (const pane of layout.panes) {
    if (chosen.size >= room) break
    chosen.add(pane.id)
  }
  return layout.panes.filter((pane) => chosen.has(pane.id))
}

/** Shows `route` in the focused pane. */
export function navigate(layout: PaneLayout, route: Route): PaneLayout {
  return setRoute(layout, layout.focused, route)
}

/** Shows `route` in the pane `id`, focused or not. */
export function setRoute(layout: PaneLayout, id: string, route: Route): PaneLayout {
  const pane = paneById(layout, id)
  if (pane === undefined || sameRoute(pane.route, route)) return layout
  return {
    ...layout,
    panes: layout.panes.map((other) => (other.id === id ? { id, route } : other)),
  }
}

function nextId(layout: PaneLayout): string {
  for (let n = 1; ; n++) {
    const id = `p${String(n)}`
    if (!layout.panes.some((pane) => pane.id === id)) return id
  }
}

function withFocus(layout: PaneLayout, id: string): PaneLayout {
  const recent = [id, ...layout.recent.filter((other) => other !== id)]
  // The focused pane is always visible: focusing another one ends a maximization.
  const maximized = layout.maximized === id ? id : null
  if (layout.focused === id && layout.maximized === maximized && layout.recent[0] === id) {
    return layout
  }
  return { ...layout, focused: id, maximized, recent }
}

/**
 * Opens `route` in a new pane right after the focused one, and focuses it. With MAX_PANES
 * already open, the least recently focused pane shows the route instead.
 */
export function openBeside(layout: PaneLayout, route: Route): PaneLayout {
  if (layout.panes.length >= MAX_PANES) {
    const reused =
      [...layout.recent].reverse().find((id) => id !== layout.focused) ??
      layout.panes.find((pane) => pane.id !== layout.focused)?.id
    if (reused === undefined) return layout
    return withFocus(setRoute(layout, reused, route), reused)
  }
  const id = nextId(layout)
  const at = layout.panes.findIndex((pane) => pane.id === layout.focused)
  const panes = [...layout.panes]
  panes.splice(at + 1, 0, { id, route })
  return withFocus({ ...layout, panes, maximized: null }, id)
}

/** Closes the pane `id`; the last pane does not close. The focus goes to the most recent other. */
export function closePane(layout: PaneLayout, id: string): PaneLayout {
  if (layout.panes.length <= 1 || paneById(layout, id) === undefined) return layout
  const panes = layout.panes.filter((pane) => pane.id !== id)
  const recent = layout.recent.filter((other) => other !== id)
  const focused = layout.focused === id ? (recent[0] ?? panes[0]?.id ?? FIRST_ID) : layout.focused
  return {
    ...layout,
    panes,
    focused,
    maximized: layout.maximized === id ? null : layout.maximized,
    recent: [focused, ...recent.filter((other) => other !== focused)],
  }
}

interface Rect {
  x1: number
  y1: number
  x2: number
  y2: number
}

/** Where each visible pane sits, on a 2×2 unit grid. */
const RECTS: Record<Arrangement, Rect[]> = {
  one: [{ x1: 0, y1: 0, x2: 2, y2: 2 }],
  two: [
    { x1: 0, y1: 0, x2: 1, y2: 2 },
    { x1: 1, y1: 0, x2: 2, y2: 2 },
  ],
  three: [
    { x1: 0, y1: 0, x2: 1, y2: 2 },
    { x1: 1, y1: 0, x2: 2, y2: 1 },
    { x1: 1, y1: 1, x2: 2, y2: 2 },
  ],
  four: [
    { x1: 0, y1: 0, x2: 1, y2: 1 },
    { x1: 1, y1: 0, x2: 2, y2: 1 },
    { x1: 0, y1: 1, x2: 1, y2: 2 },
    { x1: 1, y1: 1, x2: 2, y2: 2 },
  ],
}

function overlaps(a1: number, a2: number, b1: number, b2: number): boolean {
  return a1 < b2 && b1 < a2
}

/** The visible pane next to `id` in `direction`; the most recently focused one on a tie. */
export function neighbor(
  layout: PaneLayout,
  id: string,
  direction: Direction,
  capacity: number,
): string | null {
  const visible = visiblePanes(layout, capacity)
  const rects = RECTS[arrangement(visible.length)]
  const at = visible.findIndex((pane) => pane.id === id)
  const from = rects[at]
  if (from === undefined) return null
  let best: { id: string; distance: number; rank: number } | null = null
  for (const [index, pane] of visible.entries()) {
    const to = rects[index]
    if (to === undefined || pane.id === id) continue
    const distance = distanceTo(from, to, direction)
    if (distance === null) continue
    const recency = layout.recent.indexOf(pane.id)
    const rank = recency === -1 ? MAX_PANES : recency
    if (
      best === null ||
      distance < best.distance ||
      (distance === best.distance && rank < best.rank)
    ) {
      best = { id: pane.id, distance, rank }
    }
  }
  return best?.id ?? null
}

/** How far `to` lies from `from` in `direction`; null when it is not on that side. */
function distanceTo(from: Rect, to: Rect, direction: Direction): number | null {
  const besideY = overlaps(from.y1, from.y2, to.y1, to.y2)
  const besideX = overlaps(from.x1, from.x2, to.x1, to.x2)
  if (direction === 'left') return besideY && to.x2 <= from.x1 ? from.x1 - to.x2 : null
  if (direction === 'right') return besideY && to.x1 >= from.x2 ? to.x1 - from.x2 : null
  if (direction === 'up') return besideX && to.y2 <= from.y1 ? from.y1 - to.y2 : null
  return besideX && to.y1 >= from.y2 ? to.y1 - from.y2 : null
}

/**
 * Focuses a pane: by id (a kept pane comes back into view), by direction among the visible
 * ones, or 'next', which goes through every pane in order, kept ones included.
 */
export function focusPane(
  layout: PaneLayout,
  /** A pane id, a Direction, or 'next'. */
  target: string,
  capacity: number = MAX_PANES,
): PaneLayout {
  if (target === 'next') {
    const at = layout.panes.findIndex((pane) => pane.id === layout.focused)
    const next = layout.panes[(at + 1) % layout.panes.length]
    return next === undefined ? layout : withFocus(layout, next.id)
  }
  if (target === 'left' || target === 'right' || target === 'up' || target === 'down') {
    const id = neighbor(layout, layout.focused, target, capacity)
    return id === null ? layout : withFocus(layout, id)
  }
  return paneById(layout, target) === undefined ? layout : withFocus(layout, target)
}

/** Swaps the pane `id` with its visible neighbour in `direction` (or the next pane). */
export function movePane(
  layout: PaneLayout,
  id: string,
  direction: Direction | 'next',
  capacity: number = MAX_PANES,
): PaneLayout {
  let other: string | null
  if (direction === 'next') {
    const visible = visiblePanes(layout, capacity)
    const at = visible.findIndex((pane) => pane.id === id)
    other =
      at === -1 || visible.length < 2 ? null : (visible[(at + 1) % visible.length]?.id ?? null)
  } else {
    other = neighbor(layout, id, direction, capacity)
  }
  if (other === null || other === id) return layout
  const a = layout.panes.findIndex((pane) => pane.id === id)
  const b = layout.panes.findIndex((pane) => pane.id === other)
  const panes = [...layout.panes]
  const first = panes[a]
  const second = panes[b]
  if (first === undefined || second === undefined) return layout
  panes[a] = second
  panes[b] = first
  return { ...layout, panes }
}

/** Maximizes the pane `id` (focusing it), or restores the arrangement if it is the maximized one. */
export function toggleMaximize(layout: PaneLayout, id: string): PaneLayout {
  if (paneById(layout, id) === undefined) return layout
  if (layout.maximized === id) return { ...layout, maximized: null }
  if (layout.panes.length < 2) return layout
  return { ...withFocus(layout, id), maximized: id }
}

function validSizes(key: string, sizes: unknown): sizes is number[] {
  if (!(GROUP_KEYS as readonly string[]).includes(key) || !Array.isArray(sizes)) return false
  if (sizes.length !== 2) return false
  if (!sizes.every((size) => typeof size === 'number' && Number.isFinite(size) && size > 0)) {
    return false
  }
  const total = (sizes as number[]).reduce((sum, size) => sum + size, 0)
  return Math.abs(total - 100) < 1
}

/** Remembers the divider positions of one group; null (or anything invalid) goes back to equal. */
export function resize(
  layout: PaneLayout,
  key: string,
  sizes: readonly number[] | null,
): PaneLayout {
  if (sizes !== null && validSizes(key, [...sizes])) {
    return { ...layout, sizes: { ...layout.sizes, [key]: [...sizes] } }
  }
  if (!(key in layout.sizes)) return layout
  return {
    ...layout,
    sizes: Object.fromEntries(Object.entries(layout.sizes).filter(([other]) => other !== key)),
  }
}

// ---- stored on the device -------------------------------------------------------------------

export interface StoredLayout {
  version: number
  panes: { id: string; route: string }[]
  focused: string
  maximized: string | null
  sizes: Record<string, number[]>
  recent: string[]
}

export function serializeLayout(layout: PaneLayout): StoredLayout {
  return {
    version: STORED_VERSION,
    panes: layout.panes.map((pane) => ({ id: pane.id, route: routeHref(pane.route) })),
    focused: layout.focused,
    maximized: layout.maximized,
    sizes: Object.fromEntries(
      Object.entries(layout.sizes).map(([key, value]) => [key, [...value]]),
    ),
    recent: [...layout.recent],
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Reads a layout stored on the device, which is untrusted: another version, a broken write or
 * a hand edit. The panes, their ids, their routes and the focus must be valid or the whole
 * layout is refused (null: the caller starts with one pane); sizes and recency that do not fit
 * are dropped instead.
 */
export function parseLayout(stored: unknown): PaneLayout | null {
  if (!isRecord(stored) || stored['version'] !== STORED_VERSION) return null
  const rawPanes = stored['panes']
  if (!Array.isArray(rawPanes) || rawPanes.length < 1 || rawPanes.length > MAX_PANES) return null
  const panes: Pane[] = []
  for (const raw of rawPanes) {
    if (!isRecord(raw)) return null
    const id = raw['id']
    const href = raw['route']
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) return null
    if (panes.some((pane) => pane.id === id)) return null
    if (typeof href !== 'string' || !href.startsWith('#/') || href.length > 4096) return null
    panes.push({ id, route: parseHash(href) })
  }
  const ids = panes.map((pane) => pane.id)
  const focused = stored['focused']
  if (typeof focused !== 'string' || !ids.includes(focused)) return null
  const rawMaximized = stored['maximized']
  const maximized = rawMaximized === focused && panes.length > 1 ? focused : null
  const sizes: Record<string, number[]> = {}
  const rawSizes = stored['sizes']
  if (isRecord(rawSizes)) {
    for (const [key, value] of Object.entries(rawSizes)) {
      if (validSizes(key, value)) sizes[key] = [...value]
    }
  }
  const rawRecent: unknown[] = Array.isArray(stored['recent']) ? stored['recent'] : []
  const recent = [focused]
  for (const id of [...rawRecent, ...ids]) {
    if (typeof id === 'string' && ids.includes(id) && !recent.includes(id)) recent.push(id)
  }
  return { panes, focused, maximized, sizes, recent }
}

// ---- notes beside a course ------------------------------------------------------------------

/** Which side of the course its notes are on. */
export type NotesSide = 'left' | 'right'

/** Routes of the notes area: what the notes beside a course may show. */
export function isNotesArea(route: Route): boolean {
  return (
    route.name === 'notes' ||
    route.name === 'note' ||
    route.name === 'trash' ||
    route.name === 'file' ||
    route.name === 'drawing'
  )
}

/** A course and the notes beside it: exactly two panes, a course and one of the notes area. */
export interface Companion {
  course: Pane
  notes: Pane
  /** Read from the panes' order: the notes' side is where their pane is. */
  notesSide: NotesSide
}

export function companionOf(layout: PaneLayout): Companion | null {
  const [first, second] = layout.panes
  if (layout.panes.length !== 2 || first === undefined || second === undefined) return null
  if (first.route.name === 'course' && isNotesArea(second.route)) {
    return { course: first, notes: second, notesSide: 'right' }
  }
  if (second.route.name === 'course' && isNotesArea(first.route)) {
    return { course: second, notes: first, notesSide: 'left' }
  }
  return null
}

/** The companion is drawn as one (side by side, the tree on its outer edge) with room for two. */
export function companionShown(layout: PaneLayout, capacity: number): boolean {
  return companionOf(layout) !== null && layout.maximized === null && capacity >= 2
}

/**
 * Opens `route` in a new pane on `side` of the course pane `courseId`, which must be the only
 * pane, and focuses it. Anything else (a companion already there, other panes) stays as it is.
 */
export function openCompanion(
  layout: PaneLayout,
  courseId: string,
  side: NotesSide,
  route: Route,
): PaneLayout {
  const course = paneById(layout, courseId)
  if (layout.panes.length !== 1 || course?.route.name !== 'course' || !isNotesArea(route)) {
    return layout
  }
  const id = nextId(layout)
  const notes = { id, route }
  const panes = side === 'right' ? [course, notes] : [notes, course]
  return withFocus({ ...layout, panes, maximized: null }, id)
}

/** The course and its notes change sides; the focus stays where it was. */
export function swapCompanion(layout: PaneLayout): PaneLayout {
  const companion = companionOf(layout)
  if (companion === null) return layout
  return { ...layout, panes: [...layout.panes].reverse() }
}

/** Panes whose route `isGone` (a note that no longer exists) show the recent notes instead. */
export function replaceGone(layout: PaneLayout, isGone: (route: Route) => boolean): PaneLayout {
  let next = layout
  for (const pane of layout.panes) {
    if (isGone(pane.route)) next = setRoute(next, pane.id, { name: 'notes', resume: false })
  }
  return next
}
