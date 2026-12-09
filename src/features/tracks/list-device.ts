import { useSyncExternalStore } from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { deviceValue } from '@/session'
import {
  parseListPrefs,
  parseOpened,
  pathKey,
  withOpened,
  type ListPrefs,
  type OpenedMap,
} from '@/vault'

// What the Roadmaps list keeps on this device (never in the vault): the filter and order (the
// same for every vault) and the roadmaps opened, and when (per vault). The closed sections are
// kept by ./categories.

export const LIST_PREFS_KEY = 'roadmaps-list'

export function openedKey(vaultId: string): string {
  return `roadmaps-opened:${vaultId}`
}

/** The key a roadmap is kept under: its file, compared as the vault compares names. */
export function roadmapKey(path: VaultPath): string {
  return pathKey(path)
}

function useValue<T>(local: LocalStore, key: string, parse: (raw: unknown) => T) {
  const store = deviceValue(local, key, parse)
  return [useSyncExternalStore(store.subscribe, store.getSnapshot), store.update] as const
}

/** The list's filter and order; null until the device answers. */
export function useListPrefs(local: LocalStore) {
  return useValue<ListPrefs>(local, LIST_PREFS_KEY, parseListPrefs)
}

/** The roadmaps opened on this device, by roadmapKey; null until the device answers. */
export function useOpenedRoadmaps(local: LocalStore, vaultId: string): OpenedMap | null {
  return useValue<OpenedMap>(local, openedKey(vaultId), parseOpened)[0]
}

/** Notes on this device that the roadmap at `path` was opened now. */
export function recordRoadmapOpened(local: LocalStore, vaultId: string, path: VaultPath): void {
  deviceValue(local, openedKey(vaultId), parseOpened).update((opened) =>
    withOpened(opened, roadmapKey(path), new Date().toISOString()),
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
