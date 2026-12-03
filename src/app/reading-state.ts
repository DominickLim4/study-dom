import {
  DEFAULT_READING,
  READING_KEY,
  motionReduced,
  parseReadingPrefs,
  patchReadingPrefs,
  readingAttributes,
  type ReadingPrefs,
} from '@/features/settings/reading'
import type { LocalStore } from '@/platform/types'

// Leitura e visão on this device: read before the first render, saved before it is shown (a reload
// brings back what the screen shows), and written on <html> so the first frame already has it.

/** The bits of a MediaQueryList the state uses, so tests can drive it. */
export interface SystemMotionQuery {
  readonly matches: boolean
  addEventListener(type: 'change', listener: () => void): void
  removeEventListener(type: 'change', listener: () => void): void
}

export interface ReadingSnapshot {
  prefs: ReadingPrefs
  /** Whether motion is reduced now, by the device's choice or the system's. */
  reduced: boolean
  /** Whether the operating system asks for reduced motion. */
  systemReduced: boolean
}

export interface ReadingState {
  getSnapshot: () => ReadingSnapshot
  subscribe: (listener: () => void) => () => void
  /**
   * Saves on the device, then applies; a failed save still applies, for this session. Overlapping
   * calls apply in order, each on top of the last. Resolves to whether it was saved; never rejects.
   */
  update: (patch: Partial<ReadingPrefs>) => Promise<boolean>
  dispose: () => void
}

export async function loadReadingPrefs(local: LocalStore): Promise<ReadingPrefs> {
  try {
    return parseReadingPrefs(await local.get<unknown>(READING_KEY))
  } catch {
    return DEFAULT_READING
  }
}

/** Writes the choices on <html>, where the stylesheets and the motion check read them. */
export function applyReadingToDocument(prefs: ReadingPrefs, systemReduced: boolean): void {
  const root = document.documentElement
  const { attributes, textScale } = readingAttributes(prefs, systemReduced)
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null) root.removeAttribute(`data-${name}`)
    else root.setAttribute(`data-${name}`, value)
  }
  if (textScale === 1) root.style.removeProperty('--text-scale')
  else root.style.setProperty('--text-scale', String(textScale))
}

export function createReadingState(
  local: LocalStore,
  initial: ReadingPrefs,
  systemQuery: SystemMotionQuery | null,
  apply: (prefs: ReadingPrefs, systemReduced: boolean) => void = applyReadingToDocument,
): ReadingState {
  const systemReduced = () => systemQuery?.matches ?? false
  const snapshotOf = (prefs: ReadingPrefs): ReadingSnapshot => ({
    prefs,
    reduced: motionReduced(prefs.motion, systemReduced()),
    systemReduced: systemReduced(),
  })
  let snapshot = snapshotOf(initial)
  /** The preferences asked for last; ahead of the snapshot while their save is in flight. */
  let wanted = initial
  const listeners = new Set<() => void>()
  apply(snapshot.prefs, systemReduced())

  function set(prefs: ReadingPrefs): void {
    snapshot = snapshotOf(prefs)
    apply(prefs, systemReduced())
    for (const listener of [...listeners]) listener()
  }

  const onSystemChange = () => {
    set(snapshot.prefs)
  }
  systemQuery?.addEventListener('change', onSystemChange)

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async update(patch) {
      const next = patchReadingPrefs(wanted, patch)
      wanted = next
      const saved = await local.set(READING_KEY, next).then(
        () => true,
        () => false,
      )
      // A later call already applies on top of this one.
      if (wanted === next) set(next)
      return saved
    },
    dispose() {
      systemQuery?.removeEventListener('change', onSystemChange)
      listeners.clear()
    },
  }
}
