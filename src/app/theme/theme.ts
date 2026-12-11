import type { LocalStore } from '@/platform/types'
import { faceFor, type FaceId } from '@/ui/faces'
import {
  DEFAULT_THEME_FOR,
  isThemeId,
  themeInfo,
  type ColorScheme,
  type ThemeId,
} from '@/ui/themes'

/** A theme the person created, as the page knows it: 'custom-' and its id in the vault. */
export type CustomThemeKey = `custom-${string}`
/** A built-in theme, or a created one. */
export type ThemeKey = ThemeId | CustomThemeKey

/** One theme, always; or 'system', which follows the operating system's light or dark setting. */
export type ThemeChoice = 'system' | ThemeKey

/**
 * What is stored on the device: the choice, and which light and which dark theme 'system' maps
 * to. The pair is also what "Alternar tema" switches between.
 */
export interface ThemeSetting {
  choice: ThemeChoice
  light: ThemeKey
  dark: ThemeKey
}

/** The faces a created theme sets; null: the app's (or the device's) own for that role. */
export interface ThemeFaces {
  interface: FaceId | null
  titles: FaceId | null
  text: FaceId | null
}

export const NO_THEME_FACES: ThemeFaces = { interface: null, titles: null, text: null }

/**
 * A created theme, ready to show: its colours already derived into a stylesheet (src/ui/palette.ts)
 * so showing it needs no maths, which is also what the device keeps to open in it from the first
 * frame, before the vault (where created themes live) has been read.
 */
export interface CustomThemeEntry {
  key: CustomThemeKey
  /** Its id in the vault's settings. */
  id: string
  name: string
  scheme: ColorScheme
  /** --frame, for the browser's own chrome. */
  frame: string
  /** Its tokens on [data-theme='<key>'], and its Contraste reforçado overrides. */
  css: string
  fonts: ThemeFaces
}

/** What applying a theme needs beyond its key. */
export interface ThemeLook {
  scheme: ColorScheme
  frame: string
  fonts: ThemeFaces
}

export const THEME_KEY = 'theme'
/** The created themes this device's setting names, derived; see CustomThemeEntry. */
export const CUSTOM_THEMES_KEY = 'theme-custom'

/** A device that never chose opens in the light theme (since 0.20); 'system' is a choice away. */
export const DEFAULT_THEME_SETTING: ThemeSetting = {
  choice: DEFAULT_THEME_FOR.light,
  light: DEFAULT_THEME_FOR.light,
  dark: DEFAULT_THEME_FOR.dark,
}

const CUSTOM_KEY = /^custom-[0-9A-Za-z_-]{1,64}$/u

export function customThemeKey(id: string): CustomThemeKey {
  return `custom-${id}`
}

export function isCustomThemeKey(value: unknown): value is CustomThemeKey {
  return typeof value === 'string' && CUSTOM_KEY.test(value)
}

export function isThemeKey(value: unknown): value is ThemeKey {
  return isThemeId(value) || isCustomThemeKey(value)
}

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'system' || isThemeKey(value)
}

/** The created themes known on this page, by key. */
export type ThemeCatalog = ReadonlyMap<CustomThemeKey, CustomThemeEntry>

const EMPTY_CATALOG: ThemeCatalog = new Map()

const LIGHT_LOOK: ThemeLook = {
  scheme: 'light',
  frame: themeInfo('light').frame,
  fonts: NO_THEME_FACES,
}

/** A theme's scheme, frame and faces; null for a created theme this page does not know. */
export function lookOf(key: ThemeKey, catalog: ThemeCatalog = EMPTY_CATALOG): ThemeLook | null {
  if (isThemeId(key)) {
    const info = themeInfo(key)
    return { scheme: info.scheme, frame: info.frame, fonts: NO_THEME_FACES }
  }
  const entry = catalog.get(key)
  return entry === undefined
    ? null
    : { scheme: entry.scheme, frame: entry.frame, fonts: entry.fonts }
}

/**
 * The built-in theme for what is shown: the theme itself when it is one, else (a created theme)
 * the built-in theme of its scheme. What leaves the app (an exported site) takes this one.
 */
