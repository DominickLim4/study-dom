import type { LocalStore } from '@/platform/types'
import {
  DEFAULT_THEME_FOR,
  isThemeId,
  themeInfo,
  type ColorScheme,
  type ThemeId,
} from '@/ui/themes'

/** One theme, always; or 'system', which follows the operating system's light or dark setting. */
export type ThemeChoice = 'system' | ThemeId

/**
 * What is stored on the device: the choice, and which light and which dark theme 'system' maps
 * to. The pair is also what "Alternar tema" switches between.
 */
export interface ThemeSetting {
  choice: ThemeChoice
  light: ThemeId
  dark: ThemeId
}

export const THEME_KEY = 'theme'

/** A device that never chose opens in the light theme (since 0.20); 'system' is a choice away. */
export const DEFAULT_THEME_SETTING: ThemeSetting = {
  choice: DEFAULT_THEME_FOR.light,
  light: DEFAULT_THEME_FOR.light,
  dark: DEFAULT_THEME_FOR.dark,
}

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'system' || isThemeId(value)
}

function themeOfScheme(value: unknown, scheme: ColorScheme): ThemeId {
  return isThemeId(value) && themeInfo(value).scheme === scheme ? value : DEFAULT_THEME_FOR[scheme]
}

/**
 * Reads a stored setting. Before there were six themes the app stored just 'system', 'light' or
 * 'dark'; those still mean what they meant. Anything unreadable falls back to the default, the light theme.
 */
export function parseThemeSetting(stored: unknown): ThemeSetting {
  if (isThemeChoice(stored)) return { ...DEFAULT_THEME_SETTING, choice: stored }
  if (typeof stored !== 'object' || stored === null) return DEFAULT_THEME_SETTING
  const record = stored as Record<string, unknown>
  return {
    choice: isThemeChoice(record['choice']) ? record['choice'] : DEFAULT_THEME_SETTING.choice,
    light: themeOfScheme(record['light'], 'light'),
    dark: themeOfScheme(record['dark'], 'dark'),
  }
}

export function resolveTheme(setting: ThemeSetting, systemDark: boolean): ThemeId {
  if (setting.choice !== 'system') return setting.choice
  return systemDark ? setting.dark : setting.light
}

/** "Alternar tema" lands on an explicit choice: the other half of the light/dark pair. */
export function toggledSetting(setting: ThemeSetting, systemDark: boolean): ThemeSetting {
  const onScreen = themeInfo(resolveTheme(setting, systemDark)).scheme
  return { ...setting, choice: onScreen === 'dark' ? setting.light : setting.dark }
}

/**
 * A theme picked by name becomes the light or dark half of the pair as well, so toggling away and
 * back returns to it and 'system' later uses it.
 */
export function chosenSetting(setting: ThemeSetting, choice: ThemeChoice): ThemeSetting {
  if (choice === 'system') return { ...setting, choice }
  return { ...setting, choice, [themeInfo(choice).scheme]: choice }
}

export interface ThemeSnapshot {
  setting: ThemeSetting
  /** The theme on screen. */
  theme: ThemeId
  /** Its scheme, for what only knows light and dark (the drawing canvas). */
  resolved: ColorScheme
  /** What the operating system prefers right now. */
  systemDark: boolean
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
  apply: (theme: ThemeId) => void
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
  dispose: () => void
}

export async function loadThemeSetting(local: LocalStore): Promise<ThemeSetting> {
  try {
    return parseThemeSetting(await local.get<unknown>(THEME_KEY))
  } catch {
    return DEFAULT_THEME_SETTING
  }
}

function sameSetting(a: ThemeSetting, b: ThemeSetting): boolean {
  return a.choice === b.choice && a.light === b.light && a.dark === b.dark
}

export function createThemeController(
  environment: ThemeEnvironment,
  initial: ThemeSetting,
): ThemeController {
  const listeners = new Set<() => void>()
  const systemDark = () => environment.systemQuery?.matches ?? false
  function snapshotOf(setting: ThemeSetting): ThemeSnapshot {
    const dark = systemDark()
    const theme = resolveTheme(setting, dark)
    return { setting, theme, resolved: themeInfo(theme).scheme, systemDark: dark }
  }
  let snapshot = snapshotOf(initial)
  environment.apply(snapshot.theme)

  function set(setting: ThemeSetting): void {
    const next = snapshotOf(setting)
    if (
      sameSetting(next.setting, snapshot.setting) &&
      next.theme === snapshot.theme &&
      next.systemDark === snapshot.systemDark
    ) {
      return
    }
    if (next.theme !== snapshot.theme) environment.apply(next.theme)
    snapshot = next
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
    choose: (choice) => setSetting(chosenSetting(wanted, choice)),
    toggle: () => setSetting(toggledSetting(wanted, systemDark())),
    dispose() {
      environment.systemQuery?.removeEventListener('change', onSystemChange)
      listeners.clear()
    },
  }
}
