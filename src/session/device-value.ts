import type { LocalStore } from '@/platform/types'

// A small value a screen keeps on this device (never in the vault): a list's filter and order, the
// sections closed, what was opened last. One store per device store and key, shared by every
// screen, read once and written on every change; shaped for useSyncExternalStore.

export interface DeviceValue<T> {
  /** null until the device has answered (a device that fails gives the default). */
  getSnapshot: () => T | null
  subscribe: (listener: () => void) => () => void
  /** Changes the value at once (from the default if the device has not answered yet). */
  update: (change: (current: T) => T) => void
}

const stores = new WeakMap<LocalStore, Map<string, DeviceValue<unknown>>>()

function createDeviceValue<T>(
  local: LocalStore,
  key: string,
  parse: (raw: unknown) => T,
): DeviceValue<T> {
  let value: T | null = null
  let loaded = false
  // Changes made before the device answered, replayed on what it had.
  let pending: ((current: T) => T)[] = []
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const listener of [...listeners]) listener()
  }
  const answered = (raw: unknown) => {
    loaded = true
    let next = parse(raw)
    for (const change of pending) next = change(next)
    const replayed = pending.length > 0
    pending = []
    value = next
    tell()
    if (replayed) local.set(key, next).catch(() => undefined)
  }
  local.get<unknown>(key).then(answered, () => {
    answered(undefined)
  })
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update(change) {
      if (!loaded) pending.push(change)
      value = change(value ?? parse(undefined))
      tell()
      local.set(key, value).catch(() => undefined)
    },
  }
}

/** The value kept under `key` on this device, read with `parse` (which gives the default). */
export function deviceValue<T>(
  local: LocalStore,
  key: string,
  parse: (raw: unknown) => T,
): DeviceValue<T> {
  let byKey = stores.get(local)
  if (byKey === undefined) {
    byKey = new Map()
    stores.set(local, byKey)
  }
  const found = byKey.get(key)
  if (found !== undefined) return found as DeviceValue<T>
  const made = createDeviceValue(local, key, parse)
  byKey.set(key, made as DeviceValue<unknown>)
  return made
}
