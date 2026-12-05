import { frontmatterKeyValue, type FrontmatterRefusal } from '@/vault'
import { faceFor, type FaceId } from '@/ui/faces'
import type { NoteBuffer } from '@/features/notes/buffer/note-buffer'

// A note may pick its own faces, one for its titles and one for its text, in its frontmatter
// (`font-title: fraunces`, `font-text: newsreader`). Without a key, or with a value this version
// does not know (or a face not made for that part: a handwritten one for text), the device default
// applies; the value stays in the file as it is.

export type FacePart = 'title' | 'text'

export const FACE_KEYS: Record<FacePart, string> = {
  title: 'font-title',
  text: 'font-text',
}

/** What a note picked for each part; null where it picked nothing this version can show. */
export type NoteFaceChoice = Record<FacePart, FaceId | null>

export type FaceSet = Record<FacePart, FaceId>

export const APP_FACES: FaceSet = { title: 'jost', text: 'jost' }

/** The faces of notes that pick none, as the device has them (the app's own pair by default). */
export interface DefaultFaces {
  getSnapshot: () => FaceSet
  subscribe: (listener: () => void) => () => void
}

export const FIXED_DEFAULT_FACES: DefaultFaces = {
  getSnapshot: () => APP_FACES,
  subscribe: () => () => undefined,
}

function faceAt(frontmatter: string, part: FacePart): FaceId | null {
  return faceFor(part, frontmatterKeyValue(frontmatter, FACE_KEYS[part]))
}

export function noteFacesOf(frontmatter: string | null): NoteFaceChoice {
  if (frontmatter === null) return { title: null, text: null }
  return { title: faceAt(frontmatter, 'title'), text: faceAt(frontmatter, 'text') }
}

export type FaceChange = { ok: true } | { ok: false; reason: FrontmatterRefusal }

/** What the menus that pick a note's faces need: the note's choice, the default, a way to pick. */
export interface NoteFaceControls {
  chosen: NoteFaceChoice
  defaults: FaceSet
  pick: (part: FacePart, face: FaceId | null) => void
}

/**
 * Picks `face` for one part of the note open in `buffer` (null: back to the default), as an edit
 * saved with the rest of the note.
 */
export function setNoteFace(buffer: NoteBuffer, part: FacePart, face: FaceId | null): FaceChange {
  const result = buffer.setFrontmatterKey(FACE_KEYS[part], face)
  return result.ok ? { ok: true } : { ok: false, reason: result.reason }
}
