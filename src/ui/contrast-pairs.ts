import { contrast } from './color'

// Every text/background pair the interface draws, and the least contrast each must reach: the one
// list both the built-in themes (themes.test.ts) and the themes a person creates (palette.ts) are
// held to. Tokens are named without their '--'.

export const GROUNDS = [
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
] as const
export const READING_GROUNDS = [
  'frame',
  'sheet',
  'surface',
  'raised',
  'hover-sheet',
  'highlight',
] as const
export const HUES = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'] as const
export type Hue = (typeof HUES)[number]
const CODE = ['keyword', 'string', 'number', 'comment', 'function', 'type'].map((c) => `code-${c}`)

export type Pair = readonly [fg: string, bg: string, min: number]

export const PAIRS: readonly Pair[] = [
  ...GROUNDS.map((bg) => ['text', bg, 4.5] as const),
  // Muted text never sits on the chosen segment, which always carries the full ink.
  ...GROUNDS.filter((bg) => bg !== 'selected').map((bg) => ['muted', bg, 4.5] as const),
  ...READING_GROUNDS.map((bg) => ['accent', bg, 4.5] as const),
  ['accent-hover', 'sheet', 4.5],
  ['accent-hover', 'surface', 4.5],
  ['on-accent', 'accent', 4.5],
  ['on-accent', 'accent-hover', 4.5],
  ['on-accent', 'accent-pressed', 4.5],
  ...['positive', 'negative', 'warning'].flatMap((fg) =>
    READING_GROUNDS.filter((bg) => bg !== 'highlight').map((bg) => [fg, bg, 4.5] as const),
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
  ...HUES.flatMap((fg) => ['sheet', 'surface'].map((bg) => [fg, bg, 4.5] as const)),
  ...CODE.flatMap((fg) =>
    ['sheet', 'surface', 'code-active-line'].map((bg) => [fg, bg, 4.5] as const),
  ),
  // The focus ring and the accent's marks are not text: 3:1 against what they sit on.
  ...['frame', 'sheet', 'surface', 'raised', 'highlight'].map((bg) => ['focus', bg, 3] as const),
]

/** Every ground a control outline sits on, its fill when hovered or pressed included. */
export const OUTLINE_GROUNDS = [
  'frame',
  'sheet',
  'surface',
  'raised',
  'active',
  'hover',
  'hover-sheet',
  'pressed',
  'highlight',
] as const

/** A theme's colours by token name; tokens.css may name another token (var(--green)). */
export type TokenLookup = (name: string) => string | undefined

/** The pairs below their minimum, as "fg on bg = ratio (< min)". */
export function pairFailures(tokens: TokenLookup, pairs: readonly Pair[] = PAIRS): string[] {
  const failures: string[] = []
  for (const [fg, bg, min] of pairs) {
    const a = tokens(fg)
    const b = tokens(bg)
    if (a === undefined || b === undefined) {
      failures.push(`missing --${fg} or --${bg}`)
      continue
    }
    const ratio = contrast(a, b)
    if (ratio < min) failures.push(`${fg} on ${bg} = ${ratio.toFixed(2)} (< ${String(min)})`)
  }
  return failures
}

/**
 * The profile's year grid: four steps at 3:1 or more on panels, each further from the panel than
 * the one before, by a clear step (1.3:1 between neighbours).
 */
export function activityFailures(tokens: TokenLookup): string[] {
  const failures: string[] = []
  const surface = tokens('surface') ?? ''
  const steps = [1, 2, 3, 4].map((step) => tokens(`activity-${String(step)}`) ?? '')
  steps.forEach((step, index) => {
    const ratio = contrast(step, surface)
    if (ratio < 3) failures.push(`activity-${String(index + 1)} = ${ratio.toFixed(2)}`)
    const before = index === 0 ? undefined : steps[index - 1]
    if (before !== undefined) {
      if (contrast(step, before) < 1.3 || ratio <= contrast(before, surface)) {
        failures.push(`activity-${String(index + 1)} too close to the step before`)
      }
    }
  })
  return failures
}

/**
 * Contraste reforçado on top of a theme: control outlines at 3:1 on every ground they sit on,
 * muted text stronger than the theme's, every pair still at AA.
 */
export function reinforcedFailures(theme: TokenLookup, overrides: TokenLookup): string[] {
  const tokens: TokenLookup = (name) => overrides(name) ?? theme(name)
  const failures: string[] = []
  const control = tokens('control') ?? ''
  for (const ground of OUTLINE_GROUNDS) {
    const ratio = contrast(control, tokens(ground) ?? '')
    if (ratio < 3) failures.push(`control on ${ground} = ${ratio.toFixed(2)}`)
  }
  const sheet = tokens('sheet') ?? ''
  if (contrast(tokens('muted') ?? '', sheet) <= contrast(theme('muted') ?? '', sheet)) {
    failures.push('muted is not stronger')
  }
  failures.push(...pairFailures(tokens))
  return failures
}
