import {
  ATTENTION_KEY,
  DEFAULT_ATTENTION,
  parseAttentionPrefs,
  patchAttentionPrefs,
  type AttentionPrefs,
} from '@/features/attention/prefs'
import type { LocalStore } from '@/platform/types'

// The attention mode's preferences on this device: read before the first render, saved before
// they are shown (a reload brings back what the screen shows).

export interface AttentionState {
  getSnapshot: () => AttentionPrefs
  subscribe: (listener: () => void) => () => void
  /**
   * Saves on the device, then applies; a failed save still applies, for this session. Overlapping
   * calls apply in order, each on top of the last. Resolves to whether it was saved; never rejects.
   */
  update: (patch: Partial<AttentionPrefs>) => Promise<boolean>
}

/** Anything but stored preferences (absent, unreadable) reads as the defaults: no button. */
export async function loadAttentionPrefs(local: LocalStore): Promise<AttentionPrefs> {
  try {
    return parseAttentionPrefs(await local.get<unknown>(ATTENTION_KEY))
  } catch {
    return DEFAULT_ATTENTION
  }
}

export function createAttentionState(local: LocalStore, initial: AttentionPrefs): AttentionState {
  let prefs = initial
  /** The preferences asked for last; ahead of `prefs` while their save is in flight. */
  let wanted = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => prefs,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async update(patch) {
      const next = patchAttentionPrefs(wanted, patch)
      wanted = next
      const saved = await local.set(ATTENTION_KEY, next).then(
        () => true,
        () => false,
      )
      // A later call already applies on top of this one.
      if (wanted !== next) return saved
      prefs = next
      for (const listener of [...listeners]) listener()
      return saved
    },
  }
}