export function builtInThemeOf(theme: ThemeKey, scheme: ColorScheme): ThemeId {
  return isThemeId(theme) ? theme : DEFAULT_THEME_FOR[scheme]
}

function halfOf(value: unknown, scheme: ColorScheme): ThemeKey {
  if (isCustomThemeKey(value)) return value
  return isThemeId(value) && themeInfo(value).scheme === scheme ? value : DEFAULT_THEME_FOR[scheme]
}

/**
 * The pair a device had when it stored only its choice (before there were six themes): Papel and
 * Grafite. The default pair moved on since (DEFAULT_THEME_FOR); a device that chose keeps its own.
 */
const LEGACY_PAIR = { light: 'light', dark: 'dark' } as const satisfies Omit<ThemeSetting, 'choice'>

/**
 * Reads a stored setting. Before there were six themes the app stored just 'system', 'light' or
 * 'dark'; those still mean what they meant, with the pair they had. Anything unreadable falls back
 * to the default, the light theme. A created theme is kept by key; whether this page knows it is
 * decided when showing.
 */
export function parseThemeSetting(stored: unknown): ThemeSetting {
  if (isThemeChoice(stored)) return { ...LEGACY_PAIR, choice: stored }
  if (typeof stored !== 'object' || stored === null) return DEFAULT_THEME_SETTING
  const record = stored as Record<string, unknown>
  return {
    choice: isThemeChoice(record['choice']) ? record['choice'] : DEFAULT_THEME_SETTING.choice,
    light: halfOf(record['light'], 'light'),
    dark: halfOf(record['dark'], 'dark'),
  }
}

/**
 * The theme on screen. A created theme this page does not know (removed, or not in this vault)
 * gives way: a chosen one to the light theme, a half of the system's pair to the default of its
 * scheme.
 */
export function resolveTheme(
  setting: ThemeSetting,
  systemDark: boolean,
  catalog: ThemeCatalog = EMPTY_CATALOG,
): ThemeKey {
  const scheme: ColorScheme = systemDark ? 'dark' : 'light'
  const wanted = setting.choice === 'system' ? setting[scheme] : setting.choice
  if (lookOf(wanted, catalog) !== null) return wanted
  return setting.choice === 'system' ? DEFAULT_THEME_FOR[scheme] : DEFAULT_THEME_SETTING.light
}

function schemeOf(key: ThemeKey, catalog: ThemeCatalog): ColorScheme {
  return lookOf(key, catalog)?.scheme ?? 'light'
}

/** "Alternar tema" lands on an explicit choice: the other half of the light/dark pair. */
export function toggledSetting(
  setting: ThemeSetting,
  systemDark: boolean,
  catalog: ThemeCatalog = EMPTY_CATALOG,
): ThemeSetting {
  const onScreen = schemeOf(resolveTheme(setting, systemDark, catalog), catalog)
  return { ...setting, choice: onScreen === 'dark' ? setting.light : setting.dark }
}

/**
 * A theme picked by name becomes the light or dark half of the pair as well, so toggling away and
 * back returns to it and 'system' later uses it.
 */
export function chosenSetting(
  setting: ThemeSetting,
  choice: ThemeChoice,
  catalog: ThemeCatalog = EMPTY_CATALOG,
): ThemeSetting {
  if (choice === 'system') return { ...setting, choice }
  const look = lookOf(choice, catalog)
  if (look === null) return { ...setting, choice }
  return { ...setting, choice, [look.scheme]: choice }
}

/** The setting with every created theme the catalog lacks replaced by its default. */
export function settingWithin(setting: ThemeSetting, catalog: ThemeCatalog): ThemeSetting {
  const known = (key: ThemeKey) => lookOf(key, catalog) !== null
  return {
    choice:
      setting.choice === 'system' || known(setting.choice)
        ? setting.choice
        : DEFAULT_THEME_SETTING.light,
    light: known(setting.light) ? setting.light : DEFAULT_THEME_FOR.light,
    dark: known(setting.dark) ? setting.dark : DEFAULT_THEME_FOR.dark,
  }
}

