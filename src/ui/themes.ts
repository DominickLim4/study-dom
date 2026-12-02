import { uiStrings } from './strings'

/**
 * The colour themes, each one complete set of the tokens in tokens.css. 'light' and 'dark' keep
 * the ids the first two themes were stored under, so a preference saved before there were six
 * still names the same theme.
 */
export const THEME_IDS = ['light', 'aurora', 'geada', 'dark', 'madrugada', 'cerrado'] as const
export type ThemeId = (typeof THEME_IDS)[number]
export type ColorScheme = 'light' | 'dark'

export interface ThemeInfo {
  id: ThemeId
  /** Its name in the interface: a character, not a colour code. */
  name: string
  /** One short line about its mood. */
  description: string
  scheme: ColorScheme
  /** The frame's colour, for the browser's theme-color; equal to --frame in tokens.css. */
  frame: string
}

const names = uiStrings.themes

export const THEMES: readonly ThemeInfo[] = [
  { id: 'light', ...names.light, scheme: 'light', frame: '#f6f6f4' },
  { id: 'aurora', ...names.aurora, scheme: 'light', frame: '#f4ebee' },
  { id: 'geada', ...names.geada, scheme: 'light', frame: '#e9edf3' },
  { id: 'dark', ...names.dark, scheme: 'dark', frame: '#121311' },
  { id: 'madrugada', ...names.madrugada, scheme: 'dark', frame: '#13141f' },
  { id: 'cerrado', ...names.cerrado, scheme: 'dark', frame: '#1c1915' },
]

/** The themes the system's light and dark settings start out mapped to. */
export const DEFAULT_THEME_FOR: Readonly<Record<ColorScheme, ThemeId>> = {
  light: 'light',
  dark: 'dark',
}

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value)
}

export function themeInfo(id: ThemeId): ThemeInfo {
  const found = THEMES.find((theme) => theme.id === id)
  if (found === undefined) throw new Error(`unknown theme ${id}`)
  return found
}

export function themesOf(scheme: ColorScheme): readonly ThemeInfo[] {
  return THEMES.filter((theme) => theme.scheme === scheme)
}
