import {
  contrast,
  hexToOklch,
  oklchToHex,
  parseHex,
  rgbToHex,
  rgbWithAlpha,
  type Oklch,
} from './color'
import {
  GROUNDS,
  HUES,
  OUTLINE_GROUNDS,
  READING_GROUNDS,
  activityFailures,
  pairFailures,
  reinforcedFailures,
  type Hue,
} from './contrast-pairs'
import type { ColorScheme } from './themes'

// A whole theme from three choices: light or dark, the paper (the sheet where screens live) and the
// accent. Every token a built-in theme defines (tokens.css) is derived in OKLCH, where moving
// lightness keeps a colour's hue; then each colour that text or a mark is drawn in is moved, in
// lightness only, until every pair the interface draws (contrast-pairs.ts) reaches WCAG AA. Colours
// asked for are kept exactly when they already read; when they cannot, the theme says what it used
// instead and why, and that is what gets saved (a theme that fails is never stored as it was).

export interface PaletteInput {
  scheme: ColorScheme
  /** The background, '#rrggbb' or '#rgb'. */
  paper: string
  /** The accent, '#rrggbb' or '#rgb'. */
  accent: string
}

export type AdjustmentReason =
  /** A paper too dark for a light theme. */
  | 'dark'
  /** A paper too light for a dark theme. */
  | 'light'
  /** A paper so saturated that text on it would strain. */
  | 'vivid'
  /** An accent that would not reach 4.5:1, as text or under its own label. */
  | 'contrast'

export interface Adjustment {
  part: 'paper' | 'accent'
  asked: string
  used: string
  reason: AdjustmentReason
  /** For the accent: its least contrast as asked, and as used. */
  before?: number
  after?: number
}

export interface DerivedTheme {
  scheme: ColorScheme
  /** The paper and accent the theme uses: the ones asked for, or their adjusted forms. */
  paper: string
  accent: string
  /** Every colour token, by name without '--' (tokens.css order). */
  tokens: Record<string, string>
  /** Contraste reforçado: outlines at 3:1, muted text a step stronger (contrast.css). */
  reinforced: { control: string; muted: string }
  adjustments: Adjustment[]
}

/** The tokens of a theme, in the order tokens.css writes them. */
export const TOKEN_NAMES = [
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
  'border',
  'rule',
  'control',
  'text',
  'muted',
  'accent',
  'accent-hover',
  'accent-pressed',
  'on-accent',
  'activity-1',
  'activity-2',
  'activity-3',
  'activity-4',
  ...HUES,
  'positive',
  'negative',
  'warning',
  'pill-positive-bg',
  'pill-positive-ink',
  'pill-negative-bg',
  'pill-negative-ink',
  'pill-warning-bg',
  'pill-warning-ink',
  'pill-warning-edge',
  'focus',
  'selection',
  'scroll-thumb',
  'scrim',
  'shadow-float',
  'drawing-filter',
  'code-keyword',
  'code-string',
  'code-number',
  'code-function',
  'code-type',
  'code-comment',
  'code-selection',
  'code-active-line',
  'code-bracket',
] as const

/**
 * The lightness (OKLCH) a paper may have in each scheme, and how saturated it may be. Light papers
 * leave room for the darker frame, fills and outlines below them; dark ones for the lighter layers
 * above them, each still under readable text.
 */
export const PAPER_RANGE = {
  light: { min: 0.88, max: 1, chroma: 0.1 },
  dark: { min: 0.16, max: 0.3, chroma: 0.06 },
} as const

/**
 * Each ground's lightness relative to the sheet, as the original light and dark themes (Papel and
 * Grafite) have them: the light frame sits a little below the white sheet; in the dark each layer
 * is one step lighter than the one below it.
 */
