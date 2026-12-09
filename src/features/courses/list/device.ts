import { useCallback, useSyncExternalStore } from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { deviceValue } from '@/session'
import { parseListPrefs, parseOpened, withOpened, type ListPrefs, type OpenedMap } from '@/vault'
import { courseKey } from './organize'

// What the Cursos list keeps on this device (never in the vault): the filter and order (the same
// for every vault), the courses opened and when, and the category sections closed (per vault).

export const LIST_PREFS_KEY = 'courses-list'

export function openedKey(vaultId: string): string {
  return `courses-opened:${vaultId}`
}

export function collapsedKey(vaultId: string): string {
  return `courses-categories-collapsed:${vaultId}`
}

function parseKeys(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((key): key is string => typeof key === 'string') : []
}

function useValue<T>(local: LocalStore, key: string, parse: (raw: unknown) => T) {
  const store = deviceValue(local, key, parse)
  return [useSyncExternalStore(store.subscribe, store.getSnapshot), store.update] as const
}

/** The list's filter and order; null until the device answers. */
export function useListPrefs(local: LocalStore) {
  return useValue<ListPrefs>(local, LIST_PREFS_KEY, parseListPrefs)
}

/** The courses opened on this device, by courseKey; null until the device answers. */
export function useOpenedCourses(local: LocalStore, vaultId: string): OpenedMap | null {
  return useValue<OpenedMap>(local, openedKey(vaultId), parseOpened)[0]
}

/** The category sections closed, by category key, and a way to open or close one. */
export function useCollapsedSections(local: LocalStore, vaultId: string) {
  const [keys, update] = useValue<string[]>(local, collapsedKey(vaultId), parseKeys)
  const toggle = useCallback(
    (key: string) => {
      update((current) =>
        current.includes(key) ? current.filter((one) => one !== key) : [...current, key].sort(),
      )
    },
    [update],
  )
  return { collapsed: keys, toggle }
}

/** Notes on this device that the course in `dir` was opened now, at `lesson` if one. */
export function recordCourseOpened(
  local: LocalStore,
  vaultId: string,
  dir: VaultPath,
  lesson?: string,
): void {
  deviceValue(local, openedKey(vaultId), parseOpened).update((opened) =>
    withOpened(opened, courseKey(dir), new Date().toISOString(), lesson),
  )
}

/** The search typed in the list, kept while the app is open (not on the device). */
const searches = new Map<string, string>()

export function rememberedSearch(vaultId: string): string {
  return searches.get(vaultId) ?? ''
}

export function rememberSearch(vaultId: string, query: string): void {
  searches.set(vaultId, query)
}
