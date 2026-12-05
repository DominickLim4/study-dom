import { describe, expect, it } from 'vitest'
import { contrast, hexToOklch, inGamut, luminance, oklchToHex, parseHex } from './color'

describe('colour maths', () => {
  it('reads #rgb and #rrggbb, in either case, and nothing else', () => {
    expect(parseHex('#FFF')).toEqual({ r: 1, g: 1, b: 1 })
    expect(parseHex('#1b6e66')).toEqual({ r: 0x1b / 255, g: 0x6e / 255, b: 0x66 / 255 })
    expect(parseHex('1b6e66')).toBeNull()
    expect(parseHex('#12345')).toBeNull()
    expect(parseHex('#gggggg')).toBeNull()
  })

  it('measures contrast as WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
    // Known pairs of the light theme (DESIGN.md): accent on white 6.1, text on the sheet 16.
    expect(contrast('#ffffff', '#1b6e66')).toBeCloseTo(6.08, 1)
    expect(contrast('#1f201d', '#ffffff')).toBeCloseTo(16.4, 1)
    expect(luminance('#ffffff')).toBeCloseTo(1, 6)
  })

  it('goes to OKLCH and back without moving a colour', () => {
    for (const hex of [
      '#1b6e66',
      '#f6f6f4',
      '#a63c69',
      '#121311',
      '#e4b24c',
      '#ffffff',
      '#000000',
    ]) {
      expect(oklchToHex(hexToOklch(hex))).toBe(hex)
    }
  })

  it('knows the lightness of greys and the hue of colours', () => {
    expect(hexToOklch('#ffffff').l).toBeCloseTo(1, 4)
    expect(hexToOklch('#000000').l).toBeCloseTo(0, 4)
    expect(hexToOklch('#808080').c).toBeLessThan(0.001)
    const red = hexToOklch('#ff0000')
    expect(red.h).toBeGreaterThan(25)
    expect(red.h).toBeLessThan(32)
  })

  it('brings a colour outside sRGB inside by lowering its chroma, keeping its lightness and hue', () => {
    const asked = { l: 0.7, c: 0.4, h: 145 }
    expect(inGamut(asked)).toBe(false)
    const shown = hexToOklch(oklchToHex(asked))
    expect(shown.l).toBeCloseTo(0.7, 2)
    expect(Math.abs(shown.h - 145)).toBeLessThan(3)
    expect(shown.c).toBeLessThan(0.4)
  })
})