const GROUND_STEPS: Record<ColorScheme, Record<string, number>> = {
  light: {
    frame: -0.027,
    surface: -0.018,
    raised: 0,
    active: -0.06,
    hover: -0.047,
    'hover-sheet': -0.036,
    pressed: -0.076,
    selected: 0,
    highlight: -0.06,
    border: -0.063,
    rule: -0.036,
    control: -0.116,
  },
  dark: {
    frame: -0.031,
    surface: 0.03,
    raised: 0.052,
    active: 0.075,
    hover: 0.026,
    'hover-sheet': 0.041,
    pressed: 0.092,
    selected: 0.147,
    highlight: 0.126,
    border: 0.075,
    rule: 0.041,
    control: 0.133,
  },
}

/** The seven named hues' angles in OKLCH: one coherent set, the same in every created theme. */
const HUE_ANGLES: Record<Hue, number> = {
  red: 27,
  orange: 55,
  yellow: 88,
  green: 145,
  teal: 190,
  blue: 250,
  purple: 310,
}

const STEP = 0.004
/** Room kept inside a range when a colour is moved into it, so rounding to hex stays inside. */
const MARGIN = 0.004

function normalized(hex: string): string {
  const rgb = parseHex(hex)
  if (rgb === null) throw new Error(`not a colour: ${hex}`)
  return rgbToHex(rgb)
}

/**
 * Moves `start` in lightness, `direction` (-1 darker, +1 lighter) by small steps until `ok`; the
 * start itself is tried first, as its exact hex when given. Pure black or white ends the walk.
 */
function walk(
  start: Oklch,
  direction: 1 | -1,
  ok: (hex: string) => boolean,
  startHex?: string,
): string {
  if (startHex !== undefined && ok(startHex)) return startHex
  for (let l = start.l; ; l += direction * STEP) {
    const bounded = Math.min(1, Math.max(0, l))
    const hex = oklchToHex({ ...start, l: bounded })
    if (ok(hex)) return hex
    if (bounded === 0 || bounded === 1) return direction > 0 ? '#ffffff' : '#000000'
  }
}

/** True when `hex` reaches `min` against every colour in `on`. */
function reads(hex: string, on: readonly string[], min: number): boolean {
  return on.every((ground) => contrast(hex, ground) >= min)
}

function leastContrast(hex: string, on: readonly string[]): number {
  return Math.min(...on.map((ground) => contrast(hex, ground)))
}

function settlePaper(
  scheme: ColorScheme,
  asked: string,
): { paper: string; adjustment?: Adjustment } {
  const range = PAPER_RANGE[scheme]
  const color = hexToOklch(asked)
  let reason: AdjustmentReason | null = null
  let { l, c } = color
  if (l < range.min - 1e-6) {
    reason = 'dark'
    l = range.min + MARGIN
  } else if (l > range.max + 1e-6) {
    reason = 'light'
    l = range.max - MARGIN
  }
  if (c > range.chroma + 1e-6) {
    reason ??= 'vivid'
    c = range.chroma - MARGIN
  }
  if (reason === null) return { paper: asked }
  const paper = oklchToHex({ l, c, h: color.h })
  return { paper, adjustment: { part: 'paper', asked, used: paper, reason } }
}

/**
 * How a derivation leans, for the built-in themes tuned from it: how much more of the paper's hue
 * the frame and fills carry, and how saturated the seven hues are.
 */
export interface PaletteOptions {
  groundTint?: number
  hueChroma?: number
}

