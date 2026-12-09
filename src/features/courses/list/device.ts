import { useCallback } from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { deviceValue, useDeviceValue } from '@/session'
import { parseOpened, withOpened, type OpenedMap } from '@/vault'
import { courseKey } from './organize'

// What the Cursos list keeps on this device (never in the vault): the filter and order (the same
// for every vault, see useListPrefs), the courses opened and when, and the category sections
// closed (per vault). The search is kept while the app is open (useListSearch).

export const LIST_PREFS_KEY = 'courses-list'

/** The key of the search typed in the list of the vault `vaultId`. */
export function searchKey(vaultId: string): string {
  return `courses:${vaultId}`
}

export function openedKey(vaultId: string): string {
  return `courses-opened:${vaultId}`
}

export function collapsedKey(vaultId: string): string {
  return `courses-categories-collapsed:${vaultId}`
}

function parseKeys(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((key): key is string => typeof key === 'string') : []
}

/** The courses opened on this device, by courseKey; null until the device answers. */
export function useOpenedCourses(local: LocalStore, vaultId: string): OpenedMap | null {
  return useDeviceValue<OpenedMap>(local, openedKey(vaultId), parseOpened)[0]
}

/** The category sections closed, by category key, and a way to open or close one. */
export function useCollapsedSections(local: LocalStore, vaultId: string) {
  const [keys, update] = useDeviceValue<string[]>(local, collapsedKey(vaultId), parseKeys)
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
