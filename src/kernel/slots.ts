import type { ComponentType } from 'react'
import type { VaultPath } from '@/platform/types'
import type { FrontmatterValue, IndexedTask } from '@/vault'
import type { Place } from './places'

// Slots: places where one part of the app shows what another part gives, without the two knowing
// each other. A slot is a map by key: the app fills some keys itself, and a module may add others
// in its definition (`slots`). The props of the slots the notes read live here, so a module can
// fill them without importing the notes.

/** A place filled by key with values of type `T`. */
export interface Slot<T> {
  readonly id: string
  /** Only carries `T` for the compiler; never set. */
  readonly __value?: T
}

export function defineSlot<T>(id: string): Slot<T> {
  return Object.freeze({ id })
}

/** A value a module puts in a slot under a key. */
export interface SlotContribution {
  slot: Slot<unknown>
  key: string
  value: unknown
}

/** Checks the value against the slot, then lets it go in a definition's list. */
export function contribute<T>(slot: Slot<T>, key: string, value: T): SlotContribution {
  return { slot, key, value }
}

// ---- the slots of the notes --------------------------------------------------------------------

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

/** A fenced code block of a note, as handed to the component the app registered for its language. */
export interface FencedBlockSource {
  /** The fence's language word, as written (`quiz`). */
  language: string
  /** The text between the fences, as in the document. */
  source: string
}

export interface FencedBlockProps extends FencedBlockSource {
  /** The note the block is in. */
  path: VaultPath
  /** False when the block sits inside another block (a list item, a quote). */
  topLevel: boolean
  /** The blocks of the note before this one whose language has a component, in order. */
  earlier: readonly FencedBlockSource[]
  /**
   * Given while the note is editable: puts `source` in place of the block's text, as an edit of
   * the note (undone like any other). A component offers it to change the block by a form.
   */
  replaceSource?: (source: string) => void
}

/** A note whose frontmatter has a `type` (lesson, course, problem, track…) and a `title`. */
export interface TypedNote {
  type: string
  title: string
}

/** What a part of the app knows of typed notes; the notes ask, and listen for changes. */
export interface TypedNotes {
  /** The type and title of the note at `path`, or null for a plain note (or one not known yet). */
  get(path: VaultPath): TypedNote | null
  /** Changes whenever what `get` answers may have changed. */
  version(): number
  subscribe(listener: () => void): () => void
}

/** A component shown with notes of a frontmatter type, by type. */
export const noteAccessorySlot: Slot<ComponentType<NoteAccessoryProps>> =
  defineSlot('note-accessory')

/** A component that draws a fenced block, by the fence's language. */
export const fencedBlockSlot: Slot<ComponentType<FencedBlockProps>> = defineSlot('fenced-block')

/**
 * What a module knows of the notes of one frontmatter type, by type. The key is the type: the app
 * drops an answer of any other type, so a module speaks only for its own notes. The app's catalogs
 * answer first, then the modules in the order of the list.
 *
 * The value lives in the module's definition, so it is stable and light: the module feeds it from
 * its own provider (which reaches the index through the session) and empties it when the provider
 * unmounts or the vault closes. A note a module types is treated as typed notes are: shown by the
 * title it gives, and not renamed nor moved from the note's header.
 */
export const typedNotesSlot: Slot<TypedNotes> = defineSlot('typed-notes')

// ---- the day's tasks ---------------------------------------------------------------------------

/**
 * The tasks of the day, for what the shell shows of them outside their area: the block "Para hoje"
 * of Início and the tick in the strip of the Atenção mode.
 *
 * The value lives in the module's definition, so it is stable: `Capture` and `List` are drawn inside
 * the shell, below the module's provider, and read it; `toggle` reaches the module's writer through
 * a store of the module and answers false while its provider is not mounted.
 */
export interface DayTasks {
  /** The capture field of Início (due today). */
  Capture: ComponentType
  /** Today's tasks, tickable in place, or the state standing for them. */
  List: ComponentType
  /** Where "Todas as tarefas" leads. */
  all: Place
  /** Ticks or unticks a task by the module's writer; true once it is saved. */
  toggle(task: IndexedTask, checked: boolean): Promise<boolean>
}

/**
 * The day's tasks, under the key `today` (the block of Início of that id). Without it, Início shows
 * no block "Para hoje" nor capture, as with the area hidden, and the strip ticks nothing.
 */
export const dayTasksSlot: Slot<DayTasks> = defineSlot('day-tasks')
