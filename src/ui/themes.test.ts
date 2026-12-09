import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { activityFailures, pairFailures, reinforcedFailures } from './contrast-pairs'
import { DEFAULT_THEME_FOR, THEMES, THEME_IDS, isThemeId, themesOf } from './themes'

/** The colour tokens of each [data-theme] block in tokens.css. */
function themeBlocks(css: string): Map<string, Map<string, string>> {
  const blocks = new Map<string, Map<string, string>>()
  for (const match of css.matchAll(/\[data-theme='([a-z-]+)'\]\s*\{([^}]*)\}/g)) {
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
      expect(tokens?.get('--sheet'), theme.id).toBe(theme.sheet)
      expect(tokens?.get('--accent'), theme.id).toBe(theme.accent)
      expect(tokens?.get('color-scheme'), theme.id).toBe(theme.scheme)
    }
  })

  it('offers the classic ones, then the cozy ones, light and dark', () => {
    expect(themesOf('light', 'classic').map((theme) => theme.id)).toEqual([
      'light',
      'aurora',
      'geada',
    ])
    expect(themesOf('dark', 'classic').map((theme) => theme.id)).toEqual([
      'dark',
      'ardosia',
      'madrugada',
      'cerrado',
    ])
    expect(themesOf('light', 'cozy').map((theme) => theme.id)).toEqual([
      'matcha',
      'sakura',
      'lavanda',
      'cafe',
    ])
    expect(themesOf('dark', 'cozy').map((theme) => theme.id)).toEqual([
      'matcha-noturno',
      'sakura-noturna',
      'lavanda-noturna',
    ])
    // Ardósia is the dark half of the pair a device starts with (since 2026-12-09).
    expect(DEFAULT_THEME_FOR).toEqual({ light: 'light', dark: 'ardosia' })
    expect(isThemeId('cerrado')).toBe(true)
    expect(isThemeId('system')).toBe(false)
  })

  it('reaches WCAG AA on every pair the interface draws, in every theme', () => {
    const failures: string[] = []
    for (const [id, tokens] of blocks) {
      failures.push(
        ...pairFailures((name) => tokens.get(`--${name}`)).map((line) => `${id}: ${line}`),
      )
    }
    expect(failures).toEqual([])
  })

  it('draws the activity steps at 3:1 or more on panels, each step distinct from the one before', () => {
    const failures: string[] = []
    for (const [id, tokens] of blocks) {
      failures.push(
        ...activityFailures((name) => tokens.get(`--${name}`)).map((line) => `${id}: ${line}`),
      )
    }
    expect(failures).toEqual([])
  })
})

/** The overrides of Contraste reforçado, per theme, from contrast.css. */
function contrastBlocks(css: string): Map<string, Map<string, string>> {
  const found = new Map<string, Map<string, string>>()
  for (const match of css.matchAll(
    /\[data-theme='([a-z-]+)'\]\[data-contrast='more'\]\s*\{([^}]*)\}/g,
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

describe('Contraste reforçado', () => {
  it('has overrides for every theme and only for themes', () => {
    expect([...reinforced.keys()].sort()).toEqual([...THEME_IDS].sort())
  })

  it('draws control outlines at 3:1, makes muted text stronger and keeps every pair at AA', () => {
    const failures: string[] = []
    for (const [id, overrides] of reinforced) {
      const theme = blocks.get(id) ?? new Map<string, string>()
      failures.push(
        ...reinforcedFailures(
          (name) => theme.get(`--${name}`),
          (name) => overrides.get(`--${name}`),
        ).map((line) => `${id}: ${line}`),
      )
    }
    expect(failures).toEqual([])
  })
})
