import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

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

// ---- a theme changing --------------------------------------------------------------------------

type TransitionDocument = Document & {
  startViewTransition?: (update: () => unknown) => { finished: Promise<unknown> }
}

/**
 * Runs `update` (which changes the theme on <html>) as a short cross-fade of the whole page from
 * the old colours to the new: the browser's view transition, opacity alone, --duration-screen on
 * --ease-out (motion.css). For a theme picked with the pointer in Aparência only, an occasional
 * act; a keyboard command or arrowing through the list changes at once, as does reduced motion or
 * a browser without view transitions.
 */
export function fadeThemeChange(update: () => unknown): void {
  const doc = typeof document === 'undefined' ? null : (document as TransitionDocument)
  if (doc === null || reducedMotion() || typeof doc.startViewTransition !== 'function') {
    void update()
    return
  }
  const rootElement = doc.documentElement
  rootElement.dataset['themeFade'] = ''
  const transition = doc.startViewTransition(() => update())
  void transition.finished
    .catch(() => undefined)
    .then(() => {
      delete rootElement.dataset['themeFade']
    })
}

// ---- items that change places -------------------------------------------------------------------

/** --duration-panel on --ease-out (tokens.css): a row or a bar item sliding to its new place. */
const SHIFT_MS = 200
const SHIFT_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'
const SHIFT_ID = 'ui-layout-shift'

/**
 * When the order of the items in `container` (each marked `data-motion-key`) changes, those that
 * moved slide from where they were (transform only) and one that was not there fades in, so the
 * eye follows what changed. Only when `keys` change (never on a re-render), never under reduced
 * motion. A slide still running when the order changes again is cut and measured from its place.
 */
export function useLayoutShift(
  container: RefObject<HTMLElement | null>,
  keys: readonly string[],
): void {
  const last = useRef<{ order: string; boxes: Map<string, DOMRect> } | null>(null)
  const order = keys.join(' ')
  useLayoutEffect(() => {
    const element = container.current
    if (element === null) return
    const items = [...element.querySelectorAll<HTMLElement>('[data-motion-key]')]
    for (const item of items) {
      if (typeof item.getAnimations !== 'function') continue
      for (const animation of item.getAnimations()) {
        if (animation.id === SHIFT_ID) animation.cancel()
      }
    }
    const boxes = new Map<string, DOMRect>()
    for (const item of items) {
      const key = item.dataset['motionKey']
      if (key !== undefined) boxes.set(key, item.getBoundingClientRect())
    }
    const before = last.current
    last.current = { order, boxes }
    if (before === null || before.order === order || reducedMotion()) return
    for (const item of items) {
      const key = item.dataset['motionKey']
      const to = key === undefined ? undefined : boxes.get(key)
      if (to === undefined || typeof item.animate !== 'function') continue
      const from = key === undefined ? undefined : before.boxes.get(key)
      const frames =
        from === undefined
          ? [
              { opacity: 0, transform: 'scale(0.96)' },
              { opacity: 1, transform: 'none' },
            ]
          : [
              {
                transform: `translate(${String(from.left - to.left)}px, ${String(from.top - to.top)}px)`,
              },
              { transform: 'none' },
            ]
      if (
        from !== undefined &&
        Math.abs(from.left - to.left) < 1 &&
        Math.abs(from.top - to.top) < 1
      ) {
        continue
      }
      item.animate(frames, { duration: SHIFT_MS, easing: SHIFT_EASING, id: SHIFT_ID })
    }
  }, [container, order])
}
