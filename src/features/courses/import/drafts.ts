import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LocalStore } from '@/platform/types'

// Text pasted into an import (and the "Novo curso" form) is kept on the device while it is being
// worked on, so closing the dialog by accident or reloading loses nothing. Never in the vault;
// cleared once the package is imported.

const SAVE_DELAY_MS = 300

export function courseRequestKey(vaultId: string): string {
  return `course-request:${vaultId}`
}

export function lessonRequestKey(vaultId: string, dir: string, target: string): string {
  return `lesson-request:${vaultId}:${dir}/${target}`
}

export function packageTextKey(vaultId: string): string {
  return `package-text:${vaultId}`
}

/**
 * A value kept on the device under `key`: null until read, then what was stored (when `read`
 * accepts it) or `fallback`. Changes are written a moment after the last one, and when the
 * component goes away.
 */
export function useDeviceDraft<T>(
  local: LocalStore,
  key: string,
  fallback: T,
  read: (stored: unknown) => T | null,
): { value: T | null; set: (next: T) => void; clear: () => void } {
  const [state, setState] = useState<{ key: string; value: T } | null>(null)
  const pending = useRef<{ key: string; value: T } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The key the person changed before what was stored arrived: their change wins.
  const touched = useRef<string | null>(null)
  // The latest arguments, for the reading effect without making it run again.
  const initial = useRef({ fallback, read })
  useLayoutEffect(() => {
    initial.current = { fallback, read }
  })

  const write = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    const draft = pending.current
    pending.current = null
    if (draft !== null) local.set(draft.key, draft.value).catch(() => undefined)
  }, [local])

  useEffect(() => {
    let alive = true
    local.get<unknown>(key).then(
      (stored) => {
        if (!alive || touched.current === key) return
        const value = stored === undefined ? null : initial.current.read(stored)
        setState({ key, value: value ?? initial.current.fallback })
      },
      () => {
        if (alive && touched.current !== key) setState({ key, value: initial.current.fallback })
      },
    )
    return () => {
      alive = false
      write()
    }
  }, [key, local, write])

  const set = useCallback(
    (next: T) => {
      touched.current = key
      setState({ key, value: next })
      pending.current = { key, value: next }
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(write, SAVE_DELAY_MS)
    },
    [key, write],
  )

  const clear = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    pending.current = null
    touched.current = key
    setState({ key, value: initial.current.fallback })
    local.delete(key).catch(() => undefined)
  }, [key, local])

  return { value: state !== null && state.key === key ? state.value : null, set, clear }
}

export function readText(stored: unknown): string | null {
  return typeof stored === 'string' ? stored : null
}
