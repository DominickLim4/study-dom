import {
  createMusicAccounts,
  redirectUriFor,
  type LoginReturn,
  type MusicAccounts,
} from '@/features/music'
import type { DesktopShell, LocalStore } from '@/platform/types'
import type { MusicEnabledState } from './music-enabled'

// The linked music accounts with the browser's own pieces: the device store, the tab's session
// storage for the login in progress, WebCrypto, fetch, and leaving the page for the provider's
// login only after the open edits were saved (as an update does before it reloads).

export interface MusicAccountsWiring {
  local: LocalStore
  music: MusicEnabledState
  flush: () => Promise<boolean>
  /** The installed app's window, or null in a browser. */
  desktop: Pick<DesktopShell, 'openInBrowser'> | null
}

/**
 * How the page leaves for the provider's login: this tab goes there in a browser; the installed
 * app opens it in the person's browser, because its window only ever shows the app.
 */
export function leaveForLogin(
  desktop: Pick<DesktopShell, 'openInBrowser'> | null,
): (url: string) => void {
  if (desktop !== null) {
    return (url) => {
      desktop.openInBrowser(url)
    }
  }
  return (url) => {
    location.assign(url)
  }
}

function tabSessionStorage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** The app's own address, as the providers must send the person back to it. */
export function appRedirectUri(): string {
  return redirectUriFor(new URL(import.meta.env.BASE_URL, location.href).href)
}

export function createAppMusicAccounts({
  local,
  music,
  flush,
  desktop,
}: MusicAccountsWiring): MusicAccounts {
  return createMusicAccounts({
    local,
    session: tabSessionStorage(),
    fetch: (url, init) => fetch(url, init),
    crypto: globalThis.crypto,
    now: () => Date.now(),
    isEnabled: music.getSnapshot,
    redirectUri: appRedirectUri(),
    flush,
    leave: leaveForLogin(desktop),
    schedule: (callback, delayMs) => {
      const timer = setTimeout(callback, delayMs)
      return () => {
        clearTimeout(timer)
      }
    },
  })
}

/** Reads the device's links, then checks a login return taken out of the address at startup. */
export async function startMusicAccounts(
  accounts: MusicAccounts,
  loginReturn: LoginReturn | null,
): Promise<void> {
  await accounts.load()
  await accounts.completeReturn(loginReturn)
}
