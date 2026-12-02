import type { LocalStore } from '@/platform/types'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_KEY = 'theme'
export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark']

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (preference === 'system') return systemDark ? 'dark' : 'light'
  return preference
}

/** "Toggle theme" always lands on an explicit choice: the opposite of what is on screen. */
export function toggledPreference(resolved: ResolvedTheme): ThemePreference {
  return resolved === 'dark' ? 'light' : 'dark'
}

export interface ThemeSnapshot {
  preference: ThemePreference
  resolved: ResolvedTheme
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
  /** Puts the resolved theme on the document. */
  apply: (theme: ResolvedTheme) => void
}

export interface ThemeController {
  getSnapshot: () => ThemeSnapshot
  subscribe: (listener: () => void) => () => void
  /**
   * Saves on the device, then applies: what the screen shows is what a reload brings back. A
   * failed save still applies, for this session. Overlapping calls end at the last one.
   */
  setPreference: (preference: ThemePreference) => Promise<void>
  toggle: () => Promise<void>
  dispose: () => void
}

export async function loadThemePreference(local: LocalStore): Promise<ThemePreference> {
  try {
    const stored = await local.get<unknown>(THEME_KEY)
    return isThemePreference(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

export function createThemeController(
  environment: ThemeEnvironment,
  initial: ThemePreference,
): ThemeController {
  const listeners = new Set<() => void>()
  const systemDark = () => environment.systemQuery?.matches ?? false
  let snapshot: ThemeSnapshot = {
    preference: initial,
    resolved: resolveTheme(initial, systemDark()),
  }
  environment.apply(snapshot.resolved)

  function set(preference: ThemePreference): void {
    const resolved = resolveTheme(preference, systemDark())
    if (preference === snapshot.preference && resolved === snapshot.resolved) return
    if (resolved !== snapshot.resolved) environment.apply(resolved)
    snapshot = { preference, resolved }
    for (const listener of [...listeners]) listener()
  }

  const onSystemChange = () => {
    set(snapshot.preference)
  }
  environment.systemQuery?.addEventListener('change', onSystemChange)

  /** The preference asked for last; it differs from the snapshot while its save is in flight. */
  let wanted = initial

  async function setPreference(preference: ThemePreference): Promise<void> {
    wanted = preference
    await environment.local.set(THEME_KEY, preference).catch(() => undefined)
    if (wanted === preference) set(preference)
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setPreference,
    toggle: () => setPreference(toggledPreference(resolveTheme(wanted, systemDark()))),
    dispose() {
      environment.systemQuery?.removeEventListener('change', onSystemChange)
      listeners.clear()
    },
  }
}
