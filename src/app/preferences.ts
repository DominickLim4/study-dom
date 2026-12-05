import { DEFAULT_ATTENTION, type AttentionPrefs } from '@/features/attention/prefs'
import { DEFAULT_READING, type ReadingPrefs } from '@/features/settings/reading'
import type { LocalStore } from '@/platform/types'
import { loadAttentionPrefs } from './attention-state'
import { loadMusicEnabled } from './music-enabled'
import { DEFAULT_NOTE_FACES, loadNoteFaces, type NoteFaces } from './note-faces'
import { loadReadingPrefs } from './reading-state'
import { loadNavMode, type NavMode } from './shell/nav-mode'
import { loadSidebarCollapsed } from './shell/sidebar-state'
import {
  DEFAULT_THEME_SETTING,
  loadCustomThemeCache,
  loadThemeSetting,
  type CustomThemeEntry,
  type ThemeSetting,
} from './theme/theme'

export interface DevicePreferences {
  theme: ThemeSetting
  /** The created themes the setting names, derived, to open in one before the vault is read. */
  customThemes: CustomThemeEntry[]
  sidebarCollapsed: boolean
  /** The menu bar across the top (the default), or the sidebar. */
  navMode: NavMode
  /** The music player, off unless turned on on this device. */
  musicEnabled: boolean
  /** The faces of notes that do not pick their own, and of the greeting. */
  noteFaces: NoteFaces
  /** The attention mode: its button, whether it is on, and its parts. */
  attention: AttentionPrefs
  /** Leitura e visão: text size, spacing, measure, motion, contrast, targets, celebrations. */
  reading: ReadingPrefs
}

export const DEFAULT_PREFERENCES: DevicePreferences = {
  theme: DEFAULT_THEME_SETTING,
  customThemes: [],
  sidebarCollapsed: false,
  navMode: 'menubar',
  musicEnabled: false,
  noteFaces: DEFAULT_NOTE_FACES,
  attention: DEFAULT_ATTENTION,
  reading: DEFAULT_READING,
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
    loadCustomThemeCache(local),
    loadSidebarCollapsed(local),
    loadNavMode(local),
    loadMusicEnabled(local),
    loadNoteFaces(local),
    loadAttentionPrefs(local),
    loadReadingPrefs(local),
  ]).then(
    ([
      theme,
      customThemes,
      sidebarCollapsed,
      navMode,
      musicEnabled,
      noteFaces,
      attention,
      reading,
    ]) => ({
      theme,
      customThemes,
      sidebarCollapsed,
      navMode,
      musicEnabled,
      noteFaces,
      attention,
      reading,
    }),
  )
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
