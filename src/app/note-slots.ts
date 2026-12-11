import type { ComponentType } from 'react'
import {
  fencedBlockSlot,
  noteAccessorySlot,
  typedNotesSlot,
  type ModuleRegistry,
  type NoteAccessoryProps,
  type Slot,
  type TypedNotes,
} from '@/kernel'
import type { FencedBlockRenderers, NoteAccessories } from '@/features/notes'
import type { ActivityKind } from '@/vault'
import { combineTypedNotes } from './typed-notes'

// The slots of the notes as the app fills them: what is known of typed notes, a component shown
// with notes of a type, and a component that draws a fenced block. The app's own pieces come from its hosts; the keys they take
// are kept from the modules (see ./modules), which add theirs through the registry.

/**
 * The fence languages drawn as activities. Written out rather than taken from the vault's format
 * module, which would bring the problems module (and the YAML library behind it) into the first
 * load; the type keeps the list in step with ACTIVITY_KINDS.
 */
export const ACTIVITY_LANGUAGES = [
  'quiz',
  'exercise',
  'card',
] as const satisfies readonly ActivityKind[]

/** The note types whose bar the app shows itself. */
const APP_NOTE_BARS = ['lesson', 'course', 'problem'] as const

/**
 * The note types the app's catalogs know (which notes are of them, and their titles); no module
 * speaks for them. A roadmap's note is one until the index is a module's (phase B2): the focus
 * timer names a session on it by this title, though its bar is a module's.
 */
const APP_NOTE_TYPES = ['lesson', 'track', 'course', 'problem'] as const

/** The keys the app fills itself in each slot of the notes; no module may take them. */
export const APP_SLOT_KEYS: Readonly<Record<string, readonly string[]>> = {
  [noteAccessorySlot.id]: APP_NOTE_BARS,
  [fencedBlockSlot.id]: ACTIVITY_LANGUAGES,
  [typedNotesSlot.id]: APP_NOTE_TYPES,
}

export interface NoteSlotMaps {
  accessories: NoteAccessories
  blocks: FencedBlockRenderers
}

/** The app's own pieces: the courses' (lessons, activities), then the bars of a course and a problem. */
export function appNoteSlots(parts: {
  courses: NoteSlotMaps
  course: ComponentType<NoteAccessoryProps>
  problem: ComponentType<NoteAccessoryProps>
}): NoteSlotMaps {
  return {
    blocks: parts.courses.blocks,
    accessories: {
      ...parts.courses.accessories,
      course: parts.course,
      problem: parts.problem,
    },
  }
}

/** A slot's map: the app's pieces, then what the modules put in it (the registry keeps them apart). */
function filled<T>(app: Readonly<Record<string, T>>, registry: ModuleRegistry, slot: Slot<T>) {
  const entries = registry.slot(slot)
  if (entries.size === 0) return app
  const map: Record<string, T> = { ...app }
  for (const [key, { value }] of entries) map[key] = value
  return map
}

/** The app's maps with the modules' pieces added, as the notes are given them. */
export function withModuleSlots(app: NoteSlotMaps, registry: ModuleRegistry): NoteSlotMaps {
  return {
    accessories: filled(app.accessories, registry, noteAccessorySlot),
    blocks: filled(app.blocks, registry, fencedBlockSlot),
  }
}

/** A module's typed notes, answering only for its own type (the slot's key). */
function ownType(type: string, source: TypedNotes): TypedNotes {
  return {
    get(path) {
      const note = source.get(path)
      return note?.type === type ? note : null
    },
    version: () => source.version(),
    subscribe: (listener) => source.subscribe(listener),
  }
}

/** The app's catalogs, in their order, then what each module knows, in the order of the list. */
export function withModuleTypedNotes(
  app: readonly TypedNotes[],
  registry: ModuleRegistry,
): TypedNotes {
  const modules = [...registry.slot(typedNotesSlot)].map(([type, { value }]) =>
    ownType(type, value),
  )
  return combineTypedNotes([...app, ...modules])
}
