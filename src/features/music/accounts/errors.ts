// The ways linking an account or listing its playlists can fail, as codes. An error carries its
// code (and, for a rate limit, how long to wait) and nothing else: never a token, a code, a
// verifier or any text from the provider's response.

export type AccountErrorCode =
  /** The player is off on this device, or the account is not linked: nothing was sent. */
  | 'off'
  /** No valid Client ID saved for this provider. */
  | 'no-client-id'
  /** The open edits could not be saved, so the page did not leave. */
  | 'unsaved'
  /** This browser would not keep the login in progress (session storage refused). */
  | 'no-session-storage'
  /** The person said no on the provider's page. */
  | 'denied'
  /** The provider refused the Client ID or the return address. */
  | 'invalid-client'
  /** The login's code was refused (expired or already used). */
  | 'code-rejected'
  /** The grant was revoked or ran out: the account has to be linked again. */
  | 'expired'
  /** Spotify refused the account (in development mode: not on the app's user list). */
  | 'not-allowed'
  /** The provider refused the request (permission or the project's quota). */
  | 'forbidden'
  /** Too many requests: wait before trying again. */
  | 'rate-limited'
  /** No network, or the provider did not answer. */
  | 'offline'
  /** The provider answered with a server error. */
  | 'unavailable'
  /** The provider answered something of an unexpected shape. */
  | 'unexpected'
  /** The token was granted without the scope asked for. */
  | 'scope'
  /** The device store refused to keep the link. */
  | 'storage'

export class MusicAccountError extends Error {
  readonly code: AccountErrorCode
  /** Seconds to wait, for 'rate-limited'. */
  readonly retryAfter: number | null

  constructor(code: AccountErrorCode, retryAfter: number | null = null) {
    super(`music account: ${code}`)
    this.name = 'MusicAccountError'
    this.code = code
    this.retryAfter = retryAfter
  }
}

export function isMusicAccountError(value: unknown): value is MusicAccountError {
  return value instanceof MusicAccountError
}

/** The code of any thrown value: an unknown failure counts as an unexpected answer. */
export function accountErrorCode(value: unknown): AccountErrorCode {
  return isMusicAccountError(value) ? value.code : 'unexpected'
}
