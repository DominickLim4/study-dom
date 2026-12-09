import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/ui'
import { isTypingTarget } from '@/ui/typing'
import { reducedMotion } from '@/ui/motion'
import { guidesStrings } from '@/app/guides/strings'
import { OVERLAY_SELECTOR, readScreen, screenFree } from '@/app/guides/start'
import type { Tour as TourData } from '@/app/guides/tours'
import { findTarget, isShown, stepsShown } from './targets'
import {
  cutoutRect,
  isPhone,
  placeBalloon,
  rectTransform,
  sameRect,
  visiblePart,
  type Placement,
  type Rect,
  type Size,
} from './geometry'
import './tour.css'

// The guided tour over a screen: the screen dims, with a rounded cut-out around the part a step
// is about, and a balloon beside it says what the part is for. The balloon is a dialog that does
// not trap the keyboard (the screen stays usable); it takes the focus when the tour starts and
// gives it back when the tour ends. Between steps the cut-out and the balloon glide (transform
// and opacity only); under reduced motion they jump.

const text = guidesStrings.balloon
const GLIDE_MS = 360
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const HOLE_RADIUS = 14

export type TourEnd = 'done' | 'skipped'

export interface TourProps {
  tour: TourData
  /** The guide of the area on screen now: when it is another area's, this tour ends. */
  here: string
  /** Called once, when the tour ends: finished with Concluir, or closed (Pular, Esc). */
  onEnd: (how: TourEnd) => void
  /**
   * The control that showed the tour, where the focus goes back when it ends. Without one, the
   * focus goes back to whatever had it when the tour started.
   */
  opener?: HTMLElement | null
  /**
   * Given to a tour that starts by itself: called instead of coming on screen when, as it comes, a
   * menu or dialog is open or someone types (the screen was free when the tour was chosen, but a
   * menu may have opened while its code loaded). The tour then takes nothing, not even the focus.
   */
  onBusyScreen?: (() => void) | undefined
}

interface Layout {
  step: number
  /** The cut-out; null when the step points at nothing on screen. */
  cut: Rect | null
  /** Where the hole is drawn: the cut-out, or the last one while it fades out. */
  hole: Rect | null
  place: Placement
  viewport: Size
}

function viewportSize(): Size {
  return { width: window.innerWidth, height: window.innerHeight }
}

function sameLayout(a: Layout | null, b: Layout): boolean {
  return (
    a !== null &&
    a.step === b.step &&
    sameRect(a.cut, b.cut) &&
    a.place.side === b.place.side &&
    a.place.x === b.place.x &&
    a.place.y === b.place.y &&
    a.place.arrow === b.place.arrow &&
    a.viewport.width === b.viewport.width &&
    a.viewport.height === b.viewport.height
  )
}

/** The rectangle `rect` shrunk toward its middle by `factor`: where a new cut-out opens from. */
function shrunk(rect: Rect, factor: number): Rect {
  const width = rect.width * factor
  const height = rect.height * factor
  return {
    x: rect.x + (rect.width - width) / 2,
    y: rect.y + (rect.height - height) / 2,
    width,
    height,
  }
}