export interface ThemeSnapshot {
  setting: ThemeSetting
  /** The theme on screen. */
  theme: ThemeKey
  /** Its scheme, for what only knows light and dark (the drawing canvas). */
  resolved: ColorScheme
  /** What the operating system prefers right now. */
  systemDark: boolean
  /** The created themes this page knows, in the order they were created. */
  custom: readonly CustomThemeEntry[]
}

/** The bits of a MediaQueryList the controller uses, so tests can drive it. */
export interface SystemThemeQuery {
  readonly matches: boolean
  addEventListener(type: 'change', listener: () => void): void
  removeEventListener(type: 'change', listener: () => void): void
}

export interface ThemeEnvironment {
  local: LocalStore
  /** `(prefers-color-scheme: dark)`; null where the platform cannot tell. */
  systemQuery: SystemThemeQuery | null
  /** Puts the theme on the document. */
  apply: (theme: ThemeKey, look: ThemeLook) => void
  /** Puts the created themes' stylesheets on the page (all of them, replacing the last). */
  install?: (css: string) => void
}

export interface ThemeController {
  getSnapshot: () => ThemeSnapshot
  subscribe: (listener: () => void) => () => void
  /**
   * Saves on the device, then applies: what the screen shows is what a reload brings back. A
   * failed save still applies, for this session. Overlapping calls end at the last one.
   */
  setSetting: (setting: ThemeSetting) => Promise<void>
  /** Picks a theme, or 'system', keeping the light/dark pair. */
  choose: (choice: ThemeChoice) => Promise<void>
  toggle: () => Promise<void>
  /**
   * The created themes. `complete`: this is every one there is (the vault's list was read), so a
   * theme of the setting that is not among them is gone, and the setting falls back to the
   * defaults on this device. Otherwise these are added to (or replace) the ones known.
   * `fallBack` 'session' (the vault's settings file is absent, perhaps only for a moment): a theme
   * that is not among them gives way on screen, but the device keeps its setting, so the theme
   * comes back when the file does.
   */
  setCustomThemes: (
    entries: readonly CustomThemeEntry[],
    complete: boolean,
    fallBack?: 'remember' | 'session',
  ) => void
  dispose: () => void
}

/** The faces of a stored entry, each kept only if this version may use it for its role. */
function facesOf(value: unknown): ThemeFaces {
  const record =
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return {
    interface: faceFor('interface', record['interface']),
    titles: faceFor('title', record['titles']),
    text: faceFor('text', record['text']),
  }
}

const HEX = /^#[0-9a-f]{6}$/u
/** What a derived stylesheet is made of: its selector, token names, colours, shadows, filters. */
const CSS = /^[[\]a-zA-Z0-9_\-='{}:;#%(). ,/]*$/u

/** A cached entry as stored, or null when it is not one (it is then dropped). */
export function parseCustomThemeEntry(value: unknown): CustomThemeEntry | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const { key, id, name, scheme, frame, css } = record
  if (!isCustomThemeKey(key) || key !== customThemeKey(String(id))) return null
  if (typeof name !== 'string' || name.length === 0 || name.length > 80) return null
  if (scheme !== 'light' && scheme !== 'dark') return null
  if (typeof frame !== 'string' || !HEX.test(frame)) return null
  if (typeof css !== 'string' || css.length > 20_000 || !CSS.test(css)) return null
  if (!css.startsWith(`[data-theme='${key}']{`)) return null
  return { key, id: String(id), name, scheme, frame, css, fonts: facesOf(record['fonts']) }
}

export async function loadThemeSetting(local: LocalStore): Promise<ThemeSetting> {
  try {
    return parseThemeSetting(await local.get<unknown>(THEME_KEY))
  } catch {
    return DEFAULT_THEME_SETTING
  }
}

/** The created themes kept on this device for its setting; none when unreadable. */
export async function loadCustomThemeCache(local: LocalStore): Promise<CustomThemeEntry[]> {
  try {
    const stored = await local.get<unknown>(CUSTOM_THEMES_KEY)
    if (!Array.isArray(stored)) return []
    return stored.flatMap((item) => parseCustomThemeEntry(item) ?? [])
  } catch {
    return []
  }
}

function sameSetting(a: ThemeSetting, b: ThemeSetting): boolean {
  return a.choice === b.choice && a.light === b.light && a.dark === b.dark
}

