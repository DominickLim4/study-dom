import type { LocalStore } from '@/platform/types'

// Values kept on this device (`platform.local`), never in the vault: read once, checked, then
// saved and only then changed, so what the screen shows is what a reload brings back.

/** "Misturar assuntos" in Revisão: true or absent; for every vault of this device. */
export const REVIEW_MIX_KEY = 'review-mix'

/**
 * The "Estudar agora" session of a vault (see parseStudyState), so a reload finds it where it was;
 * deleted when its summary is dismissed. The vault id is the one of `.studydom/vault.json`.
 */
export function studySessionKey(vaultId: string): string {
  return `study-session:${vaultId}`
}

export interface DeviceValue<T> {
  /** The value; null until it was read (see `loaded`), or when the check found none. */
  getSnapshot: () => T | null
  loaded: () => boolean
  /** Resolves once the stored value was read (or could not be). */
  ready: Promise<void>
  subscribe: (listener: () => void) => () => void
  /**
   * Saves (null deletes it), then applies: a reload while the save is in flight would lose a
   * value already shown. A failed save still applies, for this page. Overlapping calls end at the
   * last one. Never rejects.
   */
  set: (next: T | null) => Promise<void>
}

/**
 * The value under `key`, through `check` (what is stored can be anything: an older version, damage):
 * `check` gets undefined when nothing is stored or it cannot be read.
 */
export function createDeviceValue<T>(
  local: LocalStore,
  key: string,
  check: (stored: unknown) => T | null,
): DeviceValue<T> {
  let value: T | null = null
  let loaded = false
  let changed = false
  /** The change asked for last; only it applies once saved. */
  let wanted: { next: T | null } | null = null
  const listeners = new Set<() => void>()
  const apply = (next: T | null) => {
    value = next
    for (const listener of [...listeners]) listener()
  }
  const ready = local
    .get<unknown>(key)
    .catch(() => undefined)
    .then((stored) => {
      loaded = true
      // A change made before the read came back wins over what was stored.
      if (!changed) apply(check(stored))
    })
  return {
    getSnapshot: () => value,
    loaded: () => loaded,
    ready,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async set(next) {
      changed = true
      const asked = { next }
      wanted = asked
      await (next === null ? local.delete(key) : local.set(key, next)).catch(() => undefined)
      if (wanted !== asked) return
      loaded = true
      apply(next)
    },
  }
}
