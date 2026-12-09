import { uiStrings } from './strings'

/**
 * The colour themes, each one complete set of the tokens in tokens.css. 'light' and 'dark' keep
 * the ids the first two themes were stored under, so a preference saved before there were six
 * still names the same theme. The cozy ones (since 2026-12-05) come after the six originals.
 */
export const THEME_IDS = [
  'light',
  'aurora',
  'geada',
  'dark',
  'ardosia',
  'madrugada',
  'cerrado',
  'matcha',
  'matcha-noturno',
  'sakura',
  'sakura-noturna',
  'lavanda',
  'lavanda-noturna',
  'cafe',
] as const
export type ThemeId = (typeof THEME_IDS)[number]
export type ColorScheme = 'light' | 'dark'
/** The originals, and the softer ones that carry a mood (matcha, sakura, lavanda, café). */
export type ThemeFamily = 'classic' | 'cozy'

export interface ThemeInfo {
  id: ThemeId
  /** Its name in the interface: a character, not a colour code. */
  name: string
  /** One short line about its mood. */
  description: string
  scheme: ColorScheme
  family: ThemeFamily
  /** The frame's colour, for the browser's theme-color; equal to --frame in tokens.css. */
  frame: string
  /** The sheet and the accent (--sheet, --accent): where a theme made from this one starts. */
  sheet: string
  accent: string
}

const names = uiStrings.themes

export const THEMES: readonly ThemeInfo[] = [
  {
    id: 'light',
    ...names.light,
    scheme: 'light',
    family: 'classic',
    frame: '#f6f6f4',
    sheet: '#ffffff',
    accent: '#1b6e66',
  },
  {
    id: 'aurora',
    ...names.aurora,
    scheme: 'light',
    family: 'classic',
    frame: '#f4ebee',
    sheet: '#fffbfc',
    accent: '#a63c69',
  },
  {
    id: 'geada',
    ...names.geada,
    scheme: 'light',
    family: 'classic',
    frame: '#e9edf3',
    sheet: '#fcfdfe',
    accent: '#2c5f96',
  },
  {
    id: 'dark',
    ...names.dark,
    scheme: 'dark',
    family: 'classic',
    frame: '#121311',
    sheet: '#191a18',
    accent: '#4fb3a8',
  },
  {
    id: 'ardosia',
    ...names.ardosia,
    scheme: 'dark',
    family: 'classic',
    frame: '#1c2128',
    sheet: '#22272e',
    accent: '#61a6f7',
  },
  {
    id: 'madrugada',
    ...names.madrugada,
    scheme: 'dark',
    family: 'classic',
    frame: '#13141f',
    sheet: '#191a28',
    accent: '#89a9f6',
  },
  {
    id: 'cerrado',
    ...names.cerrado,
    scheme: 'dark',
    family: 'classic',
    frame: '#1c1915',
    sheet: '#23201b',
    accent: '#e4b24c',
  },
  {
    id: 'matcha',
    ...names.matcha,
    scheme: 'light',
    family: 'cozy',
    frame: '#ecf3dd',
    sheet: '#f7faf0',
    accent: '#457232',
  },
  {
    id: 'matcha-noturno',
    ...names['matcha-noturno'],
    scheme: 'dark',
    family: 'cozy',
    frame: '#121a11',
    sheet: '#1b211a',
    accent: '#a9cf8e',
  },
  {
    id: 'sakura',
    ...names.sakura,
    scheme: 'light',
    family: 'cozy',
    frame: '#fdecef',
    sheet: '#fff8f9',
    accent: '#b63854',
  },
  {
    id: 'sakura-noturna',
    ...names['sakura-noturna'],
    scheme: 'dark',
    family: 'cozy',
    frame: '#1f1218',
    sheet: '#241a1f',
    accent: '#f4a9c2',
  },
  {
    id: 'lavanda',
    ...names.lavanda,
    scheme: 'light',
    family: 'cozy',
    frame: '#f3effc',
    sheet: '#fbf9ff',
    accent: '#6c56ab',
  },
  {
    id: 'lavanda-noturna',
    ...names['lavanda-noturna'],
    scheme: 'dark',
    family: 'cozy',
    frame: '#151224',
    sheet: '#1c1a27',
    accent: '#bcaaf2',
  },
  {
    id: 'cafe',
    ...names.cafe,
    scheme: 'light',
    family: 'cozy',
    frame: '#f6eadb',
    sheet: '#faf4ec',
    accent: '#7b5237',
  },
]

/**
 * The themes the system's light and dark settings start out mapped to on a device that never chose
 * its pair (Ardósia since 2026-12-09; a pair already stored keeps its own).
 */
export const DEFAULT_THEME_FOR: Readonly<Record<ColorScheme, ThemeId>> = {
  light: 'light',
  dark: 'ardosia',
}

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value)
}

export function themeInfo(id: ThemeId): ThemeInfo {
  const found = THEMES.find((theme) => theme.id === id)
  if (found === undefined) throw new Error(`unknown theme ${id}`)
  return found
}

export function themesOf(scheme: ColorScheme, family?: ThemeFamily): readonly ThemeInfo[] {
  return THEMES.filter(
    (theme) => theme.scheme === scheme && (family === undefined || theme.family === family),
  )
}
