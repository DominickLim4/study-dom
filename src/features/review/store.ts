import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useIndexData, type Measured } from '@/session'
import type { ReviewQueue, VaultIndex } from '@/vault'
import type { SessionState } from './session'

// The session lives outside the screen, one per vault, so that going to a problem's workspace (or
// anywhere else) and coming back finds it where it was. Kept only while the page lives.

export interface SessionStore {
  get: () => SessionState | null
  set: (next: SessionState | null) => void
  update: (change: (state: SessionState) => SessionState) => void
  subscribe: (listener: () => void) => () => void
}

const stores = new Map<string, SessionStore>()

export function sessionStore(vaultId: string): SessionStore {
  let store = stores.get(vaultId)
  if (store === undefined) {
    let state: SessionState | null = null
    const listeners = new Set<() => void>()
    const set = (next: SessionState | null) => {
      if (next === state) return
      state = next
      for (const listener of [...listeners]) listener()
    }
    store = {
      get: () => state,
      set,
      update: (change) => {
        if (state !== null) set(change(state))
      },
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    }
    stores.set(vaultId, store)
  }
  return store
}

export function useSessionState(store: SessionStore): SessionState | null {
  return useSyncExternalStore(store.subscribe, store.get)
}

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone
/** The queue changes with the clock too (learning steps fall due): it is read again this often. */
const CLOCK_REFRESH_MS = 30_000

/**
 * Today's queue from the index, read again whenever the index reports a change (a rating reached
 * the log, a card was written), every CLOCK_REFRESH_MS, and on `refresh`.
 */
export function useReviewQueue(): { queue: Measured<ReviewQueue>; refresh: () => void } {
  const [tick, setTick] = useState(0)
  // A new reader for each `tick`: useIndexData reads the index again when its reader changes.
  const read = useMemo(
    () => (index: VaultIndex) => index.reviewQueue(new Date().toISOString(), TIME_ZONE),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tick],
  )
  const queue = useIndexData(read)
  const refresh = useCallback(() => {
    setTick((value) => value + 1)
  }, [])
  useEffect(() => {
    const timer = setInterval(refresh, CLOCK_REFRESH_MS)
    return () => {
      clearInterval(timer)
    }
  }, [refresh])
  return { queue, refresh }
}
