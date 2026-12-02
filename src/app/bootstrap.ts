import type { Platform } from '@/platform/types'
import { createSession, type SessionOptions } from '@/session'
import { isApplePlatform } from './commands/shortcuts'
import { downloadFile } from './download'
import { createMusicEnabledState } from './music-enabled'
import { loadDevicePreferences } from './preferences'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { createThemeController } from './theme/theme'
import type { AppProps } from './App'

export interface BootstrapOptions {
  /** Makes the index of an opened vault: a worker on the web, in-process on a memory vault. */
  createIndex?: SessionOptions['createIndex']
}

/** Everything the app needs before its first render: device preferences, theme, the vault session. */
export async function bootstrap(
  platform: Platform,
  options: BootstrapOptions = {},
): Promise<AppProps> {
  const systemQuery = matchMedia('(prefers-color-scheme: dark)')
  // Follow the system until the saved preference is read, so the first paint is close to right.
  applyThemeToDocument(systemQuery.matches ? 'dark' : 'light')
  const preferences = await loadDevicePreferences(platform.local)
  const theme = createThemeController(
    { local: platform.local, systemQuery, apply: applyThemeToDocument },
    preferences.theme,
  )
  const session = createSession(platform, {
    save: downloadFile,
    ...(options.createIndex === undefined ? {} : { createIndex: options.createIndex }),
  })
  void session.open()
  return {
    platform,
    session,
    theme,
    sidebar: createSidebarState(platform.local, preferences.sidebarCollapsed),
    music: createMusicEnabledState(platform.local, preferences.musicEnabled),
    apple: isApplePlatform(navigator),
  }
}
