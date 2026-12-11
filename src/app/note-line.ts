import type { Place } from '@/kernel'
import type { VaultPath } from '@/platform/types'

// A note asked for at a line (`{ name: 'note', path, line }`, a task opened from a list): the
// notes put the caret on that line the next time the note shows, so they are asked first, and the
// note shows once they answered. The notes' host installs how (it loads the notes' code); without
// it, or when that code cannot be loaded, the note shows anyway, without the caret there.

/** Puts the caret of `path` on the task written at `line` of its body, the next time it shows. */
export type NoteLineFocus = (path: VaultPath, line: number) => Promise<void>

/** Installed ways, latest last; the latest is the one in use. */
let installed: readonly NoteLineFocus[] = []

/** Puts `focus` in use until the returned function is called. */
export function installNoteLineFocus(focus: NoteLineFocus): () => void {
  installed = [...installed, focus]
  let active = true
  return () => {
    if (!active) return
    active = false
    installed = installed.filter((entry) => entry !== focus)
  }
}

/** Shows `place` with `show`: a note at a line after the notes were asked for the caret there. */
export function showPlace(place: Place, show: () => void): void {
  const focus = installed.at(-1)
  if (place.name !== 'note' || place.line === undefined || focus === undefined) {
    show()
    return
  }
  // A focus that throws instead of rejecting is a failure like any other: the note shows.
  new Promise<void>((resolve) => {
    resolve(focus(place.path, place.line ?? 0))
  }).then(show, show)
}