/** Derives a whole theme; see the top of this file. */
export function deriveTheme(input: PaletteInput, options: PaletteOptions = {}): DerivedTheme {
  const { scheme } = input
  const light = scheme === 'light'
  // Where readable ink lies from the grounds: darker on light themes, lighter on dark ones.
  const away: 1 | -1 = light ? -1 : 1
  const adjustments: Adjustment[] = []

  const settled = settlePaper(scheme, normalized(input.paper))
  if (settled.adjustment !== undefined) adjustments.push(settled.adjustment)
  const paper = settled.paper
  const sheet = hexToOklch(paper)
  const askedAccent = normalized(input.accent)
  const accentBase = hexToOklch(askedAccent)

  const t: Record<string, string> = {}
  const groundChroma = sheet.c * (options.groundTint ?? 1)
  const ground = (offset: number, chroma = groundChroma, hue = sheet.h) =>
    oklchToHex({ l: sheet.l + offset, c: chroma, h: hue })

  // ---- grounds, fills and lines: the paper's own hue, stepped in lightness ----
  for (const [name, offset] of Object.entries(GROUND_STEPS[scheme])) {
    t[name] = offset === 0 ? paper : ground(offset)
  }
  t['sheet'] = paper
  t['code-active-line'] = ground(light ? -0.01 : 0.015)
  t['scroll-thumb'] = ground(light ? -0.14 : 0.16)

  const groundsOf = (names: readonly string[]) => names.map((name) => t[name] ?? '')

  // ---- the accent and its states ----
  const reading = groundsOf(READING_GROUNDS)
  const onAccent = light ? '#ffffff' : (t['frame'] ?? '#000000')
  const states = (hex: string) => {
    const base = hexToOklch(hex)
    return {
      hover: oklchToHex({ ...base, l: base.l + (light ? -0.045 : 0.045) }),
      pressed: oklchToHex({ ...base, l: base.l - (light ? 0.09 : 0.045) }),
    }
  }
  const accentReads = (hex: string) => {
    const { hover, pressed } = states(hex)
    return (
      reads(hex, reading, 4.5) &&
      reads(hover, groundsOf(['sheet', 'surface']), 4.5) &&
      reads(onAccent, [hex, hover, pressed], 4.5)
    )
  }
  const accent = walk(accentBase, away, accentReads, askedAccent)
  if (accent !== askedAccent) {
    const { hover, pressed } = states(askedAccent)
    adjustments.push({
      part: 'accent',
      asked: askedAccent,
      used: accent,
      reason: 'contrast',
      before: Math.min(
        leastContrast(askedAccent, reading),
        leastContrast(onAccent, [askedAccent, hover, pressed]),
      ),
      after: Math.min(leastContrast(accent, reading), contrast(onAccent, accent)),
    })
  }
  const accentStates = states(accent)
  t['accent'] = accent
  t['accent-hover'] = accentStates.hover
  t['accent-pressed'] = accentStates.pressed
  t['on-accent'] = onAccent
  t['focus'] = accent

  // Selections and bracket marks lean toward the accent the theme settled on.
  const accentColor = hexToOklch(accent)
  t['selection'] = ground(light ? -0.085 : 0.13, Math.min(0.05, accentColor.c), accentColor.h)
  t['code-selection'] = ground(light ? -0.075 : 0.12, Math.min(0.04, accentColor.c), accentColor.h)
  t['code-bracket'] = ground(light ? -0.05 : 0.1, Math.min(0.02, accentColor.c), accentColor.h)

  // ---- ink: the paper's hue (the accent's on a neutral paper), barely tinted ----
  const inkHue = sheet.c >= 0.012 ? sheet.h : accentColor.h
  const inkChroma = Math.min(0.035, Math.max(0.004, sheet.c * 1.5))
  const textOn = groundsOf([...GROUNDS, 'selection', 'code-selection', 'code-active-line'])
  t['text'] = walk({ l: light ? 0.27 : 0.93, c: inkChroma, h: inkHue }, away, (hex) =>
    reads(hex, textOn, 4.5),
  )
  const mutedOn = groundsOf(GROUNDS.filter((name) => name !== 'selected'))
  const mutedStart: Oklch = { l: light ? 0.54 : 0.72, c: inkChroma, h: inkHue }
  t['muted'] = walk(mutedStart, away, (hex) => reads(hex, mutedOn, 4.5))
  const muted = hexToOklch(t['muted'])

  // ---- the profile's year grid: the accent in four steps of growing contrast on panels ----
  const surface = t['surface'] ?? paper
  const stepChroma = Math.min(0.12, accentColor.c)
  const steps = [3.1, 4.6, 6.8, 10].map((target) =>
    walk({ l: hexToOklch(surface).l, c: stepChroma, h: accentColor.h }, away, (hex) =>
      reads(hex, [surface], target),
    ),
  )
  steps.forEach((hex, index) => {
    t[`activity-${String(index + 1)}`] = hex
  })

  // ---- pills: a pale (or deep) ground of a hue, its ink on it ----
  const pillGround = (hue: number) =>
    oklchToHex({ l: light ? Math.min(0.955, sheet.l - 0.02) : sheet.l + 0.06, c: 0.035, h: hue })
  t['pill-positive-bg'] = pillGround(HUE_ANGLES.green)
  t['pill-negative-bg'] = pillGround(HUE_ANGLES.red)
  t['pill-warning-bg'] = pillGround(HUE_ANGLES.orange)
  const warningBg = hexToOklch(t['pill-warning-bg'])
  t['pill-warning-edge'] = oklchToHex({
    l: warningBg.l + (light ? -0.12 : 0.12),
    c: 0.06,
    h: HUE_ANGLES.orange,
  })

  // ---- the seven hues: one set, each reading as text on every panel ----
  const hueOn = groundsOf([...READING_GROUNDS, 'code-active-line'])
  for (const hue of HUES) {
    const extra =
      hue === 'red'
        ? (hex: string) => reads(hex, groundsOf(['pill-negative-bg']), 4.5)
        : hue === 'orange'
          ? (hex: string) => reads(hex, groundsOf(['pill-warning-bg', 'selection']), 3)
          : () => true
    t[hue] = walk(
      { l: light ? 0.62 : 0.7, c: options.hueChroma ?? (light ? 0.12 : 0.11), h: HUE_ANGLES[hue] },
      away,
      (hex) => reads(hex, hueOn, 4.5) && extra(hex),
    )
  }
  t['positive'] = t['green'] ?? ''
  t['negative'] = t['red'] ?? ''
  t['warning'] = t['orange'] ?? ''
  const pillInk = (hue: Hue, on: string) =>
    light
      ? walk({ l: 0.4, c: 0.09, h: HUE_ANGLES[hue] }, -1, (hex) => reads(hex, groundsOf([on]), 4.5))
      : walk(hexToOklch(t[hue] ?? ''), 1, (hex) => reads(hex, groundsOf([on]), 4.5), t[hue])
  t['pill-positive-ink'] = pillInk('green', 'pill-positive-bg')
  t['pill-negative-ink'] = pillInk('red', 'pill-negative-bg')
  t['pill-warning-ink'] = pillInk('orange', 'pill-warning-bg')

  // ---- code ----
  t['code-keyword'] = t['purple'] ?? ''
  t['code-string'] = t['green'] ?? ''
  t['code-number'] = t['orange'] ?? ''
  t['code-function'] = t['blue'] ?? ''
  t['code-type'] = t['yellow'] ?? ''
  t['code-comment'] = walk({ ...muted, l: muted.l - away * 0.04 }, away, (hex) =>
    reads(hex, groundsOf(['sheet', 'surface', 'code-active-line']), 4.5),
  )

  // ---- what floats and what covers ----
  const shade = rgbWithAlpha
  const shadeInk = oklchToHex({ l: 0.3, c: Math.min(0.04, sheet.c), h: sheet.h })
  t['scrim'] = light ? shade(t['text'], 0.32) : 'rgb(0 0 0 / 0.56)'
  t['shadow-float'] = light
    ? `0 12px 32px ${shade(shadeInk, 0.13)}, 0 2px 6px ${shade(shadeInk, 0.06)}`
    : '0 16px 40px rgb(0 0 0 / 0.5), 0 2px 8px rgb(0 0 0 / 0.34)'
  t['drawing-filter'] = light ? 'none' : 'invert(93%) hue-rotate(180deg)'

  // ---- Contraste reforçado ----
  const outlineOn = groundsOf(OUTLINE_GROUNDS)
  const reinforced = {
    control: walk(hexToOklch(t['control'] ?? paper), away, (hex) => reads(hex, outlineOn, 3)),
    muted: walk({ ...muted, l: muted.l + away * 0.02 }, away, (hex) => reads(hex, mutedOn, 6)),
  }

  const tokens: Record<string, string> = {}
  for (const name of TOKEN_NAMES) tokens[name] = t[name] ?? ''
  return { scheme, paper, accent, tokens, reinforced, adjustments }
}

