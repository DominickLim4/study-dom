import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import { isVaultFsError, type VaultPath } from '@/platform/types'
import type { BufferView, FileBuffer } from '@/features/problems/buffer/file-buffer'
import type { ProblemsRuntime } from '@/features/problems/runtime'

export type Opened =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'open'; buffer: FileBuffer }
  | { kind: 'missing' }
  | { kind: 'failed' }

/**
 * The buffer of `path` while this screen shows it (released when it stops). `attempt` opens it
 * again after a failure or a missing file.
 */
export function useOpenBuffer(
  runtime: ProblemsRuntime,
  path: VaultPath | null,
  attempt: number,
): Opened {
  const [opened, setOpened] = useState<{ path: VaultPath | null; attempt: number; state: Opened }>({
    path: null,
    attempt: -1,
    state: { kind: 'none' },
  })
  useEffect(() => {
    if (path === null) return
    let current = true
    let held: FileBuffer | null = null
    runtime.open(path).then(
      (buffer) => {
        if (!current) {
          void runtime.release(buffer)
          return
        }
        held = buffer
        setOpened({ path, attempt, state: { kind: 'open', buffer } })
      },
      (error: unknown) => {
        if (!current) return
        setOpened({
          path,
          attempt,
          state: { kind: isVaultFsError(error, 'not-found') ? 'missing' : 'failed' },
        })
      },
    )
    return () => {
      current = false
      if (held !== null) void runtime.release(held)
    }
  }, [runtime, path, attempt])
  if (path === null) return { kind: 'none' }
  return opened.path === path && opened.attempt === attempt ? opened.state : { kind: 'loading' }
}

const NO_VIEW_SUBSCRIBE = () => () => undefined
const NO_VIEW = () => null

/** The buffer's view; re-renders when it changes. */
export function useBufferView(buffer: FileBuffer | null): BufferView | null {
  return useSyncExternalStore(buffer?.subscribe ?? NO_VIEW_SUBSCRIBE, buffer?.getView ?? NO_VIEW)
}

export type AreaMode = 'split' | 'stacked' | 'tabs'

/** Wide: code beside the cases and output; medium: the three stacked; narrow: one at a time. */
export function areaMode(width: number): AreaMode {
  if (width >= 900) return 'split'
  return width >= 480 ? 'stacked' : 'tabs'
}

/** How the areas fit the element's own width (the pane's, not the window's). */
export function useAreaMode(ref: RefObject<HTMLElement | null>): AreaMode {
  const [mode, setMode] = useState<AreaMode>('split')
  useEffect(() => {
    const element = ref.current
    if (element === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry === undefined) return
      const next = areaMode(entry.contentRect.width)
      setMode((previous) => (previous === next ? previous : next))
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [ref])
  return mode
}
