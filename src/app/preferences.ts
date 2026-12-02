import type { LocalStore } from '@/platform/types'
import { loadSidebarCollapsed } from './shell/sidebar-state'
import { DEFAULT_THEME_SETTING, loadThemeSetting, type ThemeSetting } from './theme/theme'

export interface DevicePreferences {
  theme: ThemeSetting
  sidebarCollapsed: boolean
}

export const DEFAULT_PREFERENCES: DevicePreferences = {
  theme: DEFAULT_THEME_SETTING,
  sidebarCollapsed: false,
}

/**
 * Reads the device preferences before the first render, so the window opens in the chosen theme.
 * Device storage that does not answer in time is treated as empty rather than blocking the app.
 */
export async function loadDevicePreferences(
  local: LocalStore,
  timeoutMs = 400,
): Promise<DevicePreferences> {
  const loaded = Promise.all([loadThemeSetting(local), loadSidebarCollapsed(local)]).then(
    ([theme, sidebarCollapsed]) => ({ theme, sidebarCollapsed }),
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
