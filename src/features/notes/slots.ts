import { useSyncExternalStore, type ComponentType } from 'react'
import type { VaultPath } from '@/platform/types'
import type { FrontmatterValue } from '@/vault'

// What the app may add to the notes area without the notes knowing what it adds: titles of typed
// notes, and a component shown with notes of a type. (Components for fenced blocks are in the
// editor's context.)

/** A note whose frontmatter has a `type` (lesson, course, problem, track) and a `title`. */
export interface TypedNote {
  type: string
  title: string
}

/** What the app knows of typed notes; the notes ask, and listen for changes. */
export interface TypedNotes {
  /** The type and title of the note at `path`, or null for a plain note (or one not known yet). */
  get(path: VaultPath): TypedNote | null
  /** Changes whenever what `get` answers may have changed. */
  version(): number
  subscribe(listener: () => void): () => void
}

export interface NoteAccessoryProps {
  path: VaultPath
  /** Above the text, under the title; or after the text. */
  placement: 'top' | 'end'
  /** Shows a note here, or beside this view with `beside`. */
  open: (path: VaultPath, options?: { beside?: boolean }) => void
  /** The note's frontmatter as it reads now, unsaved changes included; null without one. */
  frontmatter: string | null
  /**
   * Changes one key of the note's frontmatter (null removes it) as an edit saved with the note, by
   * the same pipeline as typing; false when the frontmatter cannot be edited that way.
   */
  setFrontmatter: (key: string, value: FrontmatterValue | null) => boolean
}

/** Components shown with notes of a frontmatter type, by type. */
export type NoteAccessories = Readonly<Record<string, ComponentType<NoteAccessoryProps>>>

const NO_SUBSCRIBE = () => () => undefined
const NO_NOTE = () => null

/** The type and title of `path`, re-rendering when the app learns something new. */
export function useTypedNote(types: TypedNotes | null, path: VaultPath): TypedNote | null {
  return useSyncExternalStore(
    types === null ? NO_SUBSCRIBE : (listener) => types.subscribe(listener),
    types === null ? NO_NOTE : () => types.get(path),
  )
}

const NO_VERSION = () => 0

/** Re-renders whenever the app's typed notes change; the version is only a signal. */
export function useTypedNotesVersion(types: TypedNotes | null): number {
  return useSyncExternalStore(
    types === null ? NO_SUBSCRIBE : (listener) => types.subscribe(listener),
    types === null ? NO_VERSION : () => types.version(),
  )
}

/** The name a note is shown by: its typed title, else its file name without '.md'. */
export function shownTitle(typed: TypedNote | null, path: VaultPath): string {
  return typed?.title ?? path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
}
