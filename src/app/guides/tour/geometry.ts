// Where the guide's cut-out and balloon go, as plain arithmetic over rectangles: what the screen
// measured in, where to draw out. No DOM here, so every case is a unit test.

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

export type Side = 'bottom' | 'top' | 'right' | 'left' | 'center' | 'sheet'

export interface Placement {
  /** The balloon's top-left corner, in the viewport. */
  x: number
  y: number
  /** Where the balloon sits next to the target ('center' with no target, 'sheet' on a phone). */
  side: Side
  /**
   * Where the balloon's pointer sits along the edge that faces the target, in px from the
   * balloon's left (top and bottom) or top (left and right); null when there is no pointer.
   */
  arrow: number | null
}

/** Up to this width the balloon is a sheet at the bottom of the screen. */
export const PHONE_MAX_WIDTH = 640

/** Space between the target and its cut-out. */
export const CUTOUT_PADDING = 8
/** Space between the cut-out and the balloon (the pointer lives in it). */
export const BALLOON_GAP = 14
/** The cut-out keeps this far inside the viewport, so its ring shows whole at the edges. */
export const CUTOUT_EDGE = 2
/** The balloon never comes nearer than this to the viewport's edge. */
export const VIEWPORT_MARGIN = 12
/** The pointer keeps this far from the balloon's corners, clear of the rounding. */
const ARROW_INSET = 22

export function isPhone(viewport: Size): boolean {
  return viewport.width <= PHONE_MAX_WIDTH
}

function clamp(value: number, min: number, max: number): number {
  return max < min ? min : Math.min(Math.max(value, min), max)
}

/** The part of `rect` inside the viewport; null when none of it is. */
export function visiblePart(rect: Rect, viewport: Size): Rect | null {
  const left = Math.max(rect.x, 0)
  const top = Math.max(rect.y, 0)
  const right = Math.min(rect.x + rect.width, viewport.width)
  const bottom = Math.min(rect.y + rect.height, viewport.height)
  if (right - left < 1 || bottom - top < 1) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * The cut-out around a target: the target grown by the padding, kept inside the viewport (a
 * target bigger than the screen gets a cut-out as big as the screen, never a hole off its edge).
 */
export function cutoutRect(target: Rect, viewport: Size, padding = CUTOUT_PADDING): Rect {
  const e = CUTOUT_EDGE
  const left = clamp(target.x - padding, e, viewport.width - e)
  const top = clamp(target.y - padding, e, viewport.height - e)
  const right = clamp(target.x + target.width + padding, e, viewport.width - e)
  const bottom = clamp(target.y + target.height + padding, e, viewport.height - e)
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

/** The balloon in the middle of the screen: for a step with nothing to point at. */
export function centered(balloon: Size, viewport: Size): Placement {
  return {
    x: Math.max(VIEWPORT_MARGIN, Math.round((viewport.width - balloon.width) / 2)),
    y: Math.max(VIEWPORT_MARGIN, Math.round((viewport.height - balloon.height) / 2)),
    side: 'center',
    arrow: null,
  }
}

/**
 * Where the balloon goes for a cut-out: below it if it fits, else above, else to the right, else
 * to the left; centred along that side on the target and kept inside the viewport. When it fits on
 * no side (a target that fills the screen), it sits in the middle, over the target.
 * On a phone it is always a sheet across the bottom.
 */
export function placeBalloon(cutout: Rect | null, balloon: Size, viewport: Size): Placement {
  if (isPhone(viewport)) {
    return { x: 0, y: Math.max(0, viewport.height - balloon.height), side: 'sheet', arrow: null }
  }
  if (cutout === null) return centered(balloon, viewport)

  const m = VIEWPORT_MARGIN
  const gap = BALLOON_GAP
  const centerX = cutout.x + cutout.width / 2
  const centerY = cutout.y + cutout.height / 2
  const alongX = clamp(
    Math.round(centerX - balloon.width / 2),
    m,
    viewport.width - m - balloon.width,
  )
  const alongY = clamp(
    Math.round(centerY - balloon.height / 2),
    m,
    viewport.height - m - balloon.height,
  )
  const arrowX = (x: number) =>
    clamp(Math.round(centerX - x), ARROW_INSET, balloon.width - ARROW_INSET)
  const arrowY = (y: number) =>
    clamp(Math.round(centerY - y), ARROW_INSET, balloon.height - ARROW_INSET)

  const below = cutout.y + cutout.height + gap
  if (below + balloon.height <= viewport.height - m) {
    return { x: alongX, y: Math.round(below), side: 'bottom', arrow: arrowX(alongX) }
  }
  const above = cutout.y - gap - balloon.height
  if (above >= m) {
    return { x: alongX, y: Math.round(above), side: 'top', arrow: arrowX(alongX) }
  }
  const right = cutout.x + cutout.width + gap
  if (right + balloon.width <= viewport.width - m) {
    return { x: Math.round(right), y: alongY, side: 'right', arrow: arrowY(alongY) }
  }
  const left = cutout.x - gap - balloon.width
  if (left >= m) {
    return { x: Math.round(left), y: alongY, side: 'left', arrow: arrowY(alongY) }
  }
  return centered(balloon, viewport)
}

/** Whether two rectangles are the same to the half pixel: no new frame needed when they are. */
export function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === null || b === null) return a === b
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  )
}

/**
 * The transform that shows a shape drawn at the origin with the size `drawn` as the rectangle
 * `at`. The cut-out is drawn with the size of where it goes, so at rest this is a plain move; the
 * first frame of a glide uses it to show the new cut-out where and as big as the old one was.
 */
export function rectTransform(at: Rect, drawn: Size): string {
  const sx = drawn.width === 0 ? 1 : at.width / drawn.width
  const sy = drawn.height === 0 ? 1 : at.height / drawn.height
  const move = `translate(${at.x.toFixed(2)}px, ${at.y.toFixed(2)}px)`
  return sx === 1 && sy === 1 ? move : `${move} scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
}
