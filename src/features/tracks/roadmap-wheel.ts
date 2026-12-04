import { zoomAt, ZOOM, type View } from './roadmap-geometry'

// What the wheel does over the canvas. A mouse wheel's notch zooms one step at the pointer (the
// step of the zoom buttons), gliding there unless motion is reduced (glideView); a trackpad's two-finger scroll pans; Ctrl with the wheel (and a
// trackpad's pinch, which the browser sends as Ctrl and the wheel) zooms smoothly at the pointer;
// Shift with the wheel pans sideways.
//
// The browser does not say which device sent a wheel event, so this guesses: a notch comes in
// lines or pages, or as a large vertical step with nothing sideways, while a trackpad starts its
// scroll with small steps, often with some sideways movement. The guess is made at the first event
// of a burst and kept while the events keep coming, so a trackpad's fast flick (or its momentum)
// never turns into zoom halfway through, and a mouse spun fast keeps zooming. A mouse in
// free-spinning or high-resolution mode, which sends small steps, pans instead of zooming.

export type WheelKind = 'pinch' | 'notch' | 'scroll'

export interface WheelInput {
  deltaX: number
  deltaY: number
  /** 0 pixels, 1 lines, 2 pages (WheelEvent.deltaMode). */
  deltaMode: number
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

/** The guess for the burst of wheel events going on, and when its last event came. */
export interface WheelMemory {
  kind: 'notch' | 'scroll'
  time: number
}

/** Events closer than this (ms) belong to the same burst. */
export const WHEEL_BURST_MS = 200

/** The smallest vertical step, in pixels, taken for a mouse wheel's notch. */
export const NOTCH_MIN = 40

export function classifyWheel(
  input: WheelInput,
  time: number,
  memory: WheelMemory | null,
): WheelKind {
  if (input.ctrlKey || input.metaKey) return 'pinch'
  if (input.shiftKey) return 'scroll'
  if (memory !== null && time - memory.time >= 0 && time - memory.time < WHEEL_BURST_MS) {
    return memory.kind
  }
  if (input.deltaMode !== 0) return 'notch'
  if (input.deltaX === 0 && Math.abs(input.deltaY) >= NOTCH_MIN) return 'notch'
  return 'scroll'
}

/** What to remember after an event of `kind` at `time` (a pinch leaves nothing). */
export function rememberWheel(kind: WheelKind, time: number): WheelMemory | null {
  return kind === 'pinch' ? null : { kind, time }
}

/** How fast a notch's zoom glides to where it goes: the share left shrinks by e every GLIDE_MS. */
export const GLIDE_MS = 50

/**
 * The view `share` (0 to 1) of the way from `from` to `to`, moving as one zoom: the canvas point
 * that both views draw at the same screen point stays there, so the point under the pointer when
 * the notches came stays under it the whole way. Views of one zoom slide straight across.
 */
export function glideView(from: View, to: View, share: number): View {
  if (share >= 1) return to
  if (Math.abs(to.k - from.k) < 1e-9) {
    return { k: from.k, x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share }
  }
  const at = {
    x: (from.x * to.k - to.x * from.k) / (to.k - from.k),
    y: (from.y * to.k - to.y * from.k) / (to.k - from.k),
  }
  return zoomAt(from, Math.pow(to.k / from.k, share), at)
}

/** True when `a` and `b` look the same on screen (within a hair of zoom and half a pixel). */
export function sameView(a: View, b: View): boolean {
  return (
    Math.abs(Math.log(a.k / b.k)) < 1e-3 && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5
  )
}

/**
 * The view after a wheel event of `kind` at the screen point `at`; `page` is the height of the
 * canvas, for deltas given in pages.
 */
export function wheelView(
  view: View,
  input: WheelInput,
  kind: WheelKind,
  at: { x: number; y: number },
  page: number,
): View {
  const scale = input.deltaMode === 1 ? 16 : input.deltaMode === 2 ? page : 1
  if (kind === 'pinch') return zoomAt(view, Math.exp(-input.deltaY * scale * 0.0025), at)
  if (kind === 'notch' && input.deltaY !== 0) {
    return zoomAt(view, input.deltaY < 0 ? ZOOM.step : 1 / ZOOM.step, at)
  }
  const sideways = input.shiftKey && input.deltaX === 0
  const dx = sideways ? input.deltaY : input.deltaX
  const dy = sideways ? 0 : input.deltaY
  if (dx === 0 && dy === 0) return view
  return { ...view, x: view.x - dx * scale, y: view.y - dy * scale }
}
