import type { LocalStore } from '@/platform/types'

export const SIDEBAR_KEY = 'sidebar-collapsed'

export interface SidebarState {
  getSnapshot: () => boolean
  subscribe: (listener: () => void) => () => void
  /**
   * Saves on the device, then applies: what the screen shows is what a reload brings back (a
   * reload while the save is in flight can lose it). A failed save still applies, for this session.
   * Overlapping calls end at the last one. Never rejects.
   */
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
  /** The state asked for last; it differs from `collapsed` while its save is in flight. */
  let wanted = initial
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
      if (next === wanted) return
      wanted = next
      await local.set(SIDEBAR_KEY, next).catch(() => undefined)
      if (wanted !== next || collapsed === next) return
      collapsed = next
      for (const listener of [...listeners]) listener()
    },
  }
}
