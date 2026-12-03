import { DEFAULT_ATTENTION, type AttentionPrefs } from '@/features/attention/prefs'
import type { LocalStore } from '@/platform/types'
import { loadAttentionPrefs } from './attention-state'
import { loadMusicEnabled } from './music-enabled'
import { DEFAULT_NOTE_FACES, loadNoteFaces, type NoteFaces } from './note-faces'
import { loadNavMode, type NavMode } from './shell/nav-mode'
import { loadSidebarCollapsed } from './shell/sidebar-state'
import { DEFAULT_THEME_SETTING, loadThemeSetting, type ThemeSetting } from './theme/theme'

export interface DevicePreferences {
  theme: ThemeSetting
  sidebarCollapsed: boolean
  /** The sidebar, or the menu bar across the top. */
  navMode: NavMode
  /** The music player, off unless turned on on this device. */
  musicEnabled: boolean
  /** The faces of notes that do not pick their own, and of the greeting. */
  noteFaces: NoteFaces
  /** The attention mode: its button, whether it is on, and its parts. */
  attention: AttentionPrefs
}

export const DEFAULT_PREFERENCES: DevicePreferences = {
  theme: DEFAULT_THEME_SETTING,
  sidebarCollapsed: false,
  navMode: 'sidebar',
  musicEnabled: false,
  noteFaces: DEFAULT_NOTE_FACES,
  attention: DEFAULT_ATTENTION,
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
    loadNavMode(local),
    loadMusicEnabled(local),
    loadNoteFaces(local),
    loadAttentionPrefs(local),
  ]).then(([theme, sidebarCollapsed, navMode, musicEnabled, noteFaces, attention]) => ({
    theme,
    sidebarCollapsed,
    navMode,
    musicEnabled,
    noteFaces,
    attention,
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
