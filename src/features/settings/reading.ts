// Leitura e visão: how text is sized and spaced, how wide notes read, how much moves, contrast,
// target size, celebrations. Per device, plain data, read before the first render and written on
// <html> before the app is drawn. Nothing of it goes to the vault.

export const READING_KEY = 'reading'

/** Text size in percent of the app's own scale, in steps of ten. */
export const TEXT_SCALES = [90, 100, 110, 120, 130, 140, 150] as const
export type TextScale = (typeof TEXT_SCALES)[number]

/**
 * Line, letter, word and paragraph spacing. 'max' is WCAG 1.4.12: line height 1.5, paragraphs 2,
 * letters 0.12 and words 0.16 times the font size.
 */
export const SPACINGS = ['normal', 'more', 'max'] as const
export type Spacing = (typeof SPACINGS)[number]

/** The reading measure of notes and lessons. */
export const MEASURES = ['narrow', 'normal', 'wide'] as const
export type Measure = (typeof MEASURES)[number]

/** 'system' follows prefers-reduced-motion; the others decide on this device whatever it says. */
export const MOTIONS = ['system', 'reduce', 'full'] as const
export type MotionChoice = (typeof MOTIONS)[number]

export interface ReadingPrefs {
  textScale: TextScale
  spacing: Spacing
  measure: Measure
  motion: MotionChoice
  /** Contraste reforçado: 3:1 control outlines, a thicker focus ring, links underlined. */
  contrast: boolean
  /** Alvos maiores: 44×44 for buttons, menu items, rows and segments, on desktop too. */
  largeTargets: boolean
  /** Level-up and badge celebrations, and decorative motion (pack tilt, entrances). */
  celebrations: boolean
}

export const DEFAULT_READING: ReadingPrefs = {
  textScale: 100,
  spacing: 'normal',
  measure: 'normal',
  motion: 'system',
  contrast: false,
  largeTargets: false,
  celebrations: true,
}

function oneOf<T extends string | number>(list: readonly T[], value: unknown, fallback: T): T {
  return list.includes(value as T) ? (value as T) : fallback
}

/** What was stored, field by field; a field missing or of the wrong kind takes its default. */
export function parseReadingPrefs(value: unknown): ReadingPrefs {
  if (typeof value !== 'object' || value === null) return DEFAULT_READING
  const stored = value as Record<string, unknown>
  const flag = (key: 'contrast' | 'largeTargets' | 'celebrations'): boolean => {
    const found = stored[key]
    return typeof found === 'boolean' ? found : DEFAULT_READING[key]
  }
  return {
    textScale: oneOf(TEXT_SCALES, stored['textScale'], DEFAULT_READING.textScale),
    spacing: oneOf(SPACINGS, stored['spacing'], DEFAULT_READING.spacing),
    measure: oneOf(MEASURES, stored['measure'], DEFAULT_READING.measure),
    motion: oneOf(MOTIONS, stored['motion'], DEFAULT_READING.motion),
    contrast: flag('contrast'),
    largeTargets: flag('largeTargets'),
    celebrations: flag('celebrations'),
  }
}

export function patchReadingPrefs(prefs: ReadingPrefs, patch: Partial<ReadingPrefs>): ReadingPrefs {
  return parseReadingPrefs({ ...prefs, ...patch })
}

export function sameReadingPrefs(a: ReadingPrefs, b: ReadingPrefs): boolean {
  return (Object.keys(DEFAULT_READING) as (keyof ReadingPrefs)[]).every((key) => a[key] === b[key])
}

/** Whether motion is reduced: the device's choice, or the system's when it follows the system. */
export function motionReduced(choice: MotionChoice, systemReduced: boolean): boolean {
  return choice === 'system' ? systemReduced : choice === 'reduce'
}

/**
 * What goes on <html>: data attributes the stylesheets read, and the text scale as a number.
 * Attributes at their default are left out, so a device that never chose looks as before.
 */
export function readingAttributes(
  prefs: ReadingPrefs,
  systemReduced: boolean,
): { attributes: Record<string, string | null>; textScale: number } {
  return {
    attributes: {
      // Beside the scale itself, so a stylesheet can let a fixed-height row grow when text is
      // larger than the app's own size.
      'text-size': prefs.textScale === 100 ? null : String(prefs.textScale),
      spacing: prefs.spacing === 'normal' ? null : prefs.spacing,
      measure: prefs.measure === 'normal' ? null : prefs.measure,
      motion: motionReduced(prefs.motion, systemReduced) ? 'reduce' : 'full',
      contrast: prefs.contrast ? 'more' : null,
      targets: prefs.largeTargets ? 'large' : null,
      celebrations: prefs.celebrations ? null : 'off',
    },
    textScale: prefs.textScale / 100,
  }
}
