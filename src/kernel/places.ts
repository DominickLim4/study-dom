import type { VaultPath } from '@/platform/types'

// Places: where a module can send the person without knowing the shell's URLs or panes. The shell
// installs the navigation at start (src/app/router.ts says how a place becomes an address); a
// module asks for an address or a move by place, and its own places are read and written by its
// `route.location` (see module.ts).

export type Place =
  | { name: 'home' }
  /**
   * A note of the vault, in the notes area; with `line`, the caret on the task written at that
   * line of its body (0 for the first), when the notes can put it there.
   */
  | { name: 'note'; path: VaultPath; line?: number }
  /** Any file of the vault, shown the way the app shows its kind (a drawing in Excalidraw). */
  | { name: 'file'; path: VaultPath }
  /**
   * A module's screen: its own path below its URL segment and the part after '?'. Both are read
   * by the module's `parse`; anything it does not understand is its default place.
   */
  | { name: 'module'; module: string; path?: readonly string[]; query?: string }
  /** A lesson, shown in its course: the course's folder and the lesson's link target. */
  | { name: 'lesson'; course: VaultPath; lesson: string }
  /**
   * A course, on its screen: the course's folder; with `module`, its presentation at that section
   * of its outline (the title of a '## ' heading of its course.md).
   */
  | { name: 'course'; course: VaultPath; module?: string }
  /**
   * What is at this path, shown by the module that keeps its top folder, as that module shows it
   * (its `route.location.ofPath`): a post on the blog. Any other file is shown as `file` is. Unlike
   * `file`, which always opens a note in the notes (to edit it).
   */
  | { name: 'item'; path: VaultPath }

export interface Navigation {
  /** The address of the place, for a link. */
  href(place: Place): string
  /** Shows the place in the focused pane; `replace` replaces the history entry instead of adding. */
  go(place: Place, options?: { replace?: boolean }): void
  /** What the focused pane shows, when it is a place (other screens of the app are not). */
  focused(): Place | null
}

/** Installed navigations, latest last; the latest is the one in use. */
let installed: readonly Navigation[] = []

function current(): Navigation {
  const navigation = installed.at(-1)
  if (navigation === undefined) {
    throw new Error('No navigation is installed: the shell installs one at start.')
  }
  return navigation
}

/**
 * Puts the navigation in use until the returned function is called. Undoing one that is no longer
 * the latest leaves the latest in use.
 */
export function installNavigation(navigation: Navigation): () => void {
  installed = [...installed, navigation]
  let active = true
  return () => {
    if (!active) return
    active = false
    installed = installed.filter((entry) => entry !== navigation)
  }
}

export function placeHref(place: Place): string {
  return current().href(place)
}

/** Shows the place in the focused pane. A screen moves its own pane with `usePane().go`. */
export function go(place: Place, options?: { replace?: boolean }): void {
  current().go(place, options)
}

export function focusedPlace(): Place | null {
  return current().focused()
}
