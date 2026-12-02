import type { LocalStore } from '@/platform/types'
import { loadMusicEnabled } from './music-enabled'
import { DEFAULT_NOTE_FACES, loadNoteFaces, type NoteFaces } from './note-faces'
import { loadSidebarCollapsed } from './shell/sidebar-state'
import { DEFAULT_THEME_SETTING, loadThemeSetting, type ThemeSetting } from './theme/theme'

export interface DevicePreferences {
  theme: ThemeSetting
  sidebarCollapsed: boolean
  /** The music player, off unless turned on on this device. */
  musicEnabled: boolean
  /** The faces of notes that do not pick their own, and of the greeting. */
  noteFaces: NoteFaces
}

export const DEFAULT_PREFERENCES: DevicePreferences = {
  theme: DEFAULT_THEME_SETTING,
  sidebarCollapsed: false,
  musicEnabled: false,
  noteFaces: DEFAULT_NOTE_FACES,
}

/**
 * Reads the device preferences before the first render, so the window opens in the chosen theme.
 * Device storage that does not answer in time is treated as empty rather than blocking the app.
 */
export async function loadDevicePreferences(
  local: LocalStore,
  timeoutMs = 400,
): Promise<DevicePreferences> {
  const loaded = Promise.all([
    loadThemeSetting(local),
    loadSidebarCollapsed(local),
    loadMusicEnabled(local),
    loadNoteFaces(local),
  ]).then(([theme, sidebarCollapsed, musicEnabled, noteFaces]) => ({
    theme,
    sidebarCollapsed,
    musicEnabled,
    noteFaces,
  }))
  let timer: ReturnType<typeof setTimeout> | undefined
  const fallback = new Promise<DevicePreferences>((resolve) => {
    timer = setTimeout(() => {
      resolve(DEFAULT_PREFERENCES)
    }, timeoutMs)
  })
  try {
    return await Promise.race([loaded, fallback])
  } finally {
    clearTimeout(timer)
  }
}
