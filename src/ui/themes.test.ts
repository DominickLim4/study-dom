import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_THEME_FOR, THEMES, THEME_IDS, isThemeId, themesOf } from './themes'

/** The colour tokens of each [data-theme] block in tokens.css. */
function themeBlocks(css: string): Map<string, Map<string, string>> {
  const blocks = new Map<string, Map<string, string>>()
  for (const match of css.matchAll(/\[data-theme='([a-z]+)'\]\s*\{([^}]*)\}/g)) {
    const [, id = '', body = ''] = match
    const tokens = new Map<string, string>()
    for (const token of body.matchAll(/(--[a-z0-9-]+|color-scheme):\s*([^;]+);/g)) {
      tokens.set(token[1] ?? '', (token[2] ?? '').trim())
    }
    // A token may name another of its theme (--positive: var(--green)).
    for (const [name, value] of tokens) {
      const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value)?.[1]
      if (ref !== undefined) tokens.set(name, tokens.get(ref) ?? value)
    }
    blocks.set(id, tokens)
  }
  return blocks
}

function luminance(hex: string): number {
  const value = /^#([0-9a-f]{6})$/i.exec(hex)?.[1]
  if (value === undefined) throw new Error(`not a #rrggbb colour: ${hex}`)
  const channel = (offset: number) => {
    const c = parseInt(value.slice(offset, offset + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
}

export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

const grounds = [
  'frame',
  'sheet',
  'surface',
  'raised',
  'active',
  'hover',
  'hover-sheet',
  'pressed',
  'selected',
  'highlight',
]
const readingGrounds = ['frame', 'sheet', 'surface', 'raised', 'hover-sheet', 'highlight']
const code = ['keyword', 'string', 'number', 'comment', 'function', 'type'].map((c) => `code-${c}`)
const hues = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple']

/** Every text/background pair the interface draws, and the least contrast each must reach. */
export const PAIRS: readonly (readonly [fg: string, bg: string, min: number])[] = [
  ...grounds.map((bg) => ['text', bg, 4.5] as const),
  // Muted text never sits on the chosen segment, which always carries the full ink.
  ...grounds.filter((bg) => bg !== 'selected').map((bg) => ['muted', bg, 4.5] as const),
  ...readingGrounds.map((bg) => ['accent', bg, 4.5] as const),
  ['accent-hover', 'sheet', 4.5],
  ['accent-hover', 'surface', 4.5],
  ['on-accent', 'accent', 4.5],
  ['on-accent', 'accent-hover', 4.5],
  ['on-accent', 'accent-pressed', 4.5],
  ...['positive', 'negative', 'warning'].flatMap((fg) =>
    readingGrounds.filter((bg) => bg !== 'highlight').map((bg) => [fg, bg, 4.5] as const),
  ),
  // A danger item of a menu, highlighted.
  ['negative', 'highlight', 4.5],
  ['pill-positive-ink', 'pill-positive-bg', 4.5],
  ['pill-negative-ink', 'pill-negative-bg', 4.5],
  ['negative', 'pill-negative-bg', 4.5],
  ['pill-warning-ink', 'pill-warning-bg', 4.5],
  ['warning', 'pill-warning-bg', 3],
  ['text', 'selection', 4.5],
  // A roadmap's card fills with --selection as far as it is done: its issue mark reads on it.
  ['warning', 'selection', 3],
  ['text', 'code-selection', 4.5],
  ['text', 'code-active-line', 4.5],
  ...hues.flatMap((fg) => ['sheet', 'surface'].map((bg) => [fg, bg, 4.5] as const)),
  ...code.flatMap((fg) =>
    ['sheet', 'surface', 'code-active-line'].map((bg) => [fg, bg, 4.5] as const),
  ),
  // The focus ring and the accent's marks are not text: 3:1 against what they sit on.
  ...['frame', 'sheet', 'surface', 'raised', 'highlight'].map((bg) => ['focus', bg, 3] as const),
]

const blocks = themeBlocks(readFileSync(new URL('./tokens.css', import.meta.url), 'utf8'))
const reference = blocks.get('light') ?? new Map<string, string>()

describe('themes', () => {
  it('has a token block for every theme and no block without a theme', () => {
    expect([...blocks.keys()].sort()).toEqual([...THEME_IDS].sort())
  })

  it('defines every token of the reference theme in every theme', () => {
    for (const [id, tokens] of blocks) {
      expect([...tokens.keys()].sort(), id).toEqual([...reference.keys()].sort())
    }
  })

  it('names each theme once, with its frame and scheme as the tokens say', () => {
    expect(THEMES.map((theme) => theme.id)).toEqual([...THEME_IDS])
    expect(new Set(THEMES.map((theme) => theme.name)).size).toBe(THEMES.length)
    for (const theme of THEMES) {
      const tokens = blocks.get(theme.id)
      expect(tokens?.get('--frame'), theme.id).toBe(theme.frame)
      expect(tokens?.get('color-scheme'), theme.id).toBe(theme.scheme)
    }
  })

  it('offers three light and three dark themes, the originals first', () => {
    expect(themesOf('light').map((theme) => theme.id)).toEqual(['light', 'aurora', 'geada'])
    expect(themesOf('dark').map((theme) => theme.id)).toEqual(['dark', 'madrugada', 'cerrado'])
    expect(DEFAULT_THEME_FOR).toEqual({ light: 'light', dark: 'dark' })
    expect(isThemeId('cerrado')).toBe(true)
    expect(isThemeId('system')).toBe(false)
  })

  it('reaches WCAG AA on every pair the interface draws, in every theme', () => {
    const failures: string[] = []
    for (const [id, tokens] of blocks) {
      for (const [fg, bg, min] of PAIRS) {
        const a = tokens.get(`--${fg}`)
        const b = tokens.get(`--${bg}`)
        if (a === undefined || b === undefined) throw new Error(`${id}: missing --${fg} or --${bg}`)
        const ratio = contrast(a, b)
        if (ratio < min)
          failures.push(`${id}: ${fg} on ${bg} = ${ratio.toFixed(2)} (< ${String(min)})`)
      }
    }
    expect(failures).toEqual([])
  })

  it('draws the activity steps at 3:1 or more on panels, each step distinct from the one before', () => {
    const failures: string[] = []
    for (const [id, tokens] of blocks) {
      const surface = tokens.get('--surface') ?? ''
      const steps = [1, 2, 3, 4].map((step) => tokens.get(`--activity-${String(step)}`) ?? '')
      steps.forEach((step, index) => {
        const ratio = contrast(step, surface)
        if (ratio < 3) failures.push(`${id}: activity-${String(index + 1)} = ${ratio.toFixed(2)}`)
        const before = index === 0 ? null : steps[index - 1]
        // Growing contrast: each step further from the panel than the one before, by a clear step.
        if (before !== null && before !== undefined) {
          if (contrast(step, before) < 1.3 || ratio <= contrast(before, surface)) {
            failures.push(`${id}: activity-${String(index + 1)} too close to the step before`)
          }
        }
      })
    }
    expect(failures).toEqual([])
  })
})

/** The overrides of Contraste reforçado, per theme, from contrast.css. */
function contrastBlocks(css: string): Map<string, Map<string, string>> {
  const found = new Map<string, Map<string, string>>()
  for (const match of css.matchAll(
    /\[data-theme='([a-z]+)'\]\[data-contrast='more'\]\s*\{([^}]*)\}/g,
  )) {
    const [, id = '', body = ''] = match
    const tokens = new Map<string, string>()
    for (const token of body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) {
      tokens.set(token[1] ?? '', (token[2] ?? '').trim())
    }
    found.set(id, tokens)
  }
  return found
}

const reinforced = contrastBlocks(readFileSync(new URL('./contrast.css', import.meta.url), 'utf8'))

/** Every ground a control outline sits on, its fill when hovered or pressed included. */
const outlineGrounds = [
  'frame',
  'sheet',
  'surface',
  'raised',
  'active',
  'hover',
  'hover-sheet',
  'pressed',
  'highlight',
]

describe('Contraste reforçado', () => {
  it('has overrides for every theme and only for themes', () => {
    expect([...reinforced.keys()].sort()).toEqual([...THEME_IDS].sort())
  })

  it('draws control outlines at 3:1 or more on every ground, in every theme', () => {
    const failures: string[] = []
    for (const [id, overrides] of reinforced) {
      const tokens = new Map([...(blocks.get(id) ?? []), ...overrides])
      const control = tokens.get('--control') ?? ''
      for (const ground of outlineGrounds) {
        const ratio = contrast(control, tokens.get(`--${ground}`) ?? '')
        if (ratio < 3) failures.push(`${id}: control on ${ground} = ${ratio.toFixed(2)}`)
      }
    }
    expect(failures).toEqual([])
  })

  it('makes muted text stronger than the theme and keeps every pair at AA', () => {
    const failures: string[] = []
    for (const [id, overrides] of reinforced) {
      const theme = blocks.get(id) ?? new Map<string, string>()
      const tokens = new Map([...theme, ...overrides])
      const sheet = tokens.get('--sheet') ?? ''
      if (
        contrast(tokens.get('--muted') ?? '', sheet) <= contrast(theme.get('--muted') ?? '', sheet)
      )
        failures.push(`${id}: muted is not stronger`)
      for (const [fg, bg, min] of PAIRS) {
        const ratio = contrast(tokens.get(`--${fg}`) ?? '', tokens.get(`--${bg}`) ?? '')
        if (ratio < min) failures.push(`${id}: ${fg} on ${bg} = ${ratio.toFixed(2)}`)
      }
    }
    expect(failures).toEqual([])
  })
})
