import { ulid } from 'ulid'
import type { VaultFS } from '@/platform/types'
import { readSettingsFile, sectionOf, updateSettingsFile, type JsonObject } from './settings'

// Themes the person creates. They live in the vault's shared settings (`.studydom/settings.json`,
// `themes.items`), so they follow the vault to every device; which theme is active stays a
// preference of each device (by id). This module only stores what the person chose; deriving the
// whole palette from it and checking contrast is the interface's (src/ui).
//
// "themes": { "items": [{
//   "id": "01JF…",                 stable; never one of the built-in theme ids (those are words)
//   "name": "Matcha",              1 to 40 characters, one line, unique without case
//   "scheme": "light",             "light" | "dark"
//   "paper": "#f4f1e8",            the background, lowercase #rrggbb
//   "accent": "#4a7c59",           lowercase #rrggbb
//   "fonts": { "interface": "nunito", "titles": "caveat", "text": "newsreader" },
//   "overrides": { "sheet": "#efe9db" }   optional: derived tokens the person adjusted
// }] }
//
// Fonts are font ids (lowercase words joined by '-'); whether this version knows one is the
// interface's concern (an unknown one shows the default). Reading is defensive: a theme without a
// valid id, name, scheme, paper or accent is not shown (and kept in the file as it is); a bad font
// or override reads as absent. Writing follows the settings file's discipline (conditional on the
// version read, reapplied over a concurrent change, other keys kept, an unreadable file never
// written over), and changes only the fields asked for: keys this version does not know stay.

export const CUSTOM_THEME_LIMITS = {
  themes: 50,
  /** Characters of a name, after cleaning. */
  nameLength: 40,
  overrides: 64,
} as const

export type ThemeScheme = 'light' | 'dark'
export const FONT_ROLES = ['interface', 'titles', 'text'] as const
export type FontRole = (typeof FONT_ROLES)[number]

/** Font ids for each role; null: the app's default for that role. */
export type ThemeFonts = Record<FontRole, string | null>

export interface CustomTheme {
  id: string
  name: string
  scheme: ThemeScheme
  /** Background ("paper") colour, '#rrggbb'. */
  paper: string
  /** Accent colour, '#rrggbb'. */
  accent: string
  fonts: ThemeFonts
  /** Derived tokens the person set by hand, by token name ('sheet', 'muted'…); {} when none. */
  overrides: Record<string, string>
}

export interface CustomThemeInput {
  name: string
  scheme: ThemeScheme
  paper: string
  accent: string
  fonts?: Partial<ThemeFonts>
  overrides?: Record<string, string>
}

/**
 * A change to a theme: each field given replaces it; `fonts` changes only the roles given (null:
 * back to the default); `overrides` replaces them all ({} or null: none).
 */
export interface CustomThemePatch {
  scheme?: ThemeScheme
  paper?: string
  accent?: string
  fonts?: Partial<ThemeFonts>
  overrides?: Record<string, string> | null
}

export type CustomThemeErrorCode =
  /** A value that is not one: a name, a colour, a scheme, a font id or an override. */
  | 'invalid'
  /** Another created theme already has that name. */
  | 'duplicate'
  /** No created theme has that id (removed meanwhile elsewhere). */
  | 'not-found'
  /** As many themes as there may be. */
  | 'full'
  /** The settings file is not JSON; writing would replace what is in it. */
  | 'unreadable'

export class CustomThemeError extends Error {
  readonly code: CustomThemeErrorCode
  constructor(code: CustomThemeErrorCode) {
    super(`created themes: ${code}`)
    this.name = 'CustomThemeError'
    this.code = code
  }
}

export function isCustomThemeError(
  error: unknown,
  code?: CustomThemeErrorCode,
): error is CustomThemeError {
  return error instanceof CustomThemeError && (code === undefined || error.code === code)
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu
const THEME_ID = /^[0-9A-Za-z_-]{1,64}$/u
const FONT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const TOKEN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u

/** A colour as stored, lowercase '#rrggbb', from '#rgb' or '#rrggbb'; null for anything else. */
export function parseHexColor(value: unknown): string | null {
  if (typeof value !== 'string' || !HEX.test(value)) return null
  const hex = value.slice(1).toLowerCase()
  return `#${hex.length === 3 ? hex.replace(/./gu, (digit) => digit + digit) : hex}`
}

function cleanName(value: unknown): string | null {
  if (typeof value !== 'string' || /\p{Cc}/u.test(value)) return null
  const name = value.normalize('NFC').replace(/\s+/gu, ' ').trim()
  return name === '' || Array.from(name).length > CUSTOM_THEME_LIMITS.nameLength ? null : name
}

const nameKey = (name: string) => name.toLocaleLowerCase('pt-BR')

function isFontId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && FONT_ID.test(value)
}