/** Whatever in a derived theme falls short (empty when it is sound): the same checks as built-ins. */
export function paletteFailures(theme: DerivedTheme): string[] {
  const tokens = (name: string) => theme.tokens[name]
  const overrides = (name: string) =>
    name === 'control' || name === 'muted' ? theme.reinforced[name] : undefined
  return [
    ...pairFailures(tokens),
    ...activityFailures(tokens),
    ...reinforcedFailures(tokens, overrides),
  ]
}

const HEX6 = /^#[0-9a-f]{6}$/u

/**
 * The theme with the tokens the person set by hand (the vault's `overrides`) in place of the
 * derived ones: only colour tokens, only '#rrggbb', and only when every pair still reads. Otherwise
 * the derived theme as it was: a hand-set colour never takes contrast below AA.
 */
export function withOverrides(
  theme: DerivedTheme,
  overrides: Readonly<Record<string, string>>,
): DerivedTheme {
  const tokens = { ...theme.tokens }
  let changed = false
  for (const [name, value] of Object.entries(overrides)) {
    if (!(TOKEN_NAMES as readonly string[]).includes(name) || !HEX6.test(value)) continue
    if (!HEX6.test(tokens[name] ?? '')) continue
    tokens[name] = value
    changed = true
  }
  if (!changed) return theme
  const next = { ...theme, tokens }
  return paletteFailures(next).length === 0 ? next : theme
}

