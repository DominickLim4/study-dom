import type { LocalStore } from '@/platform/types'

// A small value a screen keeps on this device (never in the vault): a list's filter and order, the
// sections closed, what was opened last. One store per device store and key, shared by every
// screen, read once and written on every change; shaped for useSyncExternalStore.

export interface DeviceValue<T> {
  /** null until the device has answered (a device that fails gives the default, unsaved). */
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
  // 'reading' until the device answers; 'read' once it has; 'failed' when its read failed. Only a
  // value read from the device is ever written back: a read that failed would otherwise write
  // the default (and a change) over everything kept there.
  let state: 'reading' | 'read' | 'failed' = 'reading'
  // Changes not yet written: made before a read worked, replayed on what it brings.
  let pending: ((current: T) => T)[] = []
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const listener of [...listeners]) listener()
  }
  const write = (next: T) => {
    local.set(key, next).catch(() => undefined)
  }
  const read = () => {
    state = 'reading'
    local.get<unknown>(key).then(
      (raw) => {
        state = 'read'
        let next = parse(raw)
        for (const change of pending) next = change(next)
        const replayed = pending.length > 0
        pending = []
        value = next
        tell()
        if (replayed) write(next)
      },
      () => {
        // Works on the default (with the changes made), writing nothing; the next change asks
        // the device again.
        state = 'failed'
        let next = parse(undefined)
        for (const change of pending) next = change(next)
        value = next
        tell()
      },
    )
  }
  read()
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update(change) {
      value = change(value ?? parse(undefined))
      tell()
      if (state === 'read') {
        write(value)
        return
      }
      pending.push(change)
      if (state === 'failed') read()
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
