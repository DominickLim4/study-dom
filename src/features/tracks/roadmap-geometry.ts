// The canvas's arithmetic: where the view is (a pan and a zoom), fitting and zooming it, bringing
// a block into sight, the curve of a line between two blocks, and which blocks a dragged box
// takes. Pure; canvas units are the layout's (see layoutRoadmap), screen units are CSS pixels of
// the canvas element.

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** The view: a canvas point p is drawn at (p.x * k + x, p.y * k + y). */
export interface View {
  x: number
  y: number
  k: number
}

export const ZOOM = { min: 0.2, max: 2, step: 1.2 } as const

export function clampZoom(k: number): number {
  return Math.min(ZOOM.max, Math.max(ZOOM.min, k))
}

/** The canvas point under the screen point `point`. */
export function toCanvas(view: View, point: { x: number; y: number }): { x: number; y: number } {
  return { x: (point.x - view.x) / view.k, y: (point.y - view.y) / view.k }
}

/** The view zoomed by `factor`, keeping the canvas point under the screen point `at` still. */
export function zoomAt(view: View, factor: number, at: { x: number; y: number }): View {
  const k = clampZoom(view.k * factor)
  const point = toCanvas(view, at)
  return { k, x: at.x - point.x * k, y: at.y - point.y * k }
}

/** The view that shows all of `bounds` in a `size` viewport, `margin` around, no closer than 1. */
export function fitView(bounds: Rect, size: { width: number; height: number }, margin = 32): View {
  if (bounds.width <= 0 || bounds.height <= 0 || size.width <= 0 || size.height <= 0) {
    return { x: size.width / 2, y: margin, k: 1 }
  }
  const k = clampZoom(
    Math.min(
      1,
      (size.width - margin * 2) / bounds.width,
      (size.height - margin * 2) / bounds.height,
    ),
  )
  return {
    k,
    x: (size.width - bounds.width * k) / 2 - bounds.x * k,
    y: (size.height - bounds.height * k) / 2 - bounds.y * k,
  }
}

/**
 * The view a roadmap opens in: its width fitted (not closer than 1, not further than 0.6, so the
 * blocks stay readable), its top at the top of the viewport.
 */
export function startView(
  bounds: Rect,
  size: { width: number; height: number },
  margin = 32,
): View {
  if (bounds.width <= 0 || size.width <= 0) return { x: size.width / 2, y: margin, k: 1 }
  const k = clampZoom(Math.max(0.6, Math.min(1, (size.width - margin * 2) / bounds.width)))
  const x = (size.width - bounds.width * k) / 2 - bounds.x * k
  return { k, x, y: margin - bounds.y * k }
}

/** The view moved as little as it takes to show `box` with `margin` around it. */
export function revealView(
  view: View,
  box: Rect,
  size: { width: number; height: number },
  margin = 48,
): View {
  const left = box.x * view.k + view.x
  const top = box.y * view.k + view.y
  const right = left + box.width * view.k
  const bottom = top + box.height * view.k
  let dx = 0
  let dy = 0
  if (right + margin > size.width) dx = size.width - margin - right
  if (left + dx - margin < 0) dx = margin - left
  if (bottom + margin > size.height) dy = size.height - margin - bottom
  if (top + dy - margin < 0) dy = margin - top
  return dx === 0 && dy === 0 ? view : { ...view, x: view.x + dx, y: view.y + dy }
}

/** The rectangle between two corners, whichever way it was dragged. */
export function rectBetween(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
}

/** The keys of the boxes `rect` touches. */
export function boxesIn(rect: Rect, boxes: ReadonlyMap<string, Rect>): string[] {
  const found: string[] = []
  for (const [key, box] of boxes) {
    if (
      box.x < rect.x + rect.width &&
      rect.x < box.x + box.width &&
      box.y < rect.y + rect.height &&
      rect.y < box.y + box.height
    ) {
      found.push(key)
    }
  }
  return found
}

/** The key of the box at `point`, the last one drawn first; null for none. */
export function boxAt(
  point: { x: number; y: number },
  boxes: ReadonlyMap<string, Rect>,
): string | null {
  let found: string | null = null
  for (const [key, box] of boxes) {
    if (
      point.x >= box.x &&
      point.x <= box.x + box.width &&
      point.y >= box.y &&
      point.y <= box.y + box.height
    ) {
      found = key
    }
  }
  return found
}

export interface Curve {
  /** SVG path data. */
  d: string
  /** The middle of the curve, for a control on the line. */
  middle: { x: number; y: number }
}

const round = (value: number) => Math.round(value * 10) / 10

/**
 * The line between two blocks: from side to side when they stand apart left and right, else
 * from the bottom of the upper one to the top of the lower one, as a gentle S curve.
 */
export function curveBetween(a: Rect, b: Rect): Curve {
  const apart = a.x + a.width < b.x || b.x + b.width < a.x
  let from: { x: number; y: number }
  let to: { x: number; y: number }
  let c1: { x: number; y: number }
  let c2: { x: number; y: number }
  if (apart) {
    const leftFirst = a.x + a.width < b.x
    from = { x: leftFirst ? a.x + a.width : a.x, y: a.y + a.height / 2 }
    to = { x: leftFirst ? b.x : b.x + b.width, y: b.y + b.height / 2 }
    const bend = Math.max(24, Math.abs(to.x - from.x) / 2)
    const sign = leftFirst ? 1 : -1
    c1 = { x: from.x + bend * sign, y: from.y }
    c2 = { x: to.x - bend * sign, y: to.y }
  } else {
    const aboveFirst = a.y + a.height / 2 <= b.y + b.height / 2
    from = { x: a.x + a.width / 2, y: aboveFirst ? a.y + a.height : a.y }
    to = { x: b.x + b.width / 2, y: aboveFirst ? b.y : b.y + b.height }
    const bend = Math.max(16, Math.abs(to.y - from.y) / 2)
    const sign = aboveFirst ? 1 : -1
    c1 = { x: from.x, y: from.y + bend * sign }
    c2 = { x: to.x, y: to.y - bend * sign }
  }
  const middle = {
    x: round((from.x + 3 * c1.x + 3 * c2.x + to.x) / 8),
    y: round((from.y + 3 * c1.y + 3 * c2.y + to.y) / 8),
  }
  const p = (point: { x: number; y: number }) =>
    `${String(round(point.x))} ${String(round(point.y))}`
  return { d: `M ${p(from)} C ${p(c1)}, ${p(c2)}, ${p(to)}`, middle }
}