export interface ContrastLine {
  id: 'text' | 'muted' | 'accent' | 'on-accent' | 'focus'
  /** The least ratio of this kind of pair in the theme. */
  ratio: number
  /** The least it must be. */
  min: number
}

/** The few pairs worth showing a person, each at its weakest: what the creator reports. */
export function contrastSummary(theme: DerivedTheme): ContrastLine[] {
  const t = theme.tokens
  const of = (names: readonly string[]) => names.map((name) => t[name] ?? '')
  return [
    { id: 'text', ratio: leastContrast(t['text'] ?? '', of(GROUNDS)), min: 4.5 },
    {
      id: 'muted',
      ratio: leastContrast(t['muted'] ?? '', of(GROUNDS.filter((g) => g !== 'selected'))),
      min: 4.5,
    },
    { id: 'accent', ratio: leastContrast(t['accent'] ?? '', of(READING_GROUNDS)), min: 4.5 },
    {
      id: 'on-accent',
      ratio: leastContrast(t['on-accent'] ?? '', of(['accent', 'accent-hover', 'accent-pressed'])),
      min: 4.5,
    },
    {
      id: 'focus',
      ratio: leastContrast(t['focus'] ?? '', of(['frame', 'sheet', 'surface', 'raised'])),
      min: 3,
    },
  ]
}

const KEY = /^custom-[0-9A-Za-z_-]{1,64}$/u

/**
 * The stylesheet of a created theme: its tokens on [data-theme='<key>'] (the page's root, or any
 * element showing a sample), and its Contraste reforçado overrides beside them.
 */
export function themeCss(key: string, theme: DerivedTheme): string {
  if (!KEY.test(key)) throw new Error(`not a created theme's key: ${key}`)
  const selector = `[data-theme='${key}']`
  const tokens = TOKEN_NAMES.map((name) => `--${name}:${theme.tokens[name] ?? ''};`).join('')
  return (
    `${selector}{color-scheme:${theme.scheme};${tokens}}` +
    `${selector}[data-contrast='more']{--control:${theme.reinforced.control};--muted:${theme.reinforced.muted};}`
  )
}
