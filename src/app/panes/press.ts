// A press of the pointer in progress: a mouse button held, a finger or a pen down. The panes keep
// their places until it ends. Placing a pane anew takes its node out of the page for an instant,
// and a screen that becomes narrower may draw its areas anew; a browser drops the click whose
// pressed element left the page, so a pane that arrives (opened by something that finished
// loading) between the press and the release would swallow the click.
//
// Nothing renders when a press starts or ends: whoever held something back asks to hear of the
// end (`onRelease`), and hears of it in a task of its own, once the click has been handled.

export interface PressWatch {
  /** True from a primary press until its click (or its end without one). Read when asked. */
  pressed: () => boolean
  /** Called once a press has ended and its click, if any, has been handled. */
  onRelease: (listener: () => void) => () => void
}

/** Watches the presses that reach `target` (the window), in the capture phase. */
export function createPressWatch(target: EventTarget): PressWatch {
  let pressed = false
  let ending: ReturnType<typeof setTimeout> | null = null
  const listeners = new Set<() => void>()

  const finish = () => {
    ending = null
    pressed = false
    for (const listener of [...listeners]) listener()
  }
  /** Ends the press after the current task (the one that dispatches the release and the click). */
  const end = () => {
    ending ??= setTimeout(finish, 0)
  }

  target.addEventListener(
    'pointerdown',
    (event) => {
      const { isPrimary, button } = event as PointerEvent
      if (!isPrimary || button !== 0) return
      if (ending !== null) clearTimeout(ending)
      ending = null
      pressed = true
    },
    true,
  )
  // The click reaches the window first: from here on, what renders may place the panes anew
  // (the click is already bound to its element).
  target.addEventListener(
    'click',
    () => {
      if (!pressed) return
      pressed = false
      end()
    },
    true,
  )
  target.addEventListener(
    'pointerup',
    (event) => {
      if (pressed && (event as PointerEvent).isPrimary) end()
    },
    true,
  )
  const cancel = () => {
    if (!pressed) return
    pressed = false
    end()
  }
  target.addEventListener('pointercancel', cancel, true)
  // A drag that starts ends the press: no release and no click come after one (WebKit sends no
  // pointercancel either, so this is the only end it hears).
  target.addEventListener('dragstart', cancel, true)
  // The window's own blur (another app or tab), not an element's on its way to the window.
  target.addEventListener('blur', (event) => {
    if (event.target === target) cancel()
  })

  return {
    pressed: () => pressed,
    onRelease: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

let watch: PressWatch | null = null

/** The presses of this window. */
export function windowPresses(): PressWatch {
  watch ??= createPressWatch(window)
  return watch
}
