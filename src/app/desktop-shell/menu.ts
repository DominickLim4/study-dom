import type { ShellMenuCommand } from '@/platform/types'

// The app installed on a Mac: the commands of the system's menu bar, and its answer when the
// person (or the system, to shut down) asks it to quit.

/** The app's command behind each item of the menu bar; looking for updates is apart. */
const COMMAND_OF: Record<Exclude<ShellMenuCommand, 'check-update'>, string> = {
  settings: 'nav.settings',
  'new-note': 'notes.new',
  palette: 'palette.toggle',
  shortcuts: 'help.shortcuts',
}

/**
 * A key press the page's own shortcut took can reach the menu item with the same keys too: within
 * this time, the menu's run is that same press.
 */
export const SAME_PRESS_MS = 500

export interface MenuCommandDeps {
  /** Runs an app command; false when it is not available now. */
  run(id: string): boolean
  ranFromKeyboardWithin(id: string, ms: number): boolean
  checkForUpdate(): void
}

export function runMenuCommand(command: ShellMenuCommand, deps: MenuCommandDeps): void {
  if (command === 'check-update') {
    deps.checkForUpdate()
    return
  }
  const id = COMMAND_OF[command]
  if (deps.ranFromKeyboardWithin(id, SAME_PRESS_MS)) return
  deps.run(id)
}

/** The answer to a request to quit: yes once every pending edit is saved; otherwise stay and say so. */
export function quitAnswer({
  flush,
  onBlocked,
}: {
  flush: () => Promise<boolean>
  onBlocked: () => void
}): () => Promise<boolean> {
  return async () => {
    const saved = await flush().catch(() => false)
    if (!saved) onBlocked()
    return saved
  }
}
