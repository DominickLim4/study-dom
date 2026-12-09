import type { VaultFS } from '@/platform/types'
import {
  SettingsUnreadableError,
  readSettingsFile,
  sectionOf,
  updateSettingsFile,
  type JsonObject,
} from './settings'

// How the app's areas are reached: their order, their groups and which are hidden. It lives in the
// vault's shared settings (`.studydom/settings.json`, key `navigation.items`), so it follows the
// vault to every device, with the settings file's discipline (conditional writes reapplied over a
// concurrent change, other keys kept, an unreadable file never written over).
//
// "navigation": { "items": [{ "group": "today" }, { "area": "home" }, { "area": "tasks" },
//                           { "group": "library" }, { "area": "decks", "hidden": true }, …] }
//
// One flat list: a group divider ({group}) and the areas under it ({area, hidden?}); an area belongs
// to the divider above it. The ids are the app's; this module knows only the defaults it is given.
// An entry whose id the app does not know (a later version's area or group) is kept in its place
// when the list is written, and is not shown; an area of the app the list does not name shows at
// the end of its default group.

export type NavigationEntry = { group: string } | { area: string; hidden?: boolean }

/** A group as the app shows it: its areas in order, each with whether it is hidden. */
export interface ArrangedNavGroup {
  id: string
  areas: { id: string; hidden: boolean }[]
}

/** The app's groups in their default order, each with its areas. */
export interface DefaultNavGroup {
  id: string
  items: readonly string[]
}

const KEY = 'navigation'
const ITEMS = 'items'
const ID = /^[a-z][a-z0-9-]{0,39}$/u
/** Entries read for the screen; writing keeps the whole list. */
const MAX_ENTRIES = 100

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The entry as read: null when it is not an object with exactly one of a group or an area id. */
function entryOf(value: unknown): NavigationEntry | null {
  if (!isObject(value)) return null
  const group = value['group']
  const area = value['area']
  if (group !== undefined && area !== undefined) return null
  if (typeof group === 'string') return ID.test(group) ? { group } : null
  if (typeof area !== 'string' || !ID.test(area)) return null
  return value['hidden'] === true ? { area, hidden: true } : { area }
}

/** What identifies an entry in the list: its kind and its id. */
function keyOf(entry: NavigationEntry): string {
  return 'group' in entry ? `group:${entry.group}` : `area:${entry.area}`
}

function rawItems(file: JsonObject): unknown[] | null {
  const items = sectionOf(file, KEY)[ITEMS]
  return Array.isArray(items) ? (items as unknown[]) : null
}

/** The list chosen in a settings file (its first MAX_ENTRIES entries); null when it holds none. */
export function navigationEntriesOf(file: JsonObject): NavigationEntry[] | null {
  const raw = rawItems(file)
  return raw === null ? null : raw.slice(0, MAX_ENTRIES).flatMap((value) => entryOf(value) ?? [])
}

/** The list in the vault's settings (null: none chosen). Storage errors are passed on. */
export async function readNavigationLayout(
  fs: VaultFS,
): Promise<{ entries: NavigationEntry[] | null; unreadable: boolean }> {
  const { file, unreadable } = await readSettingsFile(fs)
  return { entries: navigationEntriesOf(file), unreadable }
}

/**
 * The groups to show, in order, from `stored` and the app's `defaults`. The first default group
 * comes first and its first area is always first and shown (Início). Each known group and area is
 * taken once, at its first place; areas before any divider go to the first group. Then each group
 * the list does not name comes at the end, and each area it does not name at the end of its default
 * group, shown.
 */
