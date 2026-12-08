import { useLayoutEffect } from 'react'
import { getCommands, isAvailable, noteRanFromKeyboard } from './registry'
import { findByShortcut } from './shortcuts'

/**
 * Runs the command whose shortcut was pressed, anywhere in the window.
 *
 * Installed in a layout effect so the listener exists before the browser paints the screen that
 * mounted it: with a passive effect, a key pressed right after the screen appears could arrive
 * before the effect ran and be lost. Commands that carry a shortcut are registered the same way.
 */
export function useGlobalShortcuts(apple: boolean): void {
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      const command = findByShortcut(event, getCommands().filter(isAvailable), apple)
      if (command === undefined) return
      event.preventDefault()
      noteRanFromKeyboard(command.id)
      void command.run()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [apple])
}