function isScheme(value: unknown): value is ThemeScheme {
  return value === 'light' || value === 'dark'
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function own(object: JsonObject, key: string): unknown {
  return Object.hasOwn(object, key) ? object[key] : undefined
}

function fontsOf(value: unknown): ThemeFonts {
  const fonts = isObject(value) ? value : {}
  const result = { interface: null, titles: null, text: null } as ThemeFonts
  for (const role of FONT_ROLES) {
    const font = own(fonts, role)
    if (isFontId(font)) result[role] = font
  }
  return result
}

function overridesOf(value: unknown): Record<string, string> {
  const result: Record<string, string> = {}
  if (!isObject(value)) return result
  for (const [token, color] of Object.entries(value)) {
    const hex = parseHexColor(color)
    if (!TOKEN.test(token) || token.length > 48 || hex === null) continue
    if (Object.keys(result).length >= CUSTOM_THEME_LIMITS.overrides) break
    result[token] = hex
  }
  return result
}

function themeOf(entry: unknown): CustomTheme | null {
  if (!isObject(entry)) return null
  const id = own(entry, 'id')
  const name = cleanName(own(entry, 'name'))
  const scheme = own(entry, 'scheme')
  const paper = parseHexColor(own(entry, 'paper'))
  const accent = parseHexColor(own(entry, 'accent'))
  if (typeof id !== 'string' || !THEME_ID.test(id) || name === null || !isScheme(scheme)) {
    return null
  }
  if (paper === null || accent === null) return null
  return {
    id,
    name,
    scheme,
    paper,
    accent,
    fonts: fontsOf(own(entry, 'fonts')),
    overrides: overridesOf(own(entry, 'overrides')),
  }
}

interface Parsed {
  themes: CustomTheme[]
  /** Every entry of the list as stored, in order, with the index of each valid theme. */
  entries: unknown[]
  at: Map<string, number>
}

function parse(file: JsonObject): Parsed {
  const value = sectionOf(file, 'themes')['items']
  const entries = Array.isArray(value) ? [...(value as unknown[])] : []
  const themes: CustomTheme[] = []
  const at = new Map<string, number>()
  entries.forEach((entry, index) => {
    const theme = themeOf(entry)
    if (theme === null || at.has(theme.id) || themes.length >= CUSTOM_THEME_LIMITS.themes) return
    at.set(theme.id, index)
    themes.push(theme)
  })
  return { themes, entries, at }
}

/** The created themes in a settings file, in the order they were created. */
export function customThemesOf(file: JsonObject): CustomTheme[] {
  return parse(file).themes
}

/**
 * The created themes of the vault; `absent` when there is no settings file (which may be gone only
 * for a moment, as a sync deletes and writes it again). Storage errors are passed on.
 */
export async function readCustomThemes(
  fs: VaultFS,
): Promise<{ themes: CustomTheme[]; unreadable: boolean; absent: boolean }> {
  const { file, unreadable, absent } = await readSettingsFile(fs)
  return { themes: customThemesOf(file), unreadable, absent }
}

function invalid(): never {
  throw new CustomThemeError('invalid')
}

function checkedName(name: string): string {
  return cleanName(name) ?? invalid()
}

function checkedColor(value: string): string {
  return parseHexColor(value) ?? invalid()
}

function checkedFonts(fonts: Partial<ThemeFonts>): Partial<ThemeFonts> {
  const result: Partial<ThemeFonts> = {}
  for (const role of FONT_ROLES) {
    const font = fonts[role]
    if (font === undefined) continue
    if (font !== null && !isFontId(font)) invalid()
    result[role] = font
  }
  return result
}

function checkedOverrides(overrides: Record<string, string>): Record<string, string> {
  const entries = Object.entries(overrides)
  if (entries.length > CUSTOM_THEME_LIMITS.overrides) invalid()
  const result: Record<string, string> = {}
  for (const [token, color] of entries) {
    if (!TOKEN.test(token) || token.length > 48) invalid()
    result[token] = checkedColor(color)
  }
  return result
}

function checkFree(themes: readonly CustomTheme[], name: string, except?: string): void {
  const key = nameKey(name)
  if (themes.some((theme) => theme.id !== except && nameKey(theme.name) === key)) {
    throw new CustomThemeError('duplicate')
  }
}

/** Writes the list `apply` makes of the parsed one (entries as stored, changed in place). */
function changeThemes<T>(
  fs: VaultFS,
  apply: (parsed: Parsed) => { entries: unknown[]; result: (themes: CustomTheme[]) => T },
): Promise<T> {
  return updateSettingsFile(fs, (file, unreadable) => {
    if (unreadable) throw new CustomThemeError('unreadable')
    const { entries, result } = apply(parse(file))
    const next = { ...file, themes: { ...sectionOf(file, 'themes'), items: entries } }
    return { next, result: result(customThemesOf(next)) }
  })
}

function indexOf(parsed: Parsed, id: string): number {
  const at = parsed.at.get(id)
  if (at === undefined) throw new CustomThemeError('not-found')
  return at
}

/** Adds a theme at the end of the list; returns it as stored, and the list. */
export async function addCustomTheme(
  fs: VaultFS,
  input: CustomThemeInput,
): Promise<{ theme: CustomTheme; themes: CustomTheme[] }> {
  const name = checkedName(input.name)
  if (!isScheme(input.scheme)) invalid()
  const stored = {
    id: ulid(),
    name,
    scheme: input.scheme,
    paper: checkedColor(input.paper),
    accent: checkedColor(input.accent),
    fonts: fontsOf(checkedFonts(input.fonts ?? {})),
    overrides: checkedOverrides(input.overrides ?? {}),
  }
  return changeThemes(fs, (parsed) => {
    checkFree(parsed.themes, name)
    if (parsed.themes.length >= CUSTOM_THEME_LIMITS.themes) throw new CustomThemeError('full')
    return {
      entries: [...parsed.entries, stored],
      result: (themes) => ({
        theme: themes.find((theme) => theme.id === stored.id) ?? invalid(),
        themes,
      }),
    }
  })
}

/** Changes the fields of a theme that `patch` gives (see CustomThemePatch); returns the list. */
export async function updateCustomTheme(
  fs: VaultFS,
  id: string,
  patch: CustomThemePatch,
): Promise<CustomTheme[]> {
  const fields: JsonObject = {}
  if (patch.scheme !== undefined) {
    if (!isScheme(patch.scheme)) invalid()
    fields['scheme'] = patch.scheme
  }
  if (patch.paper !== undefined) fields['paper'] = checkedColor(patch.paper)
  if (patch.accent !== undefined) fields['accent'] = checkedColor(patch.accent)
  const fonts = patch.fonts === undefined ? null : checkedFonts(patch.fonts)
  const overrides =
    patch.overrides === undefined ? undefined : checkedOverrides(patch.overrides ?? {})
  return changeThemes(fs, (parsed) => {
    const at = indexOf(parsed, id)
    const entry = parsed.entries[at] as JsonObject
    const next: JsonObject = { ...entry, ...fields }
    if (fonts !== null) {
      const stored = isObject(own(entry, 'fonts')) ? (entry['fonts'] as JsonObject) : {}
      // A role set to null goes back to the default: its key leaves the file.
      next['fonts'] = Object.fromEntries(
        Object.entries({ ...stored, ...fonts }).filter(
          ([role, font]) => !(font === null && Object.hasOwn(fonts, role)),
        ),
      )
    }
    if (overrides !== undefined) next['overrides'] = overrides
    return {
      entries: parsed.entries.map((item, index) => (index === at ? next : item)),
      result: (themes) => themes,
    }
  })
}

/** Renames a theme (its id stays); returns the list. */
export async function renameCustomTheme(
  fs: VaultFS,
  id: string,
  name: string,
): Promise<CustomTheme[]> {
  const clean = checkedName(name)
  return changeThemes(fs, (parsed) => {
    const at = indexOf(parsed, id)
    checkFree(parsed.themes, clean, id)
    return {
      entries: parsed.entries.map((item, index) =>
        index === at ? { ...(item as JsonObject), name: clean } : item,
      ),
      result: (themes) => themes,
    }
  })
}

/**
 * Removes a theme; returns the list. A device whose active theme it was falls back to its default
 * theme (the interface's concern).
 */
export async function removeCustomTheme(fs: VaultFS, id: string): Promise<CustomTheme[]> {
  return changeThemes(fs, (parsed) => {
    const at = indexOf(parsed, id)
    return {
      entries: parsed.entries.filter((_, index) => index !== at),
      result: (themes) => themes,
    }
  })
}
