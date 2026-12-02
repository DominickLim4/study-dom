export {
  MusicProvider,
  useMusic,
  type MusicController,
  type MusicProviderProps,
} from './MusicContext'
export { MusicDock } from './MusicDock'
export { MusicModule } from './MusicModule'
export {
  MusicLibrarySetting,
  MusicPlayerSetting,
  type MusicPlayerSettingProps,
} from './MusicSettings'
export { musicStrings } from './strings'
export { recognizeLink, type LinkRejection, type LinkResult } from './links'
export { embedUrl, PLAYER_ORIGINS } from './embed'
export {
  MusicAccountsProvider,
  useMusicAccounts,
  type MusicAccountsController,
  type MusicAccountsProviderProps,
} from './MusicAccountsContext'
export { MusicAccountSettings } from './MusicAccountSettings'
export {
  createMusicAccounts,
  type MusicAccounts,
  type MusicAccountsDeps,
} from './accounts/accounts'
export { captureLoginReturn, type LoginReturn } from './accounts/login-return'
export { redirectUriFor } from './accounts/providers'
