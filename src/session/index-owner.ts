import type { IndexEvent, Vault, VaultIndex, VaultIndexHandle } from '@/vault'

/** Waits before recreating an index that failed, one per attempt; then it gives up. */
export const DEFAULT_INDEX_RETRY_DELAYS: readonly number[] = [
  1000, 2000, 4000, 8000, 16_000, 30_000,
]

export interface IndexOwnerOptions {
  create: (vault: Vault) => VaultIndexHandle
  retryDelays?: readonly number[]
}

/**
 * Owns the index of the open vault: one at a time, replaced when the vault is, disposed when it
 * closes. An index that fails because its storage or its worker went away is disposed and made
 * again after a growing wait; errors the index retries itself ('io', 'internal') are left to it.
 */
export interface IndexOwner {
  current(): VaultIndex | null
  /** Called whenever the current index changes (created, replaced, dropped). */
  subscribe(listener: () => void): () => void
  open(vault: Vault): void
  close(): void
}

export function createIndexOwner(options: IndexOwnerOptions): IndexOwner {
  const delays = options.retryDelays ?? DEFAULT_INDEX_RETRY_DELAYS
  const listeners = new Set<() => void>()
  let handle: VaultIndexHandle | null = null
  let vault: Vault | null = null
  let stopListening: (() => void) | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let failures = 0

  function notify(): void {
    for (const listener of [...listeners]) listener()
  }

  function drop(): void {
    if (retryTimer !== null) clearTimeout(retryTimer)
    retryTimer = null
    stopListening?.()
    stopListening = null
    handle?.dispose()
    handle = null
  }

  function onEvent(owned: VaultIndexHandle, event: IndexEvent): void {
    if (owned !== handle) return
    const { phase, errorCode } = event.status
    if (phase === 'ready') failures = 0
    if (phase !== 'error' || (errorCode !== 'worker' && errorCode !== 'unavailable')) return
    if (retryTimer !== null) return
    const delay = delays[failures]
    // Out of attempts: the failed index stays, reporting its error, until the vault reopens.
    if (delay === undefined) return
    failures++
    retryTimer = setTimeout(() => {
      retryTimer = null
      if (owned !== handle || vault === null) return
      start(vault)
      notify()
    }, delay)
  }

  function start(target: Vault): void {
    drop()
    vault = target
    const created = options.create(target)
    handle = created
    stopListening = created.subscribe((event) => {
      onEvent(created, event)
    })
  }

  return {
    current: () => handle,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    open(target) {
      failures = 0
      start(target)
      notify()
    },
    close() {
      const had = handle !== null
      drop()
      vault = null
      failures = 0
      if (had) notify()
    },
  }
}
