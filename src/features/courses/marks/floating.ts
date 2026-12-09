import {
  autoUpdate,
  computePosition,
  flip,
  hide,
  offset,
  shift,
  type Placement,
} from '@floating-ui/dom'
import { useLayoutEffect, useRef, type RefObject } from 'react'

/** Where a floating piece of the highlighter stands: a box on the screen, read anew each time. */
export type Anchor = () => DOMRect | null

/**
 * Keeps `floating` next to what `anchor` measures (a selection, a mark), above it unless there
 * is no room, while the page scrolls and resizes. Hidden while the anchor is off the screen.
 * The floating element is `position: fixed` (marks.css), in a portal on the page's body.
 */
export function useFloatingAt(
  floating: RefObject<HTMLElement | null>,
  anchor: Anchor | null,
  /** The element whose scrolling moves the anchor (the lesson's text). */
  context: RefObject<HTMLElement | null>,
  placement: Placement = 'top',
): void {
  const latest = useRef(anchor)
  const place = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    latest.current = anchor
  })
  const shown = anchor !== null
  useLayoutEffect(() => {
    const element = floating.current
    if (element === null || !shown) return
    const scrolled = context.current
    let last: DOMRect | null = null
    const reference = {
      getBoundingClientRect: () => {
        const box = latest.current?.() ?? null
        if (box !== null) last = box
        return last ?? new DOMRect(-9999, -9999, 0, 0)
      },
      ...(scrolled === null ? {} : { contextElement: scrolled }),
    }
    const update = () => {
      const gone = (latest.current?.() ?? null) === null
      void computePosition(reference, element, {
        strategy: 'fixed',
        placement,
        // Above or below, on whichever side has room; with room on neither (a short window,
        // large text), pulled back onto the screen over the text rather than cut off.
        middleware: [
          offset(8),
          flip({ padding: 8 }),
          shift({ padding: 8, crossAxis: true }),
          hide(),
        ],
      }).then(({ x, y, placement: side, middlewareData }) => {
        element.style.left = `${String(Math.round(x))}px`
        element.style.top = `${String(Math.round(y))}px`
        element.style.visibility =
          gone || middlewareData.hide?.referenceHidden === true ? 'hidden' : ''
        element.dataset['side'] = side.split('-')[0]
      })
    }
    place.current = update
    const stop = autoUpdate(reference, element, update, { animationFrame: false })
    return () => {
      place.current = null
      stop()
    }
  }, [context, floating, placement, shown])
  // Another anchor while shown (a new selection, one grown by the keyboard): placed at once, not
  // at the next scroll or resize.
  useLayoutEffect(() => {
    place.current?.()
  }, [anchor])
}
