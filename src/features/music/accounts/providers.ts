import type { MusicProvider } from '@/vault'

// The providers' login and API addresses, the scopes asked for, and the shape of a Client ID.
// Checked on the providers' pages on 2026-12-02:
// - Spotify, Authorization Code with PKCE (no client secret), token exchange and refresh by fetch:
//   developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow and …/refreshing-tokens
// - Google, OAuth 2.0 for client-side web applications by redirect (`response_type=token`), with
//   no Google script: developers.google.com/identity/protocols/oauth2/javascript-implicit-flow

export const SPOTIFY = {
  authorize: 'https://accounts.spotify.com/authorize',
  token: 'https://accounts.spotify.com/api/token',
  api: 'https://api.spotify.com/v1/',
  /** Private and collaborative playlists of the person; nothing else. */
  scope: 'playlist-read-private playlist-read-collaborative',
} as const

export const GOOGLE = {
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  api: 'https://www.googleapis.com/youtube/v3/',
  /** "View your YouTube account": the narrowest scope that lists the person's playlists. */
  scope: 'https://www.googleapis.com/auth/youtube.readonly',
} as const

/** The origin of each provider's API: the only place a token is ever sent. */
export const API_ORIGINS: Record<MusicProvider, string> = {
  spotify: new URL(SPOTIFY.api).origin,
  youtube: new URL(GOOGLE.api).origin,
}

/** The API path prefix of each provider, checked before any authorized request. */
export const API_PREFIXES: Record<MusicProvider, string> = {
  spotify: SPOTIFY.api,
  youtube: GOOGLE.api,
}

/** A Spotify Client ID is 32 hexadecimal characters. */
const SPOTIFY_CLIENT_ID = /^[0-9a-f]{32}$/
/** `<project number>-<32 base36 characters>.apps.googleusercontent.com`. */
const GOOGLE_CLIENT_ID = /^[0-9]{1,24}-[a-z0-9]{16,64}\.apps\.googleusercontent\.com$/

/** The Client ID as pasted, trimmed, when it has the provider's shape; null otherwise. */
export function cleanClientId(provider: MusicProvider, value: string): string | null {
  const text = value.trim()
  if (text.length > 128) return null
  const pattern = provider === 'spotify' ? SPOTIFY_CLIENT_ID : GOOGLE_CLIENT_ID
  return pattern.test(text) ? text : null
}

export interface AuthorizeRequest {
  clientId: string
  redirectUri: string
  state: string
}

/** Spotify's authorize page for this login (Authorization Code with PKCE, S256). */
export function spotifyAuthorizeUrl(request: AuthorizeRequest & { challenge: string }): string {
  const url = new URL(SPOTIFY.authorize)
  url.searchParams.set('client_id', request.clientId)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('redirect_uri', request.redirectUri)
  url.searchParams.set('state', request.state)
  url.searchParams.set('scope', SPOTIFY.scope)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('code_challenge', request.challenge)
  return url.href
}

/**
 * Google's authorize page for this login: an access token comes back in the fragment of the
 * redirect. Earlier grants of other scopes are not added to it (no `include_granted_scopes`).
 */
export function googleAuthorizeUrl(request: AuthorizeRequest): string {
  const url = new URL(GOOGLE.authorize)
  url.searchParams.set('client_id', request.clientId)
  url.searchParams.set('response_type', 'token')
  url.searchParams.set('redirect_uri', request.redirectUri)
  url.searchParams.set('state', request.state)
  url.searchParams.set('scope', GOOGLE.scope)
  return url.href
}

/**
 * The address the providers send the person back to: the app's own address, with no query or
 * fragment. It must be registered exactly so in the provider's console.
 */
export function redirectUriFor(base: string): string {
  const url = new URL(base)
  url.search = ''
  url.hash = ''
  return url.href
}

/** Spotify takes plain http only on a loopback address written as such, never `localhost`. */
export function isLocalhostName(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost')
}
