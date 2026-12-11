import type { Platform } from '@/platform/types'
import { createFolderBackup, createSession, type SessionOptions } from '@/session'
import { isApplePlatform } from './commands/shortcuts'
import { downloadFile } from '@/ui/download'
import type { LoginReturn } from '@/features/music'
import { loadAttention } from './attention-loader'
import { createAttentionState } from './attention-state'
import { createAppMusicAccounts, startMusicAccounts } from './music-accounts'
import { createMusicEnabledState } from './music-enabled'
import { applyNoteFacesToDocument, createNoteFacesState } from './note-faces'
import { setOpeningShown } from './guides/guides'
import { loadOpening } from './opening/opening-state'
import { loadDevicePreferences } from './preferences'
import { createReadingState } from './reading-state'
import { loadMenuBar } from './shell/menubar-loader'
import { createNavModeState } from './shell/nav-mode'
import { createSidebarState } from './shell/sidebar-state'
import { applyThemeToDocument, installCustomThemeStyles } from './theme/ThemeContext'
import { DEFAULT_THEME_SETTING, createThemeController, lookOf, resolveTheme } from './theme/theme'
import type { AppProps } from './App'

export interface BootstrapOptions {
  /** Makes the index of an opened vault: a worker on the web, in-process on a memory vault. */
  createIndex?: SessionOptions['createIndex']
  /** A music provider's login return, taken out of the address before anything read it. */
  loginReturn?: LoginReturn | null
}

/** Everything the app needs before its first render: device preferences, theme, the vault session. */
export async function bootstrap(
  platform: Platform,
  options: BootstrapOptions = {},
): Promise<AppProps> {
  const systemQuery = matchMedia('(prefers-color-scheme: dark)')
  // The default (light) until the saved preference is read, so the first paint is close to right.
  const first = resolveTheme(DEFAULT_THEME_SETTING, systemQuery.matches)
  const firstLook = lookOf(first)
  if (firstLook !== null) applyThemeToDocument(first, firstLook)
  const [preferences, opening] = await Promise.all([
    loadDevicePreferences(platform.local),
    loadOpening(platform.local),
  ])
  // An opening still to play (a reload before it ended) covers the app from its first frame.
  if (opening) setOpeningShown(true)
  // A created theme opens from its derived stylesheet kept on the device (the vault, where created
  // themes live, is read later; CustomThemesSync then brings the list up to date).
  const theme = createThemeController(
    {
      local: platform.local,
      systemQuery,
      apply: applyThemeToDocument,
      install: installCustomThemeStyles,
    },
    preferences.theme,
    preferences.customThemes,
  )
  // Text size, spacing, motion and the rest go on <html> now, before the first render.
  const reading = createReadingState(
    platform.local,
    preferences.reading,
    matchMedia('(prefers-reduced-motion: reduce)'),
  )
  const noteFaces = createNoteFacesState(
    platform.local,
    preferences.noteFaces,
    applyNoteFacesToDocument,
  )
  const session = createSession(platform, {
    save: downloadFile,
    ...(options.createIndex === undefined ? {} : { createIndex: options.createIndex }),
  })
  void session.open()
  // Copies into the folder chosen in Configurações › Dados: a moment after the vault opens, then
  // every hour while the app is open.
  const folderBackup = createFolderBackup({
    folders: platform.backupFolders,
    local: platform.local,
    session,
  })
  folderBackup.start()
  const music = createMusicEnabledState(platform.local, preferences.musicEnabled)
  const musicAccounts = createAppMusicAccounts({
    local: platform.local,
    music,
    flush: () => session.flushPending(),
    desktop: platform.desktop,
  })
  void startMusicAccounts(musicAccounts, options.loginReturn ?? null)
  // The menu bar's code is apart from the first load; fetched now when it is the one shown.
  if (preferences.navMode === 'menubar') void loadMenuBar().catch(() => undefined)
  // So is the attention mode's, when its button is in the top bar.
  if (preferences.attention.shown) void loadAttention().catch(() => undefined)
  return {
    platform,
    session,
    folderBackup,
    theme,
    sidebar: createSidebarState(platform.local, preferences.sidebarCollapsed),
    navMode: createNavModeState(platform.local, preferences.navMode),
    attention: createAttentionState(platform.local, preferences.attention),
    reading,
    music,
    musicAccounts,
    noteFaces,
    apple: isApplePlatform(navigator),
  }
}
