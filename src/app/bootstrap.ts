import type { Platform } from '@/platform/types'
import { createSession } from '@/session'
import { isApplePlatform } from './commands/shortcuts'
import { downloadFile } from './download'
import { loadDevicePreferences } from './preferences'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument } from './theme/ThemeContext'
import { createThemeController } from './theme/theme'
import type { AppProps } from './App'

/** Everything the app needs before its first render: device preferences, theme, the vault session. */
export async function bootstrap(platform: Platform): Promise<AppProps> {
  const systemQuery = matchMedia('(prefers-color-scheme: dark)')
  // Follow the system until the saved preference is read, so the first paint is close to right.
  applyThemeToDocument(systemQuery.matches ? 'dark' : 'light')
  const preferences = await loadDevicePreferences(platform.local)
  const theme = createThemeController(
    { local: platform.local, systemQuery, apply: applyThemeToDocument },
    preferences.theme,
  )
  const session = createSession(platform, { save: downloadFile })
  void session.open()
  return {
    platform,
    session,
    theme,
    sidebar: createSidebarState(platform.local, preferences.sidebarCollapsed),
    apple: isApplePlatform(navigator),
  }
}
