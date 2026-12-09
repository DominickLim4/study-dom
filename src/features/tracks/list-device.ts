import type { LocalStore, VaultPath } from '@/platform/types'
import { deviceValue, useDeviceValue } from '@/session'
import { parseOpened, pathKey, withOpened, type OpenedMap } from '@/vault'

// What the Roadmaps list keeps on this device (never in the vault): the filter and order (the
// same for every vault, see useListPrefs) and the roadmaps opened, and when (per vault). The
// closed sections are kept by ./categories; the search while the app is open (useListSearch).

export const LIST_PREFS_KEY = 'roadmaps-list'

/** The key of the search typed in the list of the vault `vaultId`. */
export function searchKey(vaultId: string): string {
  return `roadmaps:${vaultId}`
}

export function openedKey(vaultId: string): string {
  return `roadmaps-opened:${vaultId}`
}

/** The key a roadmap is kept under: its file, compared as the vault compares names. */
export function roadmapKey(path: VaultPath): string {
  return pathKey(path)
}

/** The roadmaps opened on this device, by roadmapKey; null until the device answers. */
export function useOpenedRoadmaps(local: LocalStore, vaultId: string): OpenedMap | null {
  return useDeviceValue<OpenedMap>(local, openedKey(vaultId), parseOpened)[0]
}

/** Notes on this device that the roadmap at `path` was opened now. */
export function recordRoadmapOpened(local: LocalStore, vaultId: string, path: VaultPath): void {
  deviceValue(local, openedKey(vaultId), parseOpened).update((opened) =>
    withOpened(opened, roadmapKey(path), new Date().toISOString()),
  )
}
