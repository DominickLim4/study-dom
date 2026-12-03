import { useEffect, useState } from 'react'

// The one answer to "should this move?". The app writes it on <html> before the first render
// (data-motion: the device's choice in Leitura e visão, or the system's prefers-reduced-motion
// when it follows the system), and every stylesheet and script reads it from there. Where nothing
// wrote it (a component on its own in a test), the system's setting decides.

const SYSTEM_REDUCED = '(prefers-reduced-motion: reduce)'

function root(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.documentElement
}

/** True when motion is reduced: what moves keeps its change of state and loses the travel. */
export function reducedMotion(): boolean {
  const chosen = root()?.dataset['motion']
  if (chosen === 'reduce') return true
  if (chosen === 'full') return false
  return typeof matchMedia === 'function' && matchMedia(SYSTEM_REDUCED).matches
}

/**
 * True when decorative motion may play (a pack leaning toward the pointer, entrances): not under
 * reduced motion, and not with celebrations and decorations turned off on this device.
 */
export function decorativeMotion(): boolean {
  return !reducedMotion() && root()?.dataset['celebrations'] !== 'off'
}

// ---- entrances ---------------------------------------------------------------------------------

/** How long a list counts as first showing: its stagger (12 rows) has played out by then. */
export const ENTRANCE_WINDOW_MS = 1000

/**
 * True while a list first shows, from the moment it is ready: put `data-stagger` on it only then,
 * so rows that arrive later (a filter, a new item) are simply there, and a re-render never deals
 * the list again. Under reduced motion or with Comemorações off the stylesheet plays nothing.
 */
export function useEntrance(ready = true): boolean {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!ready || done) return
    const timer = setTimeout(() => {
      setDone(true)
    }, ENTRANCE_WINDOW_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [ready, done])
  return ready && !done
}

const ENTRANCES = {
  /**
   * A new screen in a pane: it rises a little and fades in (--duration-screen). It starts faint,
   * not invisible: navigating never shows an empty sheet, even for a frame.
   */
  screen: {
    keyframes: [
      { opacity: 0.15, transform: 'translateY(8px)' },
      { opacity: 1, transform: 'none' },
    ],
    duration: 220,
  },
  /** The next card of a session comes in from the side, as the flashcards' do. */
  card: {
    keyframes: [
      { opacity: 0, transform: 'translateX(20px)' },
      { opacity: 1, transform: 'none' },
    ],
    duration: 240,
  },
} as const

/**
 * Plays an entrance on an element that stays in the page (a pane's scroller, a session's card),
 * for a change it shows rather than a mount. Continuity, not decoration: only reduced motion
 * stops it. The animation ends on the element's own style and holds nothing afterwards.
 */
export function playEntrance(element: HTMLElement | null, kind: keyof typeof ENTRANCES): void {
  if (element === null || typeof element.animate !== 'function' || reducedMotion()) return
  const { keyframes, duration } = ENTRANCES[kind]
  element.animate(
    keyframes.map((frame) => ({ ...frame })),
    {
      duration,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  )
}
