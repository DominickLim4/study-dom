import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast } from '@/ui/color'
import { deriveTheme, type PaletteInput } from '@/ui/palette'
import { MARK_COLORS } from '@/vault'
import { MARK_HUE, MARK_MIX, markGround } from './colors'

// The text on a mark is the theme's text colour on the hue mixed into the sheet: it has to read at
// 4.5:1 or more in every theme, custom ones included, and the mark has to show on the sheet.

/** Text on a mark: WCAG AA for body text. */
const TEXT_MIN = 4.5
/** A mark against the sheet around it: enough to see where it starts and ends. */
const SHOW_MIN = 1.12

type Tokens = (name: string) => string | undefined

function failures(label: string, tokens: Tokens, scheme: 'light' | 'dark'): string[] {
  const found: string[] = []
  const sheet = tokens('sheet') ?? ''
  const text = tokens('text') ?? ''
  for (const color of MARK_COLORS) {
    const ground = markGround(tokens(MARK_HUE[color]) ?? '', sheet, MARK_MIX[scheme])
    const reads = contrast(text, ground)
    const shows = contrast(ground, sheet)
    if (reads < TEXT_MIN) found.push(`${label} ${color}: text ${reads.toFixed(2)}`)
    if (shows < SHOW_MIN) found.push(`${label} ${color}: shows ${shows.toFixed(2)}`)
  }
  return found
}

function themeBlocks(css: string): Map<string, Map<string, string>> {
  const blocks = new Map<string, Map<string, string>>()
  for (const match of css.matchAll(/\[data-theme='([a-z-]+)'\]\s*\{([^}]*)\}/g)) {
    const [, id = '', body = ''] = match
    const tokens = new Map<string, string>()
    for (const token of body.matchAll(/(--[a-z0-9-]+|color-scheme):\s*([^;]+);/g)) {
      tokens.set(token[1] ?? '', (token[2] ?? '').trim())
    }
    for (const [name, value] of tokens) {
      const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value)?.[1]
      if (ref !== undefined) tokens.set(name, tokens.get(ref) ?? value)
    }
    blocks.set(id, tokens)
  }
  return blocks
}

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

const randomHex = (next: () => number) =>
  `#${Math.floor(next() * 0xffffff)
    .toString(16)
    .padStart(6, '0')}`

describe('highlighter colours', () => {
  it('keep the text readable and show on the sheet in every built-in theme', () => {
    const css = readFileSync(new URL('../../../ui/tokens.css', import.meta.url), 'utf8')
    const found: string[] = []
    for (const [id, tokens] of themeBlocks(css)) {
      const scheme = tokens.get('color-scheme') === 'dark' ? 'dark' : 'light'
      found.push(...failures(id, (name) => tokens.get(`--${name}`), scheme))
    }
    expect(found).toEqual([])
  })

  it('keep the text readable and show on the sheet in custom themes (a sweep of 300)', () => {
    const next = random(20261208)
    const found: string[] = []
    for (let index = 0; index < 300; index++) {
      const input: PaletteInput = {
        scheme: next() < 0.5 ? 'light' : 'dark',
        paper: randomHex(next),
        accent: randomHex(next),
      }
      const theme = deriveTheme(input)
      found.push(...failures(JSON.stringify(input), (name) => theme.tokens[name], theme.scheme))
    }
    expect(found).toEqual([])
  }, 30_000)

  it('mixes as color-mix in srgb does', () => {
    expect(markGround('#000000', '#ffffff', 0.25)).toBe('#bfbfbf')
    expect(markGround('#ff0000', '#0000ff', 0.5)).toBe('#800080')
  })
})
