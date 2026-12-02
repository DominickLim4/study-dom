import type { LocalStore } from '@/platform/types'

// Whether the music player is on, on this device. It is the one switch behind which the app makes
// requests to other origins (the providers' embedded players), so it is off by default, lives only
// in the device store (never in the vault: an imported vault cannot turn it on) and is turned on
// only once that choice is saved.

export const MUSIC_ENABLED_KEY = 'music-player-enabled'

export interface MusicEnabledState {
  getSnapshot: () => boolean
  subscribe: (listener: () => void) => () => void
  /**
   * Turning on applies only once it is saved, so a reload never shows a player that was not
   * really chosen. Turning off always applies, saved or not. Resolves to whether it was saved;
   * overlapping calls end at the last one. Never rejects.
   */
  setEnabled: (enabled: boolean) => Promise<boolean>
}

/** Only a stored `true` turns it on; anything else (absent, unreadable) reads as off. */
export async function loadMusicEnabled(local: LocalStore): Promise<boolean> {
  try {
    return (await local.get<unknown>(MUSIC_ENABLED_KEY)) === true
  } catch {
    return false
  }
}

export function createMusicEnabledState(local: LocalStore, initial: boolean): MusicEnabledState {
  let enabled = initial
  let wanted = initial
  const listeners = new Set<() => void>()
  const apply = (next: boolean) => {
    if (enabled === next) return
    enabled = next
    for (const listener of [...listeners]) listener()
  }
  return {
    getSnapshot: () => enabled,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async setEnabled(next) {
      wanted = next
      if (!next) apply(false)
      const saved = await local.set(MUSIC_ENABLED_KEY, next).then(
        () => true,
        () => false,
      )
      if (wanted !== next) return saved
      if (next && saved) apply(true)
      return saved
    },
  }
}
