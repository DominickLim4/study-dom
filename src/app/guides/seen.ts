import type { LocalStore } from '@/platform/types'

// The areas whose guide this device has already shown: a guide starts by itself only on an area
// that is not in the list, and it goes in the list when it ends, however it ends. "Ver os guias de
// novo" in Configurações clears it.

export const TOURS_SEEN_KEY = 'tours-seen'

/** The list as the device holds it; anything that is not a list of names reads as empty. */
function parse(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((item): item is string => typeof item === 'string'))]
}

/** The areas seen on this device; a device that does not answer has seen none. */
export async function loadSeen(local: LocalStore): Promise<string[]> {
  try {
    return parse(await local.get<unknown>(TOURS_SEEN_KEY))
  } catch {
    return []
  }
}

/** The list with `area` in it, at the end; the same list when it is there already. */
export function withSeen(seen: readonly string[], area: string): string[] {
  return seen.includes(area) ? [...seen] : [...seen, area]
}

/** Adds `area` to the device's list (read again first: another tab may have added one). */
export async function markSeen(local: LocalStore, area: string): Promise<string[]> {
  const next = withSeen(await loadSeen(local), area)
  await local.set(TOURS_SEEN_KEY, next)
  return next
}

/** Forgets every area seen, so each guide starts again on the next visit. */
export async function clearSeen(local: LocalStore): Promise<void> {
  await local.delete(TOURS_SEEN_KEY)
}
