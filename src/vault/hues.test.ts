import { describe, expect, it } from 'vitest'
import { HUES, hueFor } from './hues'

describe('hueFor', () => {
  it('gives the same hue to the same name, every time', () => {
    expect(hueFor('courses/grafos')).toBe(hueFor('courses/grafos'))
  })

  it('never gives red, which only says that something failed', () => {
    const seen = new Set(Array.from({ length: 400 }, (_, n) => hueFor(`curso ${String(n)}`)))
    expect(seen.has('red')).toBe(false)
    // Every other hue is used: names spread over the theme's palette.
    expect([...seen].sort()).toEqual(HUES.filter((hue) => hue !== 'red').sort())
  })

  it('gives names that differ by one letter the same hue no more often than chance', () => {
    const pairs = Array.from({ length: 600 }, (_, n) => [
      `Curso ${String(n)}`,
      `Curso ${String(n + 1)}`,
    ])
    const same = pairs.filter(([a, b]) => hueFor(a ?? '') === hueFor(b ?? '')).length
    // Six hues: about one pair in six by chance.
    expect(same / pairs.length).toBeLessThan(0.25)
  })
})
