import { z } from 'zod'
import { MUSIC_PROVIDERS, type MusicProvider } from '@/vault'
import { STATE_PATTERN, VERIFIER_PATTERN } from './pkce'

// The login in progress: before the page leaves for the provider, the app writes down which
// provider it asked, with which `state`, PKCE verifier, Client ID and return address, and when.
// The record lives in the tab's session storage (it survives the round trip, not the tab) and is
// taken out the first time a return is checked against it, whatever the outcome: a `state` is good
// for one return only. A return is accepted only for the same provider, the same `state`, within
// ten minutes.

/** The part of the Web Storage API this module uses (the tab's sessionStorage in the app). */
export interface SyncStore {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

export const PENDING_KEY = 'music-login-pending'
/** States already checked in this tab, so a second use is named as such. */
export const USED_KEY = 'music-login-used'
const USED_KEPT = 8

export const PENDING_LIFETIME_MS = 10 * 60_000

export interface PendingLogin {
  provider: MusicProvider
  state: string
  /** PKCE verifier (Spotify only). */
  verifier: string | null
  clientId: string
  redirectUri: string
  createdAt: number
}

const pendingSchema = z.strictObject({
  provider: z.enum(MUSIC_PROVIDERS),
  state: z.string().regex(STATE_PATTERN),
  verifier: z.string().regex(VERIFIER_PATTERN).nullable(),
  clientId: z.string().min(1).max(128),
  redirectUri: z.string().min(1).max(2048),
  createdAt: z.number().int().nonnegative(),
})

const usedSchema = z.array(z.string().regex(STATE_PATTERN)).max(USED_KEPT)

export type StateRejection =
  /** No login was started here, or another one was (the state is not the one written down). */
  | 'unknown'
  /** This state was already used once. */
  | 'reused'
  /** Started more than ten minutes ago. */
  | 'expired'
  /** The login written down was for the other provider. */
  | 'wrong-provider'

export type StateCheck = { ok: true; login: PendingLogin } | { ok: false; reason: StateRejection }

/** Writes the login about to start, replacing any earlier one. False when it could not be kept. */
export function rememberLogin(store: SyncStore, login: PendingLogin): boolean {
  try {
    store.setItem(PENDING_KEY, JSON.stringify(pendingSchema.parse(login)))
    return true
  } catch {
    return false
  }
}

function readJson(store: SyncStore, key: string): unknown {
  try {
    const text = store.getItem(key)
    return text === null ? undefined : (JSON.parse(text) as unknown)
  } catch {
    return undefined
  }
}

function removeQuietly(store: SyncStore, key: string): void {
  try {
    store.removeItem(key)
  } catch {
    // Storage that refuses even a removal: nothing more to do.
  }
}

function markUsed(store: SyncStore, state: string): void {
  if (!STATE_PATTERN.test(state)) return
  const parsed = usedSchema.safeParse(readJson(store, USED_KEY))
  const used = parsed.success ? parsed.data : []
  const next = [...used.filter((entry) => entry !== state), state].slice(-USED_KEPT)
  try {
    store.setItem(USED_KEY, JSON.stringify(next))
  } catch {
    // Without the list a replay reads as "unknown" instead of "reused": still rejected.
  }
}

function wasUsed(store: SyncStore, state: string): boolean {
  const parsed = usedSchema.safeParse(readJson(store, USED_KEY))
  return parsed.success && parsed.data.includes(state)
}

/**
 * Checks a returned `state` against the login written down, and takes that login out in every
 * case. `state` is whatever came back (null when absent).
 */
export function takeLogin(
  store: SyncStore,
  returned: { provider: MusicProvider; state: string | null },
  now: number,
): StateCheck {
  const raw = readJson(store, PENDING_KEY)
  removeQuietly(store, PENDING_KEY)
  const { state } = returned
  if (state === null || !STATE_PATTERN.test(state)) return { ok: false, reason: 'unknown' }
  const reused = wasUsed(store, state)
  markUsed(store, state)
  const parsed = pendingSchema.safeParse(raw)
  if (!parsed.success || parsed.data.state !== state) {
    return { ok: false, reason: reused ? 'reused' : 'unknown' }
  }
  const login = parsed.data
  if (login.provider !== returned.provider) return { ok: false, reason: 'wrong-provider' }
  if (now < login.createdAt || now - login.createdAt > PENDING_LIFETIME_MS) {
    return { ok: false, reason: 'expired' }
  }
  return { ok: true, login }
}

/** Forgets the login in progress (a return discarded while the player is off). */
export function forgetLogin(store: SyncStore): void {
  removeQuietly(store, PENDING_KEY)
}
