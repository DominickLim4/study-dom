import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, hexToOklch } from './color'
import { activityFailures, pairFailures, reinforcedFailures } from './contrast-pairs'
import {
  PAPER_RANGE,
  deriveTheme,
  paletteFailures,
  themeCss,
  withOverrides,
  type PaletteInput,
} from './palette'

/** The token names of the reference theme (Papel), from tokens.css. */
function referenceTokens(): string[] {
  const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
  const body = /:root,\s*\[data-theme='light'\]\s*\{([^}]*)\}/u.exec(css)?.[1] ?? ''
  return [...body.matchAll(/--([a-z0-9-]+):/gu)].map((match) => match[1] ?? '').sort()
}

function failuresOf(input: PaletteInput): string[] {
  const derived = deriveTheme(input)
  const tokens = (name: string) => derived.tokens[name]
  const overrides = (name: string) => (derived.reinforced as Record<string, string>)[name]
  return [
    ...pairFailures(tokens),
    ...activityFailures(tokens),
    ...reinforcedFailures(tokens, overrides).map((line) => `reforçado: ${line}`),
  ]
}

/** A small seeded generator, so a failing sweep can be replayed. */
function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randomHex(next: () => number): string {
  return `#${Math.floor(next() * 0xffffff)
    .toString(16)
    .padStart(6, '0')}`
}

describe('deriving a theme from a paper and an accent', () => {
  it('derives every token the built-in themes define', () => {
    const derived = deriveTheme({ scheme: 'light', paper: '#f3f5ee', accent: '#4a7c59' })
    expect(Object.keys(derived.tokens).sort()).toEqual(referenceTokens())
    for (const value of Object.values(derived.tokens)) expect(value).not.toBe('')
  })

  it('keeps colours that already read well as they were asked', () => {
    const derived = deriveTheme({ scheme: 'light', paper: '#ffffff', accent: '#1b6e66' })
    expect(derived.tokens['sheet']).toBe('#ffffff')
    expect(derived.tokens['accent']).toBe('#1b6e66')
    expect(derived.paper).toBe('#ffffff')
    expect(derived.accent).toBe('#1b6e66')
    expect(derived.adjustments).toEqual([])
  })

  it('darkens a pale accent on a light paper until it reads, and says by how much', () => {
    const derived = deriveTheme({ scheme: 'light', paper: '#fdf6f8', accent: '#f4a7bb' })
    const accent = derived.adjustments.find((item) => item.part === 'accent')
    expect(accent).toMatchObject({ asked: '#f4a7bb', reason: 'contrast' })
    expect(accent?.before).toBeLessThan(4.5)
    expect(accent?.after).toBeGreaterThanOrEqual(4.5)
    expect(derived.accent).toBe(accent?.used)
    expect(hexToOklch(derived.accent).l).toBeLessThan(hexToOklch('#f4a7bb').l)
    // Still the same colour family: the hue barely moves.
    expect(Math.abs(hexToOklch(derived.accent).h - hexToOklch('#f4a7bb').h)).toBeLessThan(8)
    expect(contrast(derived.tokens['on-accent'] ?? '', derived.accent)).toBeGreaterThanOrEqual(4.5)
  })

  it('lightens a dull accent on a dark paper', () => {
    const derived = deriveTheme({ scheme: 'dark', paper: '#1d1b22', accent: '#5b3f8c' })
    expect(derived.adjustments.map((item) => item.part)).toContain('accent')
    expect(hexToOklch(derived.accent).l).toBeGreaterThan(hexToOklch('#5b3f8c').l)
    expect(failuresOf({ scheme: 'dark', paper: '#1d1b22', accent: '#5b3f8c' })).toEqual([])
  })

  it('brings a paper that does not suit the scheme into its range, and says so', () => {
    const light = deriveTheme({ scheme: 'light', paper: '#335544', accent: '#4a7c59' })
    expect(light.adjustments[0]).toMatchObject({ part: 'paper', asked: '#335544', reason: 'dark' })
    expect(hexToOklch(light.paper).l).toBeGreaterThanOrEqual(PAPER_RANGE.light.min - 0.005)
    const dark = deriveTheme({ scheme: 'dark', paper: '#f4f1e8', accent: '#4a7c59' })
    expect(dark.adjustments[0]).toMatchObject({ part: 'paper', reason: 'light' })
    expect(hexToOklch(dark.paper).l).toBeLessThanOrEqual(PAPER_RANGE.dark.max + 0.005)
  })

  it('gives the same theme when derived again from the colours it settled on', () => {
    const next = random(7)
    for (let index = 0; index < 60; index++) {
      const input: PaletteInput = {
        scheme: next() < 0.5 ? 'light' : 'dark',
        paper: randomHex(next),
        accent: randomHex(next),
      }
      const first = deriveTheme(input)
      const again = deriveTheme({ ...input, paper: first.paper, accent: first.accent })
      expect(again.adjustments, JSON.stringify(input)).toEqual([])
      expect(again.tokens).toEqual(first.tokens)
    }
  })

  it('reaches AA on every pair, for any paper and accent (a sweep of 800 random themes)', () => {
    const next = random(20261205)
    const failures: string[] = []
    for (let index = 0; index < 800; index++) {
      const input: PaletteInput = {
        scheme: next() < 0.5 ? 'light' : 'dark',
        paper: randomHex(next),
        accent: randomHex(next),
      }
      for (const line of failuresOf(input)) failures.push(`${JSON.stringify(input)}: ${line}`)
    }
    expect(failures).toEqual([])
    // Hundreds of derivations: several seconds on a loaded machine.
  }, 60_000)

  it('reaches AA at the edges: black, white, greys and pure primaries', () => {
    const colours = ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00']
    const failures: string[] = []
    for (const scheme of ['light', 'dark'] as const) {
      for (const paper of colours) {
        for (const accent of colours) {
          for (const line of failuresOf({ scheme, paper, accent })) {
            failures.push(`${scheme} ${paper} ${accent}: ${line}`)
          }
        }
      }
    }
    expect(failures).toEqual([])
  })
})