function sameLook(a: ThemeLook, b: ThemeLook): boolean {
  return (
    a.scheme === b.scheme &&
    a.frame === b.frame &&
    a.fonts.interface === b.fonts.interface &&
    a.fonts.titles === b.fonts.titles &&
    a.fonts.text === b.fonts.text
  )
}

export function createThemeController(
  environment: ThemeEnvironment,
  initial: ThemeSetting,
  cached: readonly CustomThemeEntry[] = [],
): ThemeController {
  const listeners = new Set<() => void>()
  const systemDark = () => environment.systemQuery?.matches ?? false
  let catalog = new Map<CustomThemeKey, CustomThemeEntry>(cached.map((entry) => [entry.key, entry]))
  let installed = ''
  function install(): void {
    const css = [...catalog.values()].map((entry) => entry.css).join('\n')
    if (css === installed) return
    installed = css
    environment.install?.(css)
  }

  function snapshotOf(setting: ThemeSetting): ThemeSnapshot {
    const dark = systemDark()
    const theme = resolveTheme(setting, dark, catalog)
    return {
      setting,
      theme,
      resolved: schemeOf(theme, catalog),
      systemDark: dark,
      custom: [...catalog.values()],
    }
  }
  install()
  let snapshot = snapshotOf(initial)
  let look = lookOf(snapshot.theme, catalog) ?? LIGHT_LOOK
  environment.apply(snapshot.theme, look)

  /** The device keeps the created themes its setting names, so it can open in one. */
  let cachedJson = JSON.stringify(cached)
  function keepCache(setting: ThemeSetting): void {
    const named = new Set([setting.choice, setting.light, setting.dark])
    const entries = [...catalog.values()].filter((entry) => named.has(entry.key))
    const json = JSON.stringify(entries)
    if (json === cachedJson) return
    cachedJson = json
    void environment.local.set(CUSTOM_THEMES_KEY, entries).catch(() => undefined)
  }

  function set(setting: ThemeSetting, force = false): void {
    const next = snapshotOf(setting)
    const nextLook = lookOf(next.theme, catalog) ?? look
    const changedLook = next.theme !== snapshot.theme || !sameLook(nextLook, look)
    if (
      !force &&
      !changedLook &&
      sameSetting(next.setting, snapshot.setting) &&
      next.systemDark === snapshot.systemDark
    ) {
      return
    }
    if (changedLook) environment.apply(next.theme, nextLook)
    look = nextLook
    snapshot = next
    keepCache(setting)
    for (const listener of [...listeners]) listener()
  }

  const onSystemChange = () => {
    set(snapshot.setting)
  }
  environment.systemQuery?.addEventListener('change', onSystemChange)

  /** The setting asked for last; it differs from the snapshot while its save is in flight. */
  let wanted = initial

  async function setSetting(setting: ThemeSetting): Promise<void> {
    wanted = setting
    await environment.local.set(THEME_KEY, setting).catch(() => undefined)
    if (wanted === setting) set(setting)
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setSetting,
    choose: (choice) => setSetting(chosenSetting(wanted, choice, catalog)),
    toggle: () => setSetting(toggledSetting(wanted, systemDark(), catalog)),
    setCustomThemes(entries, complete, fallBack = 'remember') {
      catalog = complete
        ? new Map(entries.map((entry) => [entry.key, entry]))
        : new Map([...catalog, ...entries.map((entry) => [entry.key, entry] as const)])
      install()
      if (complete) {
        // A created theme removed (here or on another device), or not in this vault: the
        // setting falls back, and the device remembers that it did.
        const within = settingWithin(wanted, catalog)
        if (!sameSetting(within, wanted)) {
          if (fallBack === 'session') {
            // Shown as the light theme (resolveTheme); the setting is kept. The device lets go of
            // its copy of the theme, so a reload in a vault without it does not flash it.
            set(snapshot.setting, true)
            return
          }
          set(within, true)
          void setSetting(within)
          return
        }
      }
      set(snapshot.setting, true)
    },
    dispose() {
      environment.systemQuery?.removeEventListener('change', onSystemChange)
      listeners.clear()
    },
  }
}
