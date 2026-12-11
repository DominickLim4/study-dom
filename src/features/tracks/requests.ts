import { useSyncExternalStore } from 'react'

// What Roadmaps is asked from anywhere (the palette, "Novo", its screens) and its provider does,
// mounted while a vault is open: the "Novo roadmap" guide (or the same guide straight on the
// paste, "Importar roadmap"), a note marked as studied, and "Nova categoria…" asked for away from
// the list, which the list opens once it shows.

export type GuideMode = 'new' | 'import'

let guide: ((mode: GuideMode) => void) | null = null

/** Shows the "Novo roadmap" guide, through the provider mounted now. */
export function newRoadmap(): void {
  guide?.('new')
}

/** Shows the guide on the paste ("Importar roadmap"), through the provider mounted now. */
export function importRoadmap(): void {
  guide?.('import')
}

/** The provider's way to show the guide, until the returned function is called. */
export function provideGuide(show: (mode: GuideMode) => void): () => void {
  guide = show
  return () => {
    if (guide === show) guide = null
  }
}

let studier: (() => Promise<void>) | null = null

/** Marks the note the focused pane shows as studied, through the provider mounted now. */
export function markFocusedNoteStudied(): Promise<void> {
  return studier?.() ?? Promise.resolve()
}

/** The provider's way to mark the focused note, until the returned function is called. */
export function provideStudied(mark: () => Promise<void>): () => void {
  studier = mark
  return () => {
    if (studier === mark) studier = null
  }
}

let categoryAsked = false
const listeners = new Set<() => void>()

function setCategoryAsked(next: boolean): void {
  if (categoryAsked === next) return
  categoryAsked = next
  for (const listener of [...listeners]) listener()
}

/** "Nova categoria…" asked for: the list opens its dialog when it shows. */
export function askNewCategory(): void {
  setCategoryAsked(true)
}

/** The list showed the dialog asked for (or the vault closed): the request is let go. */
export function newCategoryShown(): void {
  setCategoryAsked(false)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const asked = () => categoryAsked

/** Whether "Nova categoria…" waits for the list; re-renders when that changes. */
export function useNewCategoryAsked(): boolean {
  return useSyncExternalStore(subscribe, asked, asked)
}
