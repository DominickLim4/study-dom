import { getModules } from '@/kernel'
import { routeOfPlace, type Route } from '@/app/router'
import type { VaultPath } from '@/platform/types'
import { pathKey, type CatalogEntry } from '@/vault'

// What the palette finds by name and where each kind opens: a note, or an entry of the index's
// catalog (a problem, a course, a lesson, a pack of cards, a roadmap, a reading). A new kind is one
// more member of CatalogEntry, one more case in routeOf and in recentKeyOfRoute, and an icon and a
// label in the palette (CommandPalette's KIND_ICONS and strings.palette.kinds); TypeScript points at
// each of these places, and index-protocol.test.ts at the kinds the worker's answer may carry.
//
// A reading opens Leituras at its row, not its note: the row holds what a reading is about (its
// state, its link, the way to its note), and the note is one step on. As with every entry's file,
// the note is not listed again as a note, and opened at its own address it counts, among the recent
// ones, as the reading (palette-results).
//
// The palette also lists what was opened last on this device. That list is kept per vault in
// `platform.local` under `palette-recent:<vaultId>` as `{ v: 1, items: string[] }`, newest first,
// at most RECENT_LIMIT keys (see recentKeyOf). It replaced `recent-notes:<vaultId>` (paths of
// notes only), which is read once when the new key is absent and never written again.

export type Findable = { kind: 'note'; path: VaultPath; title: string } | CatalogEntry
export type FindableKind = Findable['kind']

export const RECENT_LIMIT = 20
export const recentStoreKey = (vaultId: string): string => `palette-recent:${vaultId}`
export const legacyRecentNotesKey = (vaultId: string): string => `recent-notes:${vaultId}`

/** The screen a thing opens on. */
export function routeOf(item: Findable): Route {
  switch (item.kind) {
    case 'note':
      return { name: 'note', path: item.path }
    case 'problem':
      // Its workspace: what Problemas shows of the problem's statement.
      return routeOfPlace({ name: 'item', path: `${item.dir}/problem.md` })
    case 'course':
      return { name: 'course', dir: item.dir }
    case 'lesson':
      return { name: 'course', dir: item.dir, lesson: item.target }
    case 'deck':
      return { name: 'deck', dir: item.dir }
    case 'roadmap':
      // Its map: what the area keeping tracks/ shows of the roadmap's note.
      return routeOfPlace({ name: 'item', path: item.path })
    case 'reading':
      // Leituras' own address for a reading: the path of its note below the module's segment.
      return { name: 'module', module: 'readings', path: item.path.split('/'), query: '' }
  }
}

/**
 * The key a thing is remembered by among the recent ones: its kind and where it is, compared as
 * the vault compares names (case and Unicode form ignored). The route that shows it has the same.
 */
export function recentKeyOf(item: Findable): string {
  return recentKeyOfRoute(routeOf(item)) ?? `${item.kind}:${pathKey(item.path)}`
}

/** The recent key of what `route` shows; null for a screen that is not one thing (a list). */
export function recentKeyOfRoute(route: Route): string | null {
  switch (route.name) {
    case 'note':
      return `note:${pathKey(route.path)}`
    case 'course':
      return route.lesson === undefined
        ? `course:${pathKey(route.dir)}`
        : `lesson:${pathKey(route.dir)}#${pathKey(route.lesson)}`
    case 'deck':
      return `deck:${pathKey(route.dir)}`
    case 'module': {
      // The key is the module's own, whole (it keeps the keys a device stored before it moved).
      const location = getModules().byId(route.module)?.route?.location
      if (location?.recentKey === undefined) return null
      return location.recentKey(location.parse(route.path, route.query))
    }
    default:
      return null
  }
}

/** The list with `key` first, once, cut to RECENT_LIMIT; the same list when it already leads. */
export function withRecent(list: readonly string[], key: string): readonly string[] {
  if (list[0] === key) return list
  return [key, ...list.filter((other) => other !== key)].slice(0, RECENT_LIMIT)
}

/**
 * The recent keys as the device kept them; when it kept none yet, the notes of the older list of
 * recent notes (paths). Anything not understood is left out.
 */
export function parseRecent(stored: unknown, legacy: unknown): string[] {
  if (typeof stored === 'object' && stored !== null && !Array.isArray(stored)) {
    const value = stored as { v?: unknown; items?: unknown }
    if (value.v !== 1 || !Array.isArray(value.items)) return []
    return value.items
      .filter((key): key is string => typeof key === 'string' && key.includes(':'))
      .slice(0, RECENT_LIMIT)
  }
  if (stored === undefined && Array.isArray(legacy)) {
    return legacy
      .filter((path): path is string => typeof path === 'string')
      .slice(0, RECENT_LIMIT)
      .map((path) => `note:${pathKey(path)}`)
  }
  return []
}
