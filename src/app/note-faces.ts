import type { LocalStore } from '@/platform/types'
import { faceFor, type FaceId } from '@/ui/faces'
import { setDeviceFaces } from './theme/document-faces'
import { NO_THEME_FACES, type ThemeController, type ThemeFaces } from './theme/theme'

// The faces notes are read in on this device when a note does not pick its own: one for titles
// (and the greeting), one for text. Kept with the theme in the device store, never in the vault.

export const NOTE_FACES_KEY = 'note-faces'

export interface NoteFaces {
  title: FaceId
  text: FaceId
}

/** Jost for titles and for text, unless the device chose otherwise. */
export const DEFAULT_NOTE_FACES: NoteFaces = { title: 'jost', text: 'jost' }

/**
 * Anything unreadable falls back, part by part, to the default. A device that never chose has
 * nothing stored and follows the default; one that chose has both parts stored (`set` always
 * saves the pair), so a choice made under an earlier default is kept as it was.
 */
export function parseNoteFaces(stored: unknown): NoteFaces {
  if (typeof stored !== 'object' || stored === null) return DEFAULT_NOTE_FACES
  const record = stored as Record<string, unknown>
  return {
    title: faceFor('title', record['title']) ?? DEFAULT_NOTE_FACES.title,
    text: faceFor('text', record['text']) ?? DEFAULT_NOTE_FACES.text,
  }
}

export async function loadNoteFaces(local: LocalStore): Promise<NoteFaces> {
  try {
    return parseNoteFaces(await local.get<unknown>(NOTE_FACES_KEY))
  } catch {
    return DEFAULT_NOTE_FACES
  }
}

export interface NoteFacesState {
  getSnapshot: () => NoteFaces
  subscribe: (listener: () => void) => () => void
  /**
   * Saves on the device, then applies: what the screen shows is what a reload brings back. A
   * failed save still applies, for this session. Overlapping calls end at the last one.
   */
  set: (faces: NoteFaces) => Promise<void>
}

export function createNoteFacesState(
  local: LocalStore,
  initial: NoteFaces,
  apply: (faces: NoteFaces) => void,
): NoteFacesState {
  let faces = initial
  let wanted = initial
  const listeners = new Set<() => void>()
  apply(faces)
  return {
    getSnapshot: () => faces,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async set(next) {
      wanted = next
      await local.set(NOTE_FACES_KEY, next).catch(() => undefined)
      if (wanted !== next) return
      if (next.title === faces.title && next.text === faces.text) return
      faces = next
      apply(next)
      for (const listener of [...listeners]) listener()
    },
  }
}

/**
 * Puts the default faces on <html>, where the type roles read them, and fetches them; an active
 * created theme with faces of its own wins over them (theme/document-faces.ts).
 */
export function applyNoteFacesToDocument(faces: NoteFaces): void {
  setDeviceFaces(faces)
}

/**
 * The faces a note reads in when it picks none, as the notes area shows "Usar o padrão": the
 * device's, with the active created theme's in their place where it sets them.
 */
export function effectiveNoteFaces(
  device: Pick<NoteFacesState, 'getSnapshot' | 'subscribe'>,
  theme: Pick<ThemeController, 'getSnapshot' | 'subscribe'>,
): Pick<NoteFacesState, 'getSnapshot' | 'subscribe'> {
  let last: { device: NoteFaces; fonts: ThemeFaces; faces: NoteFaces } | null = null
  return {
    getSnapshot() {
      const own = device.getSnapshot()
      const snapshot = theme.getSnapshot()
      const fonts =
        snapshot.custom.find((entry) => entry.key === snapshot.theme)?.fonts ?? NO_THEME_FACES
      if (last !== null && last.device === own && last.fonts === fonts) return last.faces
      const faces: NoteFaces = { title: fonts.titles ?? own.title, text: fonts.text ?? own.text }
      const same =
        last !== null && last.faces.title === faces.title && last.faces.text === faces.text
      last = { device: own, fonts, faces: same && last !== null ? last.faces : faces }
      return last.faces
    },
    subscribe(listener) {
      const stopDevice = device.subscribe(listener)
      const stopTheme = theme.subscribe(listener)
      return () => {
        stopDevice()
        stopTheme()
      }
    },
  }
}
