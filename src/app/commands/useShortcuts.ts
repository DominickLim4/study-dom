import { useEffect } from 'react'
import { getCommands, isAvailable } from './registry'
import { findByShortcut } from './shortcuts'

/** Runs the command whose shortcut was pressed, anywhere in the window. */
export function useGlobalShortcuts(apple: boolean): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      const command = findByShortcut(event, getCommands().filter(isAvailable), apple)
      if (command === undefined) return
      event.preventDefault()
      void command.run()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [apple])
}
