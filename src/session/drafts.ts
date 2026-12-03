import { useCallback, useState } from 'react'

// Drafts of the guided screens (a course, a problem, a track being made), kept in memory for the
// life of the page: closing a guide and opening it again continues where it was; reloading the
// page starts over. Never written to the vault nor to the device.

const drafts = new Map<string, unknown>()

/** The draft stored under `key`, if any. */
export function sessionDraft(key: string): unknown {
  return drafts.get(key)
}

export function setSessionDraft(key: string, value: unknown): void {
  drafts.set(key, value)
}

export function clearSessionDraft(key: string): void {
  drafts.delete(key)
}

/**
 * State kept under `key` for the session: starts from the stored draft, else from `initial()`;
 * every change is stored; `clear` forgets it and starts over from `initial()`.
 */
export function useSessionDraft<T>(
  key: string,
  initial: () => T,
): { value: T; set: (next: T | ((previous: T) => T)) => void; clear: () => void } {
  const [state, setState] = useState<{ key: string; value: T }>(() => ({
    key,
    value: (sessionDraft(key) as T | undefined) ?? initial(),
  }))
  const current =
    state.key === key ? state.value : ((sessionDraft(key) as T | undefined) ?? initial())
  const set = useCallback(
    (next: T | ((previous: T) => T)) => {
      setState((previous) => {
        const base =
          previous.key === key
            ? previous.value
            : ((sessionDraft(key) as T | undefined) ?? initial())
        const value = typeof next === 'function' ? (next as (previous: T) => T)(base) : next
        drafts.set(key, value)
        return { key, value }
      })
    },
    // `initial` is read only when nothing is stored; a new function each render is fine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  )
  const clear = useCallback(() => {
    drafts.delete(key)
    setState({ key, value: initial() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { value: current, set, clear }
}
