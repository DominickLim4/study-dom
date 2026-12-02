import { useEffect, useSyncExternalStore } from 'react'
import type { TreeView } from '@/features/notes/files'
import type { LocalStore } from '@/platform/types'

/** What the sidebar's tree shows, remembered on this device (for every vault). */
export const TREE_VIEW_KEY = 'file-tree-view'

export interface TreeViewState {
  /** Null until the device has answered. */
  getSnapshot: () => TreeView | null
  subscribe: (listener: () => void) => () => void
  /** Reads what the device remembers, once; a device that does not answer gives the notes view. */
  load: () => void
  /**
   * Saves on the device, then shows: what the screen shows is what a reload brings back. A failed
   * save still shows, for this session. Overlapping changes end at the last one.
   */
  set: (view: TreeView) => Promise<void>
}

function isTreeView(value: unknown): value is TreeView {
  return value === 'notes' || value === 'all'
}

export function createTreeViewState(local: LocalStore): TreeViewState {
  let view: TreeView | null = null
  let wanted: TreeView | null = null
  let loading = false
  const listeners = new Set<() => void>()
  const show = (next: TreeView) => {
    if (view === next) return
    view = next
    for (const listener of [...listeners]) listener()
  }
  return {
    getSnapshot: () => view,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    load() {
      if (loading) return
      loading = true
      local.get<unknown>(TREE_VIEW_KEY).then(
        (stored) => {
          // A choice made while the device answered wins over what it remembered.
          if (wanted === null) show(isTreeView(stored) ? stored : 'notes')
        },
        () => {
          if (wanted === null) show('notes')
        },
      )
    },
    async set(next) {
      wanted = next
      await local.set(TREE_VIEW_KEY, next).catch(() => undefined)
      if (wanted === next) show(next)
    },
  }
}

/** The tree's view, read from the device the first time it is asked for. */
export function useTreeViewState(state: TreeViewState): TreeView | null {
  useEffect(() => {
    state.load()
  }, [state])
  return useSyncExternalStore(state.subscribe, state.getSnapshot)
}