export function arrangeNavigation(
  stored: readonly NavigationEntry[] | null,
  defaults: readonly DefaultNavGroup[],
): ArrangedNavGroup[] {
  const [first] = defaults
  if (first === undefined) return []
  const pinned = first.items[0]
  const groupIds = new Set(defaults.map((group) => group.id))
  const areaIds = new Set(defaults.flatMap((group) => group.items))
  const head: ArrangedNavGroup = {
    id: first.id,
    areas: pinned === undefined ? [] : [{ id: pinned, hidden: false }],
  }
  const groups: ArrangedNavGroup[] = [head]
  const placed = new Set<string>(pinned === undefined ? [] : [pinned])
  let current = head
  for (const entry of stored ?? []) {
    if ('group' in entry) {
      if (!groupIds.has(entry.group)) continue
      const seen = groups.find((group) => group.id === entry.group)
      if (seen !== undefined) current = seen
      else {
        current = { id: entry.group, areas: [] }
        groups.push(current)
      }
      continue
    }
    if (!areaIds.has(entry.area) || placed.has(entry.area)) continue
    placed.add(entry.area)
    current.areas.push({ id: entry.area, hidden: entry.hidden === true })
  }
  for (const group of defaults) {
    let shown = groups.find((candidate) => candidate.id === group.id)
    if (shown === undefined) {
      shown = { id: group.id, areas: [] }
      groups.push(shown)
    }
    for (const area of group.items) {
      if (placed.has(area)) continue
      placed.add(area)
      shown.areas.push({ id: area, hidden: false })
    }
  }
  return groups
}

/** The flat list for `groups`: each divider, then its areas. */
export function flattenNavigation(groups: readonly ArrangedNavGroup[]): NavigationEntry[] {
  return groups.flatMap((group) => [
    { group: group.id },
    ...group.areas.map((area) =>
      area.hidden ? { area: area.id, hidden: true } : { area: area.id },
    ),
  ])
}

/**
 * Writes the list as arranged (`entries`: every divider and area the app knows, in order). Every
 * entry of the file's list is kept. The entries the file holds for ids not in `entries` (a later
 * version's, or not an entry at all) stay in their places; the others take, in order, the places
 * known entries held before, then come at the end. Each entry keeps what it holds besides its id and
 * `hidden`. Nothing is written when nothing changes. An id that is not one is RangeError before
 * anything is read; an unreadable file is never written over (SettingsUnreadableError). Returns the
 * entries as written.
 */
export async function writeNavigation(
  fs: VaultFS,
  entries: readonly NavigationEntry[],
): Promise<NavigationEntry[]> {
  const wanted: NavigationEntry[] = []
  for (const entry of entries) {
    const id = 'group' in entry ? entry.group : entry.area
    if (!ID.test(id)) throw new RangeError(`"${id}" is not an area or group id`)
    if (wanted.some((other) => keyOf(other) === keyOf(entry))) continue
    wanted.push(
      'group' in entry
        ? { group: entry.group }
        : entry.hidden === true
          ? { area: entry.area, hidden: true }
          : { area: entry.area },
    )
  }
  const keys = new Set(wanted.map(keyOf))
  return updateSettingsFile(fs, (file, unreadable) => {
    if (unreadable) throw new SettingsUnreadableError()
    const before = rawItems(file) ?? []
    const objects = new Map<string, JsonObject>()
    for (const value of before) {
      const entry = entryOf(value)
      if (entry !== null && isObject(value) && !objects.has(keyOf(entry))) {
        objects.set(keyOf(entry), value)
      }
    }
    const written = (entry: NavigationEntry): JsonObject => {
      // What else the entry holds is kept, keys in their order; 'hidden' is written anew.
      const rest = Object.fromEntries(
        Object.entries(objects.get(keyOf(entry)) ?? {}).filter(([key]) => key !== 'hidden'),
      )
      return Object.assign(rest, entry)
    }
    const queue = [...wanted]
    const next: unknown[] = []
    for (const value of before) {
      const entry = entryOf(value)
      if (entry === null || !keys.has(keyOf(entry))) {
        next.push(value)
        continue
      }
      const placed = queue.shift()
      if (placed !== undefined) next.push(written(placed))
    }
    for (const entry of queue) next.push(written(entry))
    if (rawItems(file) !== null && JSON.stringify(next) === JSON.stringify(before)) {
      return { next: null, result: wanted }
    }
    return { next: { ...file, [KEY]: { ...sectionOf(file, KEY), [ITEMS]: next } }, result: wanted }
  })
}
