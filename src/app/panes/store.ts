import type { LocalStore } from '@/platform/types'
import { parseLayout, serializeLayout, type PaneLayout } from './layout'

/** Device state, per vault: the panes, their routes, the focus and the divider sizes. */
export const layoutKey = (vaultId: string) => `pane-layout:${vaultId}`

/**
 * The stored layout, or null when there is none, it cannot be read, or it is not valid. A device
 * store that does not answer in time counts as empty rather than holding the window back.
 */
export async function loadPaneLayout(
  local: LocalStore,
  vaultId: string,
  timeoutMs = 400,
): Promise<PaneLayout | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null)
    }, timeoutMs)
  })
  try {
    const stored = await Promise.race([local.get<unknown>(layoutKey(vaultId)), late])
    return parseLayout(stored)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export interface PaneStore {
  getSnapshot: () => PaneLayout
  subscribe: (listener: () => void) => () => void
  /** Applies a change; an unchanged layout (the same object) notifies no one and stores nothing. */
  update: (change: (layout: PaneLayout) => PaneLayout) => void
}

/** The open vault's panes; every change is written to the device after the current task. */
export function createPaneStore(
  local: LocalStore,
  vaultId: string,
  initial: PaneLayout,
): PaneStore {
  let layout = initial
  let writing = false
  const listeners = new Set<() => void>()
  const save = () => {
    if (writing) return
    writing = true
    queueMicrotask(() => {
      writing = false
      local.set(layoutKey(vaultId), serializeLayout(layout)).catch(() => undefined)
    })
  }
  return {
    getSnapshot: () => layout,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update(change) {
      const next = change(layout)
      if (next === layout) return
      layout = next
      save()
      for (const listener of [...listeners]) listener()
    },
  }
}
