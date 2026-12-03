import { describe, expect, it } from 'vitest'
import {
  boxAt,
  boxesIn,
  clampZoom,
  curveBetween,
  fitView,
  rectBetween,
  revealView,
  startView,
  toCanvas,
  zoomAt,
  ZOOM,
} from './roadmap-geometry'

const size = { width: 1000, height: 600 }

describe('the canvas view', () => {
  it('zooms within its limits, keeping the point under the pointer still', () => {
    expect(clampZoom(10)).toBe(ZOOM.max)
    expect(clampZoom(0.01)).toBe(ZOOM.min)
    const view = { x: 100, y: 50, k: 1 }
    const at = { x: 300, y: 200 }
    const before = toCanvas(view, at)
    const zoomed = zoomAt(view, 2, at)
    expect(zoomed.k).toBe(2)
    expect(toCanvas(zoomed, at)).toEqual(before)
  })

  it('fits a roadmap, and opens one at its top with its width fitted', () => {
    const bounds = { x: -500, y: 0, width: 1000, height: 3000 }
    const fitted = fitView(bounds, size)
    expect(fitted.k).toBe(ZOOM.min)
    expect(fitView({ ...bounds, height: 1000 }, size).k).toBeCloseTo((600 - 64) / 1000)
    const small = fitView({ x: 0, y: 0, width: 100, height: 100 }, size)
    expect(small.k).toBe(1)
    expect(small.x).toBe(450)
    expect(fitView({ x: 0, y: 0, width: 0, height: 0 }, size)).toEqual({ x: 500, y: 32, k: 1 })

    const start = startView(bounds, size)
    expect(start.k).toBeCloseTo(0.936)
    expect(start.y).toBe(32)
    expect(startView({ x: -2000, y: 0, width: 4000, height: 100 }, size).k).toBe(0.6)
    expect(startView({ x: 0, y: 0, width: 0, height: 0 }, size)).toEqual({ x: 500, y: 32, k: 1 })
  })

  it('moves as little as it takes to show a block', () => {
    const view = { x: 0, y: 0, k: 1 }
    expect(revealView(view, { x: 100, y: 100, width: 200, height: 40 }, size)).toBe(view)
    expect(revealView(view, { x: 900, y: 700, width: 200, height: 40 }, size)).toEqual({
      x: -148,
      y: -188,
      k: 1,
    })
    expect(revealView(view, { x: -300, y: -100, width: 200, height: 40 }, size)).toEqual({
      x: 348,
      y: 148,
      k: 1,
    })
  })

  it('finds the blocks in a dragged box and under a point', () => {
    const boxes = new Map([
      ['a', { x: 0, y: 0, width: 100, height: 40 }],
      ['b', { x: 200, y: 0, width: 100, height: 40 }],
      ['c', { x: 50, y: 20, width: 100, height: 40 }],
    ])
    expect(rectBetween({ x: 150, y: 50 }, { x: -10, y: -10 })).toEqual({
      x: -10,
      y: -10,
      width: 160,
      height: 60,
    })
    expect(boxesIn({ x: -10, y: -10, width: 80, height: 40 }, boxes)).toEqual(['a', 'c'])
    expect(boxAt({ x: 60, y: 30 }, boxes)).toBe('c')
    expect(boxAt({ x: 250, y: 10 }, boxes)).toBe('b')
    expect(boxAt({ x: 500, y: 500 }, boxes)).toBeNull()
  })

  it('draws lines side to side when blocks stand apart, else top to bottom', () => {
    const a = { x: 0, y: 0, width: 100, height: 40 }
    const side = curveBetween(a, { x: 200, y: 100, width: 100, height: 40 })
    expect(side.d.startsWith('M 100 20 C')).toBe(true)
    expect(side.d.endsWith('200 120')).toBe(true)
    expect(side.middle).toEqual({ x: 150, y: 70 })
    const back = curveBetween({ x: 200, y: 100, width: 100, height: 40 }, a)
    expect(back.d.startsWith('M 200 120 C')).toBe(true)
    const down = curveBetween(a, { x: 20, y: 200, width: 100, height: 40 })
    expect(down.d.startsWith('M 50 40 C')).toBe(true)
    expect(down.d.endsWith('70 200')).toBe(true)
    const up = curveBetween({ x: 20, y: 200, width: 100, height: 40 }, a)
    expect(up.d.startsWith('M 70 200 C')).toBe(true)
  })
})
