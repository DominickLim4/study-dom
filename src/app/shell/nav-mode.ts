import type { LocalStore } from '@/platform/types'

// How the destinations are reached on this device: a menu bar across the top whose menus lead
// inside each area, with the sidebar shown only in Notas (the default since 0.20), or the sidebar
// with every area. Read before the first render, saved before it is shown.

export type NavMode = 'sidebar' | 'menubar'

export const NAV_MODE_KEY = 'nav-mode'
export const NAV_MODES: readonly NavMode[] = ['sidebar', 'menubar']

export interface NavModeState {
  getSnapshot: () => NavMode
  subscribe: (listener: () => void) => () => void
  /**
   * Saves on the device, then applies: what the screen shows is what a reload brings back. A
   * failed save still applies, for this session. Overlapping calls end at the last one. Never
   * rejects.
   */
  setMode: (mode: NavMode) => Promise<void>
}

export function isNavMode(value: unknown): value is NavMode {
  return value === 'sidebar' || value === 'menubar'
}

/** Anything but a stored mode (absent, unreadable, unknown) reads as the menu bar. */
export async function loadNavMode(local: LocalStore): Promise<NavMode> {
  try {
    const stored = await local.get<unknown>(NAV_MODE_KEY)
    return isNavMode(stored) ? stored : 'menubar'
  } catch {
    return 'menubar'
  }
}

export function createNavModeState(local: LocalStore, initial: NavMode): NavModeState {
  let mode = initial
  let wanted = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => mode,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async setMode(next) {
      if (next === wanted) return
      wanted = next
      await local.set(NAV_MODE_KEY, next).catch(() => undefined)
      if (wanted !== next || mode === next) return
      mode = next
      for (const listener of [...listeners]) listener()
    },
  }
}
