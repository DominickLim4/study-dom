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

export interface DeviceDraft<T> {
  /** The value: what was typed last, else what was stored; null until read, or when none. */
  getSnapshot: () => T | null
  /** Resolves once the stored value was read (or could not be). */
  ready: Promise<void>
  subscribe: (listener: () => void) => () => void
  /**
   * Applies at once (a field shows each key as it is typed) and writes in the background once the
   * changes pause for the delay. Null forgets the stored value now, and any write still waiting;
   * the returned promise is that removal. Never rejects.
   */
  set: (next: T | null) => Promise<void>
  /** Writes the value still waiting now (when the field closes, or the page is hidden). */
  flush: () => Promise<void>
}

/**
 * Typed text kept on this device (a draft): unlike createDeviceValue, a change shows before it is
 * saved. A controlled field that waited for the store at each key would lose the keys typed
 * meanwhile; a reload right after typing can lose at most the last `delay` ms (call flush when the
 * field closes). `check` reads what is stored, as for createDeviceValue.
 */
export function createDeviceDraft<T>(
  local: LocalStore,
  key: string,
  check: (stored: unknown) => T | null,
  delay: number,
): DeviceDraft<T> {
  let value: T | null = null
  let changed = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const listeners = new Set<() => void>()
  const apply = (next: T | null) => {
    value = next
    for (const listener of [...listeners]) listener()
  }
  const ready = local
    .get<unknown>(key)
    .catch(() => undefined)
    .then((stored) => {
      // What was typed before the read came back wins over what was stored.
      if (!changed) apply(check(stored))
    })
  const cancel = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const write = (): Promise<void> => {
    cancel()
    const next = value
    return (next === null ? local.delete(key) : local.set(key, next)).catch(() => undefined)
  }
  return {
    getSnapshot: () => value,
    ready,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set(next) {
      changed = true
      apply(next)
      if (next === null) return write()
      cancel()
      timer = setTimeout(() => {
        void write()
      }, delay)
      return Promise.resolve()
    },
    flush: () => (timer === null ? Promise.resolve() : write()),
  }
}
