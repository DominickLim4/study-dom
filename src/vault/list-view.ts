// How a list of things to study (courses, roadmaps) is organised: where each one stands, the
// search, the filter and the order, which one to go on with, and the choices a device keeps.
// Plain functions over entries the screens make from the index; nothing is read or written here.

import { foldText } from './indexer/search'

/** Not begun, begun and not finished, finished. */
export type ProgressState = 'new' | 'doing' | 'done'
export type ListFilter = 'all' | ProgressState
/** Touched last first, by name, by the share done. */
export type ListSort = 'touched' | 'name' | 'progress'

export const LIST_FILTERS: readonly ListFilter[] = ['all', 'doing', 'new', 'done']
export const LIST_SORTS: readonly ListSort[] = ['touched', 'name', 'progress']

/** What the list needs to know of one thing. */
export interface ListEntry {
  title: string
  /** What the search looks in (the title and the category's names). */
  words: readonly string[]
  /** ISO time it was last studied or opened; '' never. */
  touchedAt: string
  state: ProgressState
  /** Share done, 0 to 1. */
  share: number
}

/**
 * Where something stands from how much of it is done and when it was last touched: done when
 * everything counted is (and there is something), begun when anything is done or it was touched.
 * With nothing to count (an empty outline, a roadmap without blocks) it is never begun: there is
 * nothing to go on with, opened or not.
 */
export function progressState(done: number, total: number, touchedAt: string): ProgressState {
  if (total <= 0) return 'new'
  if (done >= total) return 'done'
  return done > 0 || touchedAt !== '' ? 'doing' : 'new'
}

/** A search as typed, compared without case, accents or extra spaces. */
function foldQuery(text: string): string {
  return foldText(text).replace(/\s+/gu, ' ').trim()
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

const byName = (a: ListEntry, b: ListEntry) => collator.compare(a.title, b.title)

const SORTS: Record<ListSort, (a: ListEntry, b: ListEntry) => number> = {
  touched: (a, b) =>
    a.touchedAt === b.touchedAt ? byName(a, b) : a.touchedAt > b.touchedAt ? -1 : 1,
  name: byName,
  progress: (a, b) => b.share - a.share || byName(a, b),
}

export interface ListView {
  query: string
  filter: ListFilter
  sort: ListSort
}

/** The entries in the filter that the search finds, in the chosen order. */
export function organizeList<T extends ListEntry>(entries: readonly T[], view: ListView): T[] {
  const query = foldQuery(view.query)
  return entries
    .filter((entry) => view.filter === 'all' || entry.state === view.filter)
    .filter((entry) => query === '' || foldQuery(entry.words.join(' ')).includes(query))
    .sort(SORTS[view.sort])
}

/** At most this many others in progress beside "Continuar de onde parei". */
export const MAX_IN_PROGRESS_OTHERS = 3

/**
 * The entry in progress touched last ("Continuar de onde parei") and the next ones after it; one
 * without a step to go on with (`step` null) is left out, as "Continuar" would lead nowhere.
 */
export function pickInProgress<T extends ListEntry & { readonly step: unknown }>(
  entries: readonly T[],
): { main: T | null; others: T[] } {
  const doing = entries
    .filter((entry) => entry.state === 'doing' && entry.step !== null)
    .sort(SORTS.touched)
  return { main: doing[0] ?? null, others: doing.slice(1, 1 + MAX_IN_PROGRESS_OTHERS) }
}

// ---- what the device keeps ---------------------------------------------------------------------

export interface ListPrefs {
  filter: ListFilter
  sort: ListSort
}

export const DEFAULT_LIST_PREFS: ListPrefs = { filter: 'all', sort: 'touched' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The filter and order read back from the device; anything not understood takes its default. */
export function parseListPrefs(value: unknown): ListPrefs {
  if (!isRecord(value)) return DEFAULT_LIST_PREFS
  return {
    filter: LIST_FILTERS.find((one) => one === value['filter']) ?? DEFAULT_LIST_PREFS.filter,
    sort: LIST_SORTS.find((one) => one === value['sort']) ?? DEFAULT_LIST_PREFS.sort,
  }
}

/**
 * Things opened on this device, by key, the latest last: when, and where in them (a lesson).
 * Kept on the device only, never in the vault.
 */
export interface Opened {
  at: string
  place?: string
}
export type OpenedMap = Readonly<Record<string, Opened>>

/** Things remembered as opened; the ones opened longest ago are forgotten first. */
export const MAX_OPENED = 60

/** How far ahead of this device's clock an opening may be dated (another device's clock). */
const FUTURE_SLACK_MS = 10 * 60 * 1000

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u

/** A time as the app writes it (toISOString), real, and not later than now and a little. */
function isOpenedAt(value: unknown, now: number): value is string {
  if (typeof value !== 'string' || !ISO_TIME.test(value)) return false
  const time = Date.parse(value)
  return !Number.isNaN(time) && time <= now + FUTURE_SLACK_MS
}

/** A map with no inherited names: a key like 'constructor' finds nothing but its own entry. */
function emptyMap(): Record<string, Opened> {
  return Object.create(null) as Record<string, Opened>
}

/**
 * The openings read back from the device. One not understood is dropped, and so is one dated
 * in the future: a corrupted "9999-…" would otherwise stay first under "Mexidos por último".
 */
export function parseOpened(value: unknown, now: number = Date.now()): OpenedMap {
  const kept = emptyMap()
  if (!isRecord(value)) return kept
  for (const [key, entry] of Object.entries(value).slice(-MAX_OPENED)) {
    if (!isRecord(entry) || !isOpenedAt(entry['at'], now)) continue
    const place = entry['place']
    kept[key] = typeof place === 'string' ? { at: entry['at'], place } : { at: entry['at'] }
  }
  return kept
}

/**
 * The opened things with `key` opened at `at`, moved to the end: at `place`, or where it was last
 * open when no place is given.
 */
export function withOpened(opened: OpenedMap, key: string, at: string, place?: string): OpenedMap {
  const others = Object.entries(opened).filter(([other]) => other !== key)
  // Opened without a place (a course's presentation): the place last open stays.
  const kept = place ?? opened[key]?.place
  const entry: Opened = kept === undefined ? { at } : { at, place: kept }
  const next = emptyMap()
  for (const [one, value] of [...others, [key, entry] as const].slice(-MAX_OPENED)) {
    next[one] = value
  }
  return next
}
