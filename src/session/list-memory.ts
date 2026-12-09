import { useCallback, useState, useSyncExternalStore } from 'react'
import type { LocalStore } from '@/platform/types'
import { parseListPrefs, type ListPrefs } from '@/vault'
import { deviceValue } from './device-value'

// What a list of things to study (Cursos, Roadmaps) keeps of itself, shared by both: a value on
// this device read as a React state, the filter and order, and the search typed (kept while the
// app is open, never on the device).

/** The value under `key` on this device (null until it answers) and a way to change it. */
export function useDeviceValue<T>(local: LocalStore, key: string, parse: (raw: unknown) => T) {
  const store = deviceValue(local, key, parse)
  return [useSyncExternalStore(store.subscribe, store.getSnapshot), store.update] as const
}

/** A list's filter and order, kept under `key`; null until the device answers. */
export function useListPrefs(local: LocalStore, key: string) {
  return useDeviceValue<ListPrefs>(local, key, parseListPrefs)
}

const searches = new Map<string, string>()

/** The search last typed in the list kept under `key` ('' none), while the app is open. */
export function rememberedSearch(key: string): string {
  return searches.get(key) ?? ''
}

export function rememberSearch(key: string, query: string): void {
  if (query === '') searches.delete(key)
  else searches.set(key, query)
}

/** The search of the list kept under `key`, starting from what was typed there last. */
export function useListSearch(key: string): [string, (query: string) => void] {
  const [query, setQuery] = useState(() => rememberedSearch(key))
  const change = useCallback(
    (next: string) => {
      rememberSearch(key, next)
      setQuery(next)
    },
    [key],
  )
  return [query, change]
}
