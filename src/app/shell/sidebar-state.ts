import type { LocalStore } from '@/platform/types'

export const SIDEBAR_KEY = 'sidebar-collapsed'

export interface SidebarState {
  getSnapshot: () => boolean
  subscribe: (listener: () => void) => () => void
  /** Applies at once and saves on the device; a failed save keeps it for this session. */
  setCollapsed: (collapsed: boolean) => Promise<void>
}

export async function loadSidebarCollapsed(local: LocalStore): Promise<boolean> {
  try {
    return (await local.get<unknown>(SIDEBAR_KEY)) === true
  } catch {
    return false
  }
}

export function createSidebarState(local: LocalStore, initial: boolean): SidebarState {
  let collapsed = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => collapsed,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async setCollapsed(next) {
      if (next === collapsed) return
      collapsed = next
      for (const listener of [...listeners]) listener()
      await local.set(SIDEBAR_KEY, next).catch(() => undefined)
    },
  }
}
