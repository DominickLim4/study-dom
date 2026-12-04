import { describe, expect, it } from 'vitest'
import { toCanvas, zoomAt, ZOOM } from './roadmap-geometry'
import {
  classifyWheel,
  glideView,
  rememberWheel,
  sameView,
  wheelView,
  WHEEL_BURST_MS,
  type WheelInput,
} from './roadmap-wheel'

const wheel = (input: Partial<WheelInput>): WheelInput => ({
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...input,
})

describe('the wheel over the canvas', () => {
  it('takes a mouse notch for zoom and a trackpad scroll for a pan', () => {
    expect(classifyWheel(wheel({ deltaY: 100 }), 0, null)).toBe('notch')
    expect(classifyWheel(wheel({ deltaY: -120 }), 0, null)).toBe('notch')
    expect(classifyWheel(wheel({ deltaY: 3, deltaMode: 1 }), 0, null)).toBe('notch')
    expect(classifyWheel(wheel({ deltaY: 1, deltaMode: 2 }), 0, null)).toBe('notch')
    expect(classifyWheel(wheel({ deltaY: 4.5 }), 0, null)).toBe('scroll')
    expect(classifyWheel(wheel({ deltaY: 2 }), 0, null)).toBe('scroll')
    expect(classifyWheel(wheel({ deltaX: 1, deltaY: 80 }), 0, null)).toBe('scroll')
  })

  it('zooms smoothly with Ctrl (a pinch) and pans sideways with Shift', () => {
    expect(classifyWheel(wheel({ deltaY: 100, ctrlKey: true }), 0, null)).toBe('pinch')
    expect(classifyWheel(wheel({ deltaY: 2, metaKey: true }), 0, null)).toBe('pinch')
    expect(classifyWheel(wheel({ deltaY: 100, shiftKey: true }), 0, null)).toBe('scroll')
  })

  it('keeps its guess for a burst of events, and guesses again after a pause', () => {
    const scrolling = rememberWheel('scroll', 1000)
    // A trackpad's flick: a large step in the middle of a scroll still pans.
    expect(classifyWheel(wheel({ deltaY: 90 }), 1050, scrolling)).toBe('scroll')
    const notching = rememberWheel('notch', 1000)
    expect(classifyWheel(wheel({ deltaY: 10 }), 1100, notching)).toBe('notch')
    expect(classifyWheel(wheel({ deltaY: 100 }), 1000 + WHEEL_BURST_MS, scrolling)).toBe('notch')
    // Ctrl and Shift always win.
    expect(classifyWheel(wheel({ deltaY: 2, ctrlKey: true }), 1050, notching)).toBe('pinch')
    expect(classifyWheel(wheel({ deltaY: 100, shiftKey: true }), 1050, notching)).toBe('scroll')
    expect(rememberWheel('pinch', 1000)).toBeNull()
  })

  it('zooms a notch by the buttons’ step, keeping the point under the pointer still', () => {
    const view = { x: 100, y: 50, k: 1 }
    const at = { x: 300, y: 200 }
    const before = toCanvas(view, at)
    const closer = wheelView(view, wheel({ deltaY: -100 }), 'notch', at, 600)
    expect(closer.k).toBeCloseTo(ZOOM.step)
    expect(toCanvas(closer, at).x).toBeCloseTo(before.x)
    expect(toCanvas(closer, at).y).toBeCloseTo(before.y)
    const further = wheelView(view, wheel({ deltaY: 3, deltaMode: 1 }), 'notch', at, 600)
    expect(further.k).toBeCloseTo(1 / ZOOM.step)
  })

  it('stops at the zoom limits', () => {
    const at = { x: 0, y: 0 }
    const near = { x: 0, y: 0, k: ZOOM.max }
    expect(wheelView(near, wheel({ deltaY: -100 }), 'notch', at, 600).k).toBe(ZOOM.max)
    const far = { x: 0, y: 0, k: ZOOM.min }
    expect(wheelView(far, wheel({ deltaY: 100 }), 'notch', at, 600).k).toBe(ZOOM.min)
  })

  it('zooms a pinch by how far the fingers moved', () => {
    const view = { x: 0, y: 0, k: 1 }
    const at = { x: 50, y: 50 }
    expect(wheelView(view, wheel({ deltaY: -40, ctrlKey: true }), 'pinch', at, 600).k).toBeCloseTo(
      Math.exp(0.1),
    )
    expect(wheelView(view, wheel({ deltaY: 40, ctrlKey: true }), 'pinch', at, 600).k).toBeLessThan(
      1,
    )
  })

  it('pans by the scroll, sideways with Shift, and in lines or pages as given', () => {
    const view = { x: 10, y: 20, k: 1 }
    const at = { x: 0, y: 0 }
    expect(wheelView(view, wheel({ deltaX: 5, deltaY: 7 }), 'scroll', at, 600)).toEqual({
      x: 5,
      y: 13,
      k: 1,
    })
    expect(wheelView(view, wheel({ deltaY: 30, shiftKey: true }), 'scroll', at, 600)).toEqual({
      x: -20,
      y: 20,
      k: 1,
    })
    expect(wheelView(view, wheel({ deltaY: 1, deltaMode: 1 }), 'scroll', at, 600).y).toBe(4)
    expect(wheelView(view, wheel({ deltaY: 1, deltaMode: 2 }), 'scroll', at, 600).y).toBe(-580)
    // A tilt of the wheel (sideways, nothing up or down) pans even in a burst of notches.
    expect(wheelView(view, wheel({ deltaX: 4 }), 'notch', at, 600).x).toBe(6)
    expect(wheelView(view, wheel({}), 'scroll', at, 600)).toBe(view)
  })

  it('glides the zoom of notches with the point under the pointer kept still', () => {
    const from = { x: 40, y: -10, k: 1 }
    const at = { x: 300, y: 200 }
    const to = zoomAt(zoomAt(from, ZOOM.step, at), ZOOM.step, at)
    const under = toCanvas(from, at)
    for (const share of [0.1, 0.5, 0.9]) {
      const mid = glideView(from, to, share)
      expect(mid.k).toBeCloseTo(Math.pow(ZOOM.step, 2 * share))
      expect(toCanvas(mid, at).x).toBeCloseTo(under.x)
      expect(toCanvas(mid, at).y).toBeCloseTo(under.y)
    }
    expect(glideView(from, to, 0)).toEqual(from)
    expect(glideView(from, to, 1)).toBe(to)
    expect(sameView(glideView(from, to, 0.9999), to)).toBe(true)
    expect(sameView(glideView(from, to, 0.5), to)).toBe(false)
  })

  it('slides straight across between views of one zoom', () => {
    expect(glideView({ x: 0, y: 0, k: 2 }, { x: 10, y: -20, k: 2 }, 0.5)).toEqual({
      x: 5,
      y: -10,
      k: 2,
    })
  })
})