export function Tour({ tour, here, onEnd, opener = null, onBusyScreen }: TourProps) {
  const [steps] = useState(() => stepsShown(tour.steps))
  const [index, setIndex] = useState(0)
  const [layout, setLayout] = useState<Layout | null>(null)
  const balloonRef = useRef<HTMLDivElement>(null)
  const holeRef = useRef<SVGRectElement>(null)
  const ringRef = useRef<SVGRectElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const scrimRef = useRef<SVGSVGElement>(null)
  const ended = useRef(false)
  const shown = useRef<Layout | null>(null)
  const maskId = useId()
  const textId = useId()

  const step = steps[index]
  const total = steps.length
  const last = index === total - 1

  const end = useCallback(
    (how: TourEnd) => {
      if (ended.current) return
      ended.current = true
      onEnd(how)
    },
    [onEnd],
  )

  const go = useCallback(
    (delta: number) => {
      const next = index + delta
      if (next < 0) return
      if (next >= total) end('done')
      else setIndex(next)
    },
    [end, index, total],
  )

  // A tour with nothing to show ends at once; a tour whose area was left ends too (seen).
  useEffect(() => {
    if (total === 0) end('done')
    else if (here !== tour.id) end('skipped')
  }, [end, here, total, tour.id])

  // The focus: into the balloon when the tour starts, back to its opener (or where it was) when it
  // ends. The opener is named rather than read from the focus: a click on a button does not focus
  // it in Safari, and the focus would go back to the page instead.
  const openerRef = useRef(opener)
  const onBusyRef = useRef(onBusyScreen)
  useLayoutEffect(() => {
    // Before the screen is painted with the tour over it, and before the focus moves (the balloon
    // taking it would close an open menu).
    if (onBusyRef.current !== undefined && !screenFree(readScreen(document))) {
      // It did not start, so it does not end either (nothing is marked seen).
      ended.current = true
      onBusyRef.current()
      return
    }
    let before = openerRef.current ?? document.activeElement
    const balloon = balloonRef.current
    balloon?.focus({ preventScroll: true })
    // Whatever opened the tour may still hand the focus back to where it came from (the palette,
    // a menu): the balloon takes it once more on the next frame, and the focus goes back there.
    const frame = requestAnimationFrame(() => {
      const now = document.activeElement
      if (balloon === null || balloon.contains(now)) return
      if (!(before instanceof HTMLElement) || !before.isConnected) before = now
      balloon.focus({ preventScroll: true })
    })
    return () => {
      cancelAnimationFrame(frame)
      const now = document.activeElement
      // Given back only when the person left it in the guide: a click elsewhere keeps its focus.
      const lost = now === null || now === document.body || balloon?.contains(now) === true
      if (before instanceof HTMLElement && before.isConnected && lost) {
        before.focus({ preventScroll: true })
      }
    }
  }, [])

  // The part a step points at comes into view when the step starts.
  useEffect(() => {
    if (step?.target == null) return
    const target = findTarget(step.target)
    if (target === null) return
    const rect = target.getBoundingClientRect()
    if (rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth) {
      return
    }
    target.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: reducedMotion() ? 'auto' : 'smooth',
    })
  }, [step])

  // Measured every frame: the cut-out follows its part when the window is resized, the screen
  // scrolls, or the part moves; the balloon follows the cut-out.
  useEffect(() => {
    if (step === undefined) return
    let frame = 0
    let target: HTMLElement | null = null
    const measure = () => {
      if (step.target !== null && (target === null || !target.isConnected || !isShown(target))) {
        target = findTarget(step.target)
      }
      const viewport = viewportSize()
      const visible = target === null ? null : visiblePart(target.getBoundingClientRect(), viewport)
      const cut = visible === null ? null : cutoutRect(visible, viewport)
      const balloon = balloonRef.current
      const size = { width: balloon?.offsetWidth ?? 0, height: balloon?.offsetHeight ?? 0 }
      const place = placeBalloon(cut, size, viewport)
      setLayout((current) => {
        const next: Layout = {
          step: index,
          cut,
          hole: cut ?? current?.hole ?? null,
          place,
          viewport,
        }
        return sameLayout(current, next) ? current : next
      })
      frame = requestAnimationFrame(measure)
    }
    measure()
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [index, step])

  // The glide: when a new step's layout arrives, the cut-out and the balloon travel there from
  // where the last step had them. Everything else (scrolling, resizing) follows without motion.
  useLayoutEffect(() => {
    if (layout === null) return
    const before = shown.current
    shown.current = layout
    const reduce = reducedMotion()
    const animate = (element: Element | null, keyframes: Keyframe[], duration = GLIDE_MS) => {
      if (element === null || typeof element.animate !== 'function') return
      element.animate(keyframes, { duration, easing: EASE })
    }

    if (before === null) {
      // The tour appears: the dimming fades in, the balloon rises a little.
      animate(scrimRef.current, [{ opacity: 0 }, { opacity: 1 }], 220)
      animate(
        balloonRef.current,
        reduce
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: risingFrom(layout.place) },
              { opacity: 1, transform: balloonTransform(layout.place) },
            ],
        260,
      )
      return
    }
    if (before.step === layout.step) return

    // The new step's words come in softly in every case; only the travel depends on motion.
    animate(contentRef.current, [{ opacity: 0 }, { opacity: 1 }], 200)
    if (reduce) return
    if (layout.cut !== null) {
      const drawn = { width: layout.cut.width, height: layout.cut.height }
      const from = before.cut ?? shrunk(layout.cut, 0.6)
      const frames = [
        { transform: rectTransform(from, drawn) },
        { transform: rectTransform(layout.cut, drawn) },
      ]
      animate(holeRef.current, frames)
      animate(ringRef.current, frames)
    }
    if (layout.place.side !== 'sheet') {
      animate(balloonRef.current, [
        { transform: balloonTransform(before.place) },
        { transform: balloonTransform(layout.place) },
      ])
    }
  }, [layout])

  // Keys: Esc closes, the arrows change step. Left alone while the person types somewhere or
  // another menu or dialog has the keyboard.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      const focus = document.activeElement
      const inBalloon = focus !== null && balloonRef.current?.contains(focus) === true
      if (!inBalloon && (isTypingTarget(focus) || document.querySelector(OVERLAY_SELECTOR))) return
      if (event.key === 'Escape') {
        event.preventDefault()
        end('skipped')
      } else if (event.key === 'ArrowRight' && (inBalloon || focus === document.body)) {
        event.preventDefault()
        go(1)
      } else if (event.key === 'ArrowLeft' && (inBalloon || focus === document.body)) {
        event.preventDefault()
        go(-1)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [end, go])

  if (step === undefined) return null

  const cut = layout?.cut ?? null
  // The hole stays drawn where it last was while it fades out (a step in the middle of the screen).
  const hole = layout?.hole ?? null
  const place = layout?.place ?? null
  const side = place?.side ?? (isPhone(viewportSize()) ? 'sheet' : 'center')
  const arrow = place?.arrow ?? null

  return createPortal(
    <div className="tour" data-side={side}>
      <svg ref={scrimRef} className="tour-scrim" aria-hidden="true" focusable="false">
        <defs>
          <mask id={maskId}>
            <rect width="100%" height="100%" fill="white" />
            {hole === null ? null : (
              <rect
                ref={holeRef}
                className="tour-hole"
                width={hole.width}
                height={hole.height}
                rx={HOLE_RADIUS}
                fill="black"
                style={{
                  transform: rectTransform(hole, hole),
                  opacity: cut === null ? 0 : 1,
                }}
              />
            )}
          </mask>
        </defs>
        <rect className="tour-dim" width="100%" height="100%" mask={`url(#${maskId})`} />
        {hole === null ? null : (
          <rect
            ref={ringRef}
            className="tour-ring"
            width={hole.width}
            height={hole.height}
            rx={HOLE_RADIUS}
            style={{
              transform: rectTransform(hole, hole),
              opacity: cut === null ? 0 : 1,
            }}
          />
        )}
      </svg>
      <div
        ref={balloonRef}
        className="tour-balloon"
        role="dialog"
        aria-modal="false"
        aria-label={text.label(tour.area)}
        aria-describedby={textId}
        tabIndex={-1}
        data-side={side}
        data-placed={place === null ? undefined : ''}
        style={
          side === 'sheet' || place === null ? undefined : { transform: balloonTransform(place) }
        }
      >
        {arrow === null ? null : (
          <span
            className="tour-arrow"
            aria-hidden="true"
            style={side === 'left' || side === 'right' ? { top: arrow } : { left: arrow }}
          />
        )}
        <div ref={contentRef} className="tour-content" aria-live="polite" aria-atomic="true">
          <p className="tour-progress">{text.progress(index + 1, total)}</p>
          <h2 className="tour-title">{step.title}</h2>
          <p id={textId} className="tour-text">
            {step.text}
          </p>
        </div>
        <div className="tour-actions">
          <Button
            size="sm"
            variant="ghost"
            className="tour-skip"
            aria-label={text.skipLabel}
            onClick={() => {
              end('skipped')
            }}
          >
            {text.skip}
          </Button>
          <span className="tour-actions-end">
            {index === 0 ? null : (
              <Button
                size="sm"
                onClick={() => {
                  go(-1)
                }}
              >
                {text.back}
              </Button>
            )}
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                go(1)
              }}
            >
              {last ? text.done : text.next}
            </Button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Where the balloon is drawn; a sheet sits at the bottom by its style and is not moved. */
function balloonTransform(place: Placement): string {
  return place.side === 'sheet' ? 'none' : `translate(${String(place.x)}px, ${String(place.y)}px)`
}

/** The balloon a little lower than where it goes: where it rises from when the tour appears. */
function risingFrom(place: Placement): string {
  return place.side === 'sheet' ? 'translateY(24px)' : `${balloonTransform(place)} translateY(10px)`
}