describe('colours set by hand over a derived theme', () => {
  const derived = deriveTheme({ scheme: 'light', paper: '#fbf7f0', accent: '#8a4b6b' })

  it('takes a hand-set colour that still reads', () => {
    const next = withOverrides(derived, { sheet: '#fffdf8' })
    expect(next.tokens['sheet']).toBe('#fffdf8')
    expect(paletteFailures(next)).toEqual([])
  })

  it('refuses the lot when one would take a pair below AA', () => {
    const next = withOverrides(derived, { sheet: '#fffdf8', muted: '#c8c8c8' })
    expect(next).toBe(derived)
  })

  it('ignores names that are not colour tokens and values that are not colours', () => {
    expect(withOverrides(derived, { 'shadow-float': '#000000' })).toBe(derived)
    expect(withOverrides(derived, { text: 'red' })).toBe(derived)
    expect(withOverrides(derived, { nonsense: '#000000' })).toBe(derived)
  })
})

describe('the stylesheet of a created theme', () => {
  it('writes every token for its key, and the Contraste reforçado overrides beside it', () => {
    const derived = deriveTheme({ scheme: 'dark', paper: '#1b2420', accent: '#8fc29c' })
    const css = themeCss('custom-01JF00000000000000000000AB', derived)
    expect(css).toContain("[data-theme='custom-01JF00000000000000000000AB']{color-scheme:dark;")
    for (const name of referenceTokens()) expect(css).toContain(`--${name}:`)
    expect(css).toContain(
      "[data-theme='custom-01JF00000000000000000000AB'][data-contrast='more']{--control:",
    )
  })

  it('refuses a key that could break out of the selector', () => {
    const derived = deriveTheme({ scheme: 'light', paper: '#ffffff', accent: '#1b6e66' })
    expect(() => themeCss("custom-x'] body{", derived)).toThrow()
    expect(() => themeCss('light', derived)).toThrow()
  })
})
