import { describe, expect, it } from 'vitest'
import {
  bannerChoice,
  bannerPattern,
  focusFromPoint,
  frameRatio,
  nudgeFocus,
  objectPosition,
} from './banner-model'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')

describe('focusFromPoint', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 }

  it('turns a point inside the frame into a share of its width and height', () => {
    expect(focusFromPoint(rect, 200, 100)).toEqual({ x: 0.25, y: 0.25 })
    expect(focusFromPoint(rect, 500, 250)).toEqual({ x: 1, y: 1 })
  })

  it('keeps a point dragged outside the frame on its edge', () => {
    expect(focusFromPoint(rect, 0, 900)).toEqual({ x: 0, y: 1 })
    expect(focusFromPoint(rect, 9000, -40)).toEqual({ x: 1, y: 0 })
  })

  it('rounds to a thousandth, so what is stored stays short', () => {
    expect(focusFromPoint(rect, 233.3333, 50)).toEqual({ x: 0.333, y: 0 })
  })

  it('answers the centre for a frame with no size (not laid out yet)', () => {
    expect(focusFromPoint({ left: 0, top: 0, width: 0, height: 0 }, 10, 10)).toEqual({
      x: 0.5,
      y: 0.5,
    })
  })
})

describe('nudgeFocus', () => {
  const at = { x: 0.5, y: 0.5 }

  it('moves one hundredth with an arrow key, and a tenth with Shift', () => {
    expect(nudgeFocus(at, 'ArrowLeft', false)).toEqual({ x: 0.49, y: 0.5 })
    expect(nudgeFocus(at, 'ArrowRight', false)).toEqual({ x: 0.51, y: 0.5 })
    expect(nudgeFocus(at, 'ArrowUp', true)).toEqual({ x: 0.5, y: 0.4 })
    expect(nudgeFocus(at, 'ArrowDown', true)).toEqual({ x: 0.5, y: 0.6 })
  })

  it('stops at the edges', () => {
    expect(nudgeFocus({ x: 0.02, y: 0.97 }, 'ArrowLeft', true)).toEqual({ x: 0, y: 0.97 })
    expect(nudgeFocus({ x: 0.02, y: 0.97 }, 'ArrowDown', true)).toEqual({ x: 0.02, y: 1 })
  })

  it('goes back to the centre with Home', () => {
    expect(nudgeFocus({ x: 0.1, y: 0.9 }, 'Home', false)).toEqual({ x: 0.5, y: 0.5 })
  })

  it('answers null for a key it does not use', () => {
    expect(nudgeFocus(at, 'Enter', false)).toBeNull()
    expect(nudgeFocus(at, 'a', false)).toBeNull()
  })
})

describe('objectPosition', () => {
  it('places the focal point as percentages for object-position', () => {
    expect(objectPosition({ x: 0.5, y: 0.3 })).toBe('50% 30%')
    expect(objectPosition({ x: 0.125, y: 1 })).toBe('12.5% 100%')
  })
})

describe('bannerChoice', () => {
  it('accepts an allowed image and gives the type from the name, never from the browser', () => {
    expect(bannerChoice(PNG, 'mar.PNG')).toEqual({ ok: true, type: 'image/png' })
    expect(bannerChoice(SVG, 'ondas.svg')).toEqual({ ok: true, type: 'image/svg+xml' })
  })

  it('refuses a file of a type it does not take', () => {
    expect(bannerChoice(PNG, 'mar.bmp')).toEqual({ ok: false, problem: 'type' })
    expect(bannerChoice(SVG, 'pagina.html')).toEqual({ ok: false, problem: 'type' })
  })

  it('refuses bytes that are not the image the name says', () => {
    expect(bannerChoice(new TextEncoder().encode('<script>'), 'mar.png')).toEqual({
      ok: false,
      problem: 'content',
    })
    expect(bannerChoice(new Uint8Array(), 'mar.png')).toEqual({ ok: false, problem: 'content' })
  })

  it('refuses an image above the limit before reading its content', () => {
    expect(bannerChoice(new Uint8Array(9), 'mar.png', 8)).toEqual({
      ok: false,
      problem: 'too-large',
    })
  })
})

describe('bannerPattern', () => {
  it('draws the same pattern for the same seed and another one for another seed', () => {
    expect(bannerPattern('Ana')).toEqual(bannerPattern('Ana'))
    expect(bannerPattern('Ana')).not.toEqual(bannerPattern('Bia'))
  })

  it('uses each of the theme’s hues once, by name, never a colour code', () => {
    const hues = bannerPattern('').map((wave) => wave.hue)
    expect([...hues].sort()).toEqual(
      ['blue', 'green', 'orange', 'purple', 'red', 'teal', 'yellow'].sort(),
    )
  })

  it('draws paths inside its own box, with numbers only', () => {
    for (const wave of bannerPattern('Ana Teste')) {
      expect(wave.d).toMatch(/^M[-\d. ,CSLZ]+$/u)
      const numbers = wave.d.match(/-?\d+(\.\d+)?/gu)?.map(Number) ?? []
      expect(Math.min(...numbers)).toBeGreaterThanOrEqual(-200)
      expect(Math.max(...numbers)).toBeLessThanOrEqual(1400)
    }
  })
})

describe('frameRatio', () => {
  it('is the image’s own shape, so the whole image fits the adjuster', () => {
    expect(frameRatio(1600, 900)).toBeCloseTo(16 / 9)
    expect(frameRatio(1000, 1000)).toBe(1)
  })

  it('answers a wide default for an image that has no size (an SVG without one)', () => {
    expect(frameRatio(0, 0)).toBeCloseTo(16 / 9)
    expect(frameRatio(Number.NaN, 10)).toBeCloseTo(16 / 9)
  })

  it('keeps a very tall or very wide image within a frame that can still be used', () => {
    expect(frameRatio(10, 4000)).toBe(0.5)
    expect(frameRatio(9000, 10)).toBe(6)
  })
})
