import type { MusicProvider } from '@/vault'

// Reads the return from a provider's login out of the app's address. Spotify comes back with
// `?code=…&state=…` (or `?error=…`); Google with `#access_token=…&state=…` (or `#error=…`) in the
// fragment, where the hash router would otherwise see it. Whatever looks like a return is taken
// out of the address as a whole (query and fragment) before anything is checked, so a code or a
// token never stays in the history and never reaches the router. Only well-formed values come
// out; a return with repeated, oversized or conflicting parameters is "malformed".

export type ReturnResult =
  | { kind: 'code'; code: string }
  | { kind: 'token'; accessToken: string; expiresIn: number; scope: string | null }
  | { kind: 'error'; error: string }

export type LoginReturn =
  | { ok: true; provider: MusicProvider; state: string | null; result: ReturnResult }
  | { ok: false; reason: 'malformed' }

export type ReturnCapture =
  | { found: false }
  /** `cleanUrl`: the address to put in place of the current one (no query, no fragment). */
  | { found: true; cleanUrl: string; value: LoginReturn }

/** Longer than any real return (Google's tokens are a few hundred characters). */
const MAX_PART_LENGTH = 16 * 1024
const MAX_STATE_LENGTH = 256
const CODE = /^[A-Za-z0-9._~-]{1,2048}$/
const ACCESS_TOKEN = /^[A-Za-z0-9._~+/-]{1,4096}=*$/
const ERROR = /^[a-z_]{1,64}$/
const DIGITS = /^[0-9]{1,6}$/
/** A token said to last longer than a day is not what Google gives; such a value is refused. */
const MAX_EXPIRES_IN = 24 * 60 * 60
const DEFAULT_EXPIRES_IN = 3600

const QUERY_KEYS = ['code', 'error']
const FRAGMENT_KEYS = ['access_token', 'error', 'state', 'token_type', 'expires_in']

const malformed: LoginReturn = { ok: false, reason: 'malformed' }

/** The single value of `key`, null when absent, undefined when repeated. */
function single(params: URLSearchParams, key: string): string | null | undefined {
  const values = params.getAll(key)
  if (values.length === 0) return null
  return values.length === 1 ? values[0] : undefined
}

function stateOf(params: URLSearchParams): string | null | undefined {
  const state = single(params, 'state')
  if (state === undefined) return undefined
  if (state !== null && state.length > MAX_STATE_LENGTH) return undefined
  return state
}

function readSpotify(params: URLSearchParams): LoginReturn {
  const state = stateOf(params)
  const code = single(params, 'code')
  const error = single(params, 'error')
  if (state === undefined || code === undefined || error === undefined) return malformed
  if (code !== null && error !== null) return malformed
  if (error !== null) {
    return ERROR.test(error)
      ? { ok: true, provider: 'spotify', state, result: { kind: 'error', error } }
      : malformed
  }
  if (code === null || !CODE.test(code)) return malformed
  return { ok: true, provider: 'spotify', state, result: { kind: 'code', code } }
}

function readGoogle(params: URLSearchParams): LoginReturn {
  const state = stateOf(params)
  const token = single(params, 'access_token')
  const error = single(params, 'error')
  const type = single(params, 'token_type')
  const expires = single(params, 'expires_in')
  const scope = single(params, 'scope')
  if (
    state === undefined ||
    token === undefined ||
    error === undefined ||
    type === undefined ||
    expires === undefined ||
    scope === undefined
  ) {
    return malformed
  }
  if (token !== null && error !== null) return malformed
  if (error !== null) {
    return ERROR.test(error)
      ? { ok: true, provider: 'youtube', state, result: { kind: 'error', error } }
      : malformed
  }
  if (token === null || !ACCESS_TOKEN.test(token)) return malformed
  if (type !== null && type.toLowerCase() !== 'bearer') return malformed
  let expiresIn = DEFAULT_EXPIRES_IN
  if (expires !== null) {
    if (!DIGITS.test(expires)) return malformed
    expiresIn = Number(expires)
    if (expiresIn < 1 || expiresIn > MAX_EXPIRES_IN) return malformed
  }
  if (scope !== null && scope.length > 2048) return malformed
  return {
    ok: true,
    provider: 'youtube',
    state,
    result: { kind: 'token', accessToken: token, expiresIn, scope },
  }
}

/** The fragment holds a return rather than a route: the router's routes all start with `/`. */
function fragmentParams(hash: string): URLSearchParams | null {
  const raw = hash.replace(/^#/, '')
  if (raw === '' || raw.startsWith('/')) return null
  const params = new URLSearchParams(raw)
  return FRAGMENT_KEYS.some((key) => params.has(key)) ? params : null
}

function queryParams(search: string): URLSearchParams | null {
  if (search === '' || search === '?') return null
  const params = new URLSearchParams(search)
  return QUERY_KEYS.some((key) => params.has(key)) ? params : null
}

/** Whether `href` carries a login return, and what it says. Pure: the caller cleans the address. */
export function readLoginReturn(href: string): ReturnCapture {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return { found: false }
  }
  const query = queryParams(url.search)
  const fragment = fragmentParams(url.hash)
  if (query === null && fragment === null) return { found: false }
  const cleanUrl = `${url.origin}${url.pathname}`
  if (url.search.length > MAX_PART_LENGTH || url.hash.length > MAX_PART_LENGTH) {
    return { found: true, cleanUrl, value: malformed }
  }
  // Both at once is no provider's answer.
  if (query !== null && fragment !== null) return { found: true, cleanUrl, value: malformed }
  const value = query !== null ? readSpotify(query) : readGoogle(fragment ?? new URLSearchParams())
  return { found: true, cleanUrl, value }
}

/** What startup needs of the window: read the address, replace it without a new history entry. */
export interface AddressBar {
  href: () => string
  replace: (url: string) => void
}

/**
 * Takes a login return out of the address, before anything else reads it. The address is
 * replaced first (with `then`, the route to show next, appended), and only then is the return
 * handed back for checking.
 */
export function captureLoginReturn(address: AddressBar, then: string): LoginReturn | null {
  const capture = readLoginReturn(address.href())
  if (!capture.found) return null
  address.replace(`${capture.cleanUrl}${then}`)
  return capture.value
}
