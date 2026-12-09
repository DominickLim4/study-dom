import type { LocalStore } from '@/platform/types'
import type { NotesSide } from './layout'

// "Notas ao lado", per device (never in the vault): which side of a course its notes open on, how
// much of the width they take, and whether the course's topics and the notes' tree are shown or
// folded away. Whether the pair is open is the panes' own layout (stored with it).

export const BESIDE_KEY = 'notes-beside'

export interface BesidePrefs {
  side: NotesSide
  /** The notes pane's share of the width, in percent (the tree included). */
  share: number
  /** The course's topics are shown beside its text (false: folded away, a button brings them). */
  topics: boolean
  /** The notes' tree is shown beside them (false: folded to a rail with a button). */
  tree: boolean
}

export const DEFAULT_BESIDE: BesidePrefs = { side: 'right', share: 45, topics: true, tree: true }
export const SHARE_MIN = 25
export const SHARE_MAX = 75

/** Stored prefs, read as untrusted: anything off falls back to the default, field by field. */
export function parseBeside(stored: unknown): BesidePrefs {
  if (typeof stored !== 'object' || stored === null || (stored as { v?: unknown }).v !== 1) {
    return DEFAULT_BESIDE
  }
  const { side, share, topics, tree } = stored as {
    side?: unknown
    share?: unknown
    topics?: unknown
    tree?: unknown
  }
  return {
    side: side === 'left' || side === 'right' ? side : DEFAULT_BESIDE.side,
    share:
      typeof share === 'number' &&
      Number.isFinite(share) &&
      share >= SHARE_MIN &&
      share <= SHARE_MAX
        ? share
        : DEFAULT_BESIDE.share,
    topics: typeof topics === 'boolean' ? topics : DEFAULT_BESIDE.topics,
    tree: typeof tree === 'boolean' ? tree : DEFAULT_BESIDE.tree,
  }
}

export interface BesideStore {
  getSnapshot: () => BesidePrefs
  subscribe: (listener: () => void) => () => void
  set: (change: Partial<BesidePrefs>) => void
}

/** Starts with the default and reads the device once; every change is written at once. */
export function createBesideStore(local: LocalStore): BesideStore {
  let prefs = DEFAULT_BESIDE
  let touched = false
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const listener of [...listeners]) listener()
  }
  local.get<unknown>(BESIDE_KEY).then(
    (stored) => {
      if (touched) return
      prefs = parseBeside(stored)
      emit()
    },
    () => undefined,
  )
  return {
    getSnapshot: () => prefs,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set(change) {
      const merged = { ...prefs, ...change }
      // A width out of range is held at its edge (a divider dragged far).
      const share = Math.min(SHARE_MAX, Math.max(SHARE_MIN, merged.share))
      const next = parseBeside({ v: 1, ...merged, share })
      if (
        next.side === prefs.side &&
        next.share === prefs.share &&
        next.topics === prefs.topics &&
        next.tree === prefs.tree
      ) {
        return
      }
      touched = true
      prefs = next
      local.set(BESIDE_KEY, { v: 1, ...next }).catch(() => undefined)
      emit()
    },
  }
}
