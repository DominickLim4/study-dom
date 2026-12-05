import { describe, expect, it } from 'vitest'
import {
  BALLOON_GAP,
  VIEWPORT_MARGIN,
  centered,
  cutoutRect,
  isPhone,
  placeBalloon,
  rectTransform,
  sameRect,
  visiblePart,
} from './geometry'

const desktop = { width: 1440, height: 900 }
const phone = { width: 390, height: 844 }
const balloon = { width: 340, height: 180 }

describe('the cut-out', () => {
  it('grows the target by the padding', () => {
    expect(cutoutRect({ x: 100, y: 100, width: 50, height: 20 }, desktop, 8)).toEqual({
      x: 92,
      y: 92,
      width: 66,
      height: 36,
    })
  })

  it('stays inside the viewport, a little in from its edges', () => {
    expect(cutoutRect({ x: -40, y: 880, width: 200, height: 100 }, desktop, 8)).toEqual({
      x: 2,
      y: 872,
      width: 166,
      height: 26,
    })
  })

  it('tells what part of a target is on screen', () => {
    expect(visiblePart({ x: -10, y: 10, width: 30, height: 30 }, desktop)).toEqual({
      x: 0,
      y: 10,
      width: 20,
      height: 30,
    })
    expect(visiblePart({ x: 10, y: 950, width: 30, height: 30 }, desktop)).toBeNull()
  })
})

describe('the balloon', () => {
  it('goes below the target, centred on it, with the pointer at its middle', () => {
    const cut = { x: 600, y: 100, width: 200, height: 40 }
    const place = placeBalloon(cut, balloon, desktop)
    expect(place.side).toBe('bottom')
    expect(place.y).toBe(140 + BALLOON_GAP)
    expect(place.x).toBe(700 - 170)
    expect(place.arrow).toBe(170)
  })

  it('goes above when there is no room below', () => {
    const place = placeBalloon({ x: 600, y: 780, width: 200, height: 40 }, balloon, desktop)
    expect(place.side).toBe('top')
    expect(place.y).toBe(780 - BALLOON_GAP - 180)
  })

  it('goes beside a tall target, on the right first', () => {
    const tall = { x: 0, y: 0, width: 260, height: 900 }
    const place = placeBalloon(tall, balloon, desktop)
    expect(place.side).toBe('right')
    expect(place.x).toBe(260 + BALLOON_GAP)
    expect(place.y).toBe(450 - 90)
    const onTheRight = placeBalloon({ x: 1180, y: 0, width: 260, height: 900 }, balloon, desktop)
    expect(onTheRight.side).toBe('left')
    expect(onTheRight.x).toBe(1180 - BALLOON_GAP - 340)
  })

  it('keeps inside the viewport and moves the pointer to stay on the target', () => {
    const place = placeBalloon({ x: 4, y: 10, width: 40, height: 30 }, balloon, desktop)
    expect(place.x).toBe(VIEWPORT_MARGIN)
    // The target's middle (24) is left of the balloon's corner area: the pointer stops at its inset.
    expect(place.arrow).toBe(22)
  })

  it('sits in the middle over a target that fills the screen, and with no target', () => {
    const full = { x: 0, y: 0, width: 1440, height: 900 }
    expect(placeBalloon(full, balloon, desktop)).toEqual(centered(balloon, desktop))
    expect(placeBalloon(null, balloon, desktop)).toEqual({
      x: 550,
      y: 360,
      side: 'center',
      arrow: null,
    })
  })

  it('is a sheet at the bottom of a phone', () => {
    expect(isPhone(phone)).toBe(true)
    expect(isPhone(desktop)).toBe(false)
    const place = placeBalloon({ x: 10, y: 10, width: 40, height: 40 }, balloon, phone)
    expect(place).toEqual({ x: 0, y: 844 - 180, side: 'sheet', arrow: null })
  })
})

describe('the glide', () => {
  it('moves a cut-out drawn at its size, and scales one drawn at another', () => {
    const at = { x: 10, y: 20, width: 100, height: 50 }
    expect(rectTransform(at, { width: 100, height: 50 })).toBe('translate(10.00px, 20.00px)')
    expect(rectTransform(at, { width: 200, height: 25 })).toBe(
      'translate(10.00px, 20.00px) scale(0.5000, 2.0000)',
    )
  })

  it('knows when nothing moved', () => {
    const a = { x: 1, y: 2, width: 3, height: 4 }
    expect(sameRect(a, { x: 1.2, y: 2, width: 3, height: 4 })).toBe(true)
    expect(sameRect(a, { x: 2, y: 2, width: 3, height: 4 })).toBe(false)
    expect(sameRect(null, null)).toBe(true)
    expect(sameRect(a, null)).toBe(false)
  })
})
