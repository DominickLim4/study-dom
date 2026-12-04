import { useSyncExternalStore } from 'react'
import type { LocalStore } from '@/platform/types'

// The guides for a person new to the app: the opening (a safe and its key, then the areas coming
// out as clouds) after a vault is created on this device, and the guided tour of each area on its
// first visit. One switch on the device turns every guide off: 'off' under GUIDES_KEY. The
// end-to-end tests set it before the app loads, and Configurações can set and clear it.

export const GUIDES_KEY = 'guides'

/** Guides are on unless the device says 'off'; a device that does not answer leaves them on. */
export async function loadGuidesOn(local: LocalStore): Promise<boolean> {
  try {
    return (await local.get<unknown>(GUIDES_KEY)) !== 'off'
  } catch {
    return true
  }
}

// ---- the opening on screen ---------------------------------------------------------------------
// While the opening shows, no tour starts: a tour waits until it has ended (and starts then, for
// the area the person chose).

let openingShown = false
const listeners = new Set<() => void>()

export function isOpeningShown(): boolean {
  return openingShown
}

/** Called by the opening when it appears (true) and when it is gone (false). */
export function setOpeningShown(shown: boolean): void {
  if (shown === openingShown) return
  openingShown = shown
  for (const listener of [...listeners]) listener()
}

export function subscribeOpening(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Whether the opening is on screen, kept current. */
export function useOpeningShown(): boolean {
  return useSyncExternalStore(subscribeOpening, isOpeningShown, isOpeningShown)
}
