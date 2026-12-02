import { z } from 'zod'
import type { LocalStore } from '@/platform/types'
import type { MusicProvider } from '@/vault'
import { MusicAccountError, accountErrorCode, type AccountErrorCode } from './errors'
import type { LoginReturn } from './login-return'
import {
  forgetLogin,
  rememberLogin,
  takeLogin,
  type StateRejection,
  type SyncStore,
} from './pending'
import { challengeS256, randomState, randomVerifier, type CryptoLike } from './pkce'
import {
  API_PREFIXES,
  GOOGLE,
  SPOTIFY,
  cleanClientId,
  googleAuthorizeUrl,
  spotifyAuthorizeUrl,
} from './providers'
import { googleErrorSchema, oauthErrorSchema, spotifyTokenSchema } from './schemas'

// The linked accounts on this device. This module is the only owner of the providers' tokens:
// it reads and writes them under one device key per provider, keeps them in its closure, and
// hands out authorized requests to the provider's own API, never the token itself. Nothing here
// touches the vault, the event log, the Announcer or the console, and no error it raises carries
// a token, a code, a verifier or any text of a provider's answer.
//
// No request reaches a provider unless the player is on on this device and, for the API, that
// provider is linked. A login leaves the page only after the open edits were saved.

export const CLIENT_ID_KEYS: Record<MusicProvider, string> = {
  spotify: 'music-client-id-spotify',
  youtube: 'music-client-id-youtube',
}

export const ACCOUNT_KEYS: Record<MusicProvider, string> = {
  spotify: 'music-account-spotify',
  youtube: 'music-account-youtube',
}

/** A Spotify token is refreshed when it has less than this left. */
const REFRESH_MARGIN_MS = 60_000
/** A YouTube token this close to its end is treated as ended (there is no refresh). */
const END_MARGIN_MS = 30_000
/** Longer than any answer the app asks for (50 playlists). */
const MAX_RESPONSE_LENGTH = 2 * 1024 * 1024
/** What a `Retry-After` may ask for at most; a longer one is cut to this. */
const MAX_RETRY_AFTER_S = 3600
const DEFAULT_RETRY_AFTER_S = 30

const spotifyRecordSchema = z.strictObject({
  v: z.literal(1),
  clientId: z.string().min(1).max(128),
  accessToken: z.string().min(1).max(4096),
  refreshToken: z.string().min(1).max(4096).nullable(),
  expiresAt: z.number().int(),
})
type SpotifyRecord = z.infer<typeof spotifyRecordSchema>

const youtubeRecordSchema = z.union([
  z.strictObject({
    v: z.literal(1),
    accessToken: z.string().min(1).max(4096),
    expiresAt: z.number().int(),
  }),
  z.strictObject({ v: z.literal(1), ended: z.literal(true) }),
])
type YoutubeRecord = z.infer<typeof youtubeRecordSchema>

export type AccountStatus =
  /** Nothing linked. */
  | 'unlinked'
  /** The login came back; the app is finishing it. */
  | 'linking'
  | 'linked'
  /** YouTube only: the hour-long link ran out; "Entrar de novo". */
  | 'ended'

/** What the last login, or the last disconnect, came to; shown once in Settings. */
export type LoginOutcome =
  | { provider: MusicProvider; kind: 'linked' }
  | { provider: MusicProvider; kind: 'disconnected' }
  | { provider: MusicProvider | null; kind: 'discarded' }
  | { provider: MusicProvider | null; kind: 'state'; reason: StateRejection | 'malformed' }
  | { provider: MusicProvider | null; kind: 'failed'; code: AccountErrorCode }

export interface AccountView {
  /** The saved Client ID, or null. A Client ID is not a secret: it is shown in Settings. */
  clientId: string | null
  status: AccountStatus
  /** The last request's failure, until the next one succeeds. */
  problem: AccountErrorCode | null
  /** After a rate limit: the seconds it asked to wait, as of that answer. */
  retryAfter: number | null
}

export interface AccountsSnapshot {
  /** The device store was read. */
  loaded: boolean
  accounts: Record<MusicProvider, AccountView>
  outcome: LoginOutcome | null
}

export interface MusicAccountsDeps {
  local: LocalStore
  /** The tab's session storage; null when the browser has none. */
  session: SyncStore | null
  fetch: (url: string, init: RequestInit) => Promise<Response>
  crypto: CryptoLike
  now: () => number
  /** The player is on, on this device. */
  isEnabled: () => boolean
  /** Where the providers send the person back to (see redirectUriFor). */
  redirectUri: string
  /** Saves the open edits; false when something could not be saved. */
  flush: () => Promise<boolean>
  /** Leaves the page for the provider's login page. */
  leave: (url: string) => void
  /** Calls back once a YouTube link runs out; returns a cancel function. */
  schedule?: (callback: () => void, delayMs: number) => () => void
}

export type SaveClientIdResult = 'saved' | 'invalid' | 'storage'

export interface MusicAccounts {
  getSnapshot: () => AccountsSnapshot
  subscribe: (listener: () => void) => () => void
  /** Reads the saved Client IDs and links. */
  load: () => Promise<void>
  /** Saves a pasted Client ID; a different one ends that provider's link. */
  saveClientId: (provider: MusicProvider, value: string) => Promise<SaveClientIdResult>
  /**
   * Saves the open edits, then leaves for the provider's login page: 'left', or why it could not
   * leave.
   */
  connect: (provider: MusicProvider) => Promise<AccountErrorCode | 'left'>
  /** Checks and completes a login return taken out of the address at startup. */
  completeReturn: (value: LoginReturn | null) => Promise<void>
  /** Deletes the provider's tokens from this device. */
  disconnect: (provider: MusicProvider) => Promise<boolean>
  /** Forgets the outcome shown in Settings. */
  dismissOutcome: () => void
  /**
   * A GET to the provider's own API with the person's authorization; resolves to the parsed JSON.
   * Rejects with a MusicAccountError, after nothing was sent when the player is off, the account
   * is not linked, a rate limit is in force or `url` is not under the provider's API.
   */
  get: (provider: MusicProvider, url: string) => Promise<unknown>
}

const EMPTY_VIEW: AccountView = {
  clientId: null,
  status: 'unlinked',
  problem: null,
  retryAfter: null,
}

const ERROR_CODES_FOR_CLIENT = new Set([
  'invalid_client',
  'unauthorized_client',
  'redirect_uri_mismatch',
  'invalid_request',
  'invalid_scope',
  'unsupported_response_type',
])

function retryAfterSeconds(response: Response): number {
  const header = response.headers.get('retry-after')
  if (header === null || !/^[0-9]{1,6}$/.test(header.trim())) return DEFAULT_RETRY_AFTER_S
  return Math.min(Math.max(Number(header.trim()), 1), MAX_RETRY_AFTER_S)
}

async function readJson(response: Response): Promise<unknown> {
  let text: string
  try {
    text = await response.text()
  } catch {
    throw new MusicAccountError('offline')
  }
  if (text.length > MAX_RESPONSE_LENGTH) throw new MusicAccountError('unexpected')
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new MusicAccountError('unexpected')
  }
}

/** The OAuth error code of a failed token request, or null. */
async function oauthError(response: Response): Promise<string | null> {
  try {
    const parsed = oauthErrorSchema.safeParse(await readJson(response))
    return parsed.success ? parsed.data.error : null
  } catch {
    return null
  }
}

async function googleReasons(response: Response): Promise<string[]> {
  try {
    const parsed = googleErrorSchema.safeParse(await readJson(response))
    if (!parsed.success) return []
    return (parsed.data.error.errors ?? []).flatMap((entry) =>
      entry.reason === undefined ? [] : [entry.reason],
    )
  } catch {
    return []
  }
}

export function createMusicAccounts(deps: MusicAccountsDeps): MusicAccounts {
  const doFetch = deps.fetch
  let spotify: SpotifyRecord | null = null
  let youtube: YoutubeRecord | null = null
  let snapshot: AccountsSnapshot = {
    loaded: false,
    accounts: { spotify: EMPTY_VIEW, youtube: EMPTY_VIEW },
    outcome: null,
  }
  const blockedUntil: Record<MusicProvider, number> = { spotify: 0, youtube: 0 }
  const listeners = new Set<() => void>()
  let refreshing: Promise<SpotifyRecord> | null = null
  let cancelEndTimer: (() => void) | null = null

  const emit = () => {
    for (const listener of [...listeners]) listener()
  }
  const setView = (provider: MusicProvider, change: Partial<AccountView>) => {
    snapshot = {
      ...snapshot,
      accounts: { ...snapshot.accounts, [provider]: { ...snapshot.accounts[provider], ...change } },
    }
    emit()
  }
  const setOutcome = (outcome: LoginOutcome | null) => {
    snapshot = { ...snapshot, outcome }
    emit()
  }

  const youtubeStatus = (record: YoutubeRecord | null): AccountStatus => {
    if (record === null) return 'unlinked'
    if ('ended' in record) return 'ended'
    return record.expiresAt - deps.now() > END_MARGIN_MS ? 'linked' : 'ended'
  }

  const watchYoutubeEnd = () => {
    cancelEndTimer?.()
    cancelEndTimer = null
    if (youtube === null || 'ended' in youtube || deps.schedule === undefined) return
    const delay = Math.max(youtube.expiresAt - END_MARGIN_MS - deps.now(), 0)
    cancelEndTimer = deps.schedule(() => {
      void endYoutube()
    }, delay)
  }

  /** The YouTube link ran out: the token is dropped, the "ended" mark stays until disconnect. */
  const endYoutube = async () => {
    const ended: YoutubeRecord = { v: 1, ended: true }
    youtube = ended
    cancelEndTimer?.()
    cancelEndTimer = null
    setView('youtube', { status: 'ended' })
    await deps.local.set(ACCOUNT_KEYS.youtube, ended).catch(() => undefined)
  }

  /** The stored record: null when there is none (or not one this app wrote), undefined when the store could not be read. */
  const storedRecord = async <T>(
    provider: MusicProvider,
    schema: z.ZodType<T>,
  ): Promise<T | null | undefined> => {
    let value: unknown
    try {
      value = await deps.local.get<unknown>(ACCOUNT_KEYS[provider])
    } catch {
      return undefined
    }
    if (value === undefined) return null
    const parsed = schema.safeParse(value)
    return parsed.success ? parsed.data : null
  }

  const readRecord = async <T>(
    provider: MusicProvider,
    schema: z.ZodType<T>,
  ): Promise<T | null> => {
    const stored = await storedRecord(provider, schema)
    if (stored !== null) return stored ?? null
    // Not something this app wrote: drop it rather than send it anywhere.
    await deps.local.delete(ACCOUNT_KEYS[provider]).catch(() => undefined)
    return null
  }

  /**
   * Another tab of the app may have refreshed the tokens (Spotify can rotate the refresh token)
   * or disconnected: requests start from what the device store holds now.
   */
  const adoptStored = async (provider: MusicProvider): Promise<void> => {
    if (provider === 'spotify') {
      const stored = await storedRecord('spotify', spotifyRecordSchema)
      if (stored === undefined) return
      if (stored === null) {
        spotify = null
        refreshing = null
        setView('spotify', { status: 'unlinked' })
        throw new MusicAccountError('off')
      }
      if (spotify === null || stored.expiresAt >= spotify.expiresAt) spotify = stored
      return
    }
    const stored = await storedRecord('youtube', youtubeRecordSchema)
    if (stored === undefined) return
    if (stored === null) {
      youtube = null
      cancelEndTimer?.()
      cancelEndTimer = null
      setView('youtube', { status: 'unlinked' })
      throw new MusicAccountError('off')
    }
    youtube = stored
  }

  const readClientId = async (provider: MusicProvider): Promise<string | null> => {
    try {
      const value = await deps.local.get<unknown>(CLIENT_ID_KEYS[provider])
      return typeof value === 'string' ? cleanClientId(provider, value) : null
    } catch {
      return null
    }
  }

  const forget = async (provider: MusicProvider): Promise<boolean> => {
    if (provider === 'spotify') {
      spotify = null
      refreshing = null
    } else {
      youtube = null
      cancelEndTimer?.()
      cancelEndTimer = null
    }
    setView(provider, { status: 'unlinked', retryAfter: null })
    return deps.local.delete(ACCOUNT_KEYS[provider]).then(
      () => true,
      () => false,
    )
  }

  // ---- Spotify's token endpoint -----------------------------------------------------------------

  const tokenRequest = async (body: URLSearchParams): Promise<Response> => {
    if (!deps.isEnabled()) throw new MusicAccountError('off')
    try {
      return await doFetch(SPOTIFY.token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      })
    } catch {
      throw new MusicAccountError('offline')
    }
  }

  const tokenFailure = async (response: Response): Promise<MusicAccountError> => {
    if (response.status === 429) {
      return new MusicAccountError('rate-limited', retryAfterSeconds(response))
    }
    if (response.status >= 500) return new MusicAccountError('unavailable')
    const error = await oauthError(response)
    if (error === 'invalid_grant') return new MusicAccountError('code-rejected')
    if (error !== null && ERROR_CODES_FOR_CLIENT.has(error)) {
      return new MusicAccountError('invalid-client')
    }
    return new MusicAccountError('unexpected')
  }

  const storeSpotify = async (record: SpotifyRecord) => {
    try {
      await deps.local.set(ACCOUNT_KEYS.spotify, record)
    } catch {
      throw new MusicAccountError('storage')
    }
    spotify = record
  }

  const refreshSpotify = (current: SpotifyRecord): Promise<SpotifyRecord> => {
    if (refreshing !== null) return refreshing
    const run = async (): Promise<SpotifyRecord> => {
      if (current.refreshToken === null) {
        await forget('spotify')
        throw new MusicAccountError('expired')
      }
      const response = await tokenRequest(
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: current.refreshToken,
          client_id: current.clientId,
        }),
      )
      if (!response.ok) {
        const failure = await tokenFailure(response)
        if (failure.code === 'code-rejected' || failure.code === 'invalid-client') {
          // Another tab may have used this refresh token first and stored the next one.
          const stored = await storedRecord('spotify', spotifyRecordSchema)
          if (stored && stored.refreshToken !== current.refreshToken) {
            spotify = stored
            return stored
          }
          // The grant was revoked, ran out (six months), or the app was removed: link again.
          await forget('spotify')
          throw new MusicAccountError(failure.code === 'code-rejected' ? 'expired' : failure.code)
        }
        throw failure
      }
      const parsed = spotifyTokenSchema.safeParse(await readJson(response))
      if (!parsed.success) throw new MusicAccountError('unexpected')
      const next: SpotifyRecord = {
        v: 1,
        clientId: current.clientId,
        accessToken: parsed.data.access_token,
        // Spotify may send a new refresh token; the old one is kept only when it does not.
        refreshToken: parsed.data.refresh_token ?? current.refreshToken,
        expiresAt: deps.now() + parsed.data.expires_in * 1000,
      }
      await storeSpotify(next)
      return next
    }
    const promise = run().finally(() => {
      if (refreshing === promise) refreshing = null
    })
    refreshing = promise
    return promise
  }

  // ---- API requests -----------------------------------------------------------------------------

  const send = async (url: string, accessToken: string): Promise<Response> => {
    try {
      return await doFetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      })
    } catch {
      throw new MusicAccountError('offline')
    }
  }

  const failure = async (provider: MusicProvider, response: Response): Promise<never> => {
    if (response.status === 429) {
      throw new MusicAccountError('rate-limited', retryAfterSeconds(response))
    }
    if (response.status === 403) {
      if (provider === 'spotify') throw new MusicAccountError('not-allowed')
      const reasons = await googleReasons(response)
      if (reasons.some((reason) => /quota|ratelimit/i.test(reason))) {
        throw new MusicAccountError('rate-limited', DEFAULT_RETRY_AFTER_S)
      }
      throw new MusicAccountError('forbidden')
    }
    if (response.status >= 500) throw new MusicAccountError('unavailable')
    throw new MusicAccountError('unexpected')
  }

  const getSpotify = async (url: string): Promise<unknown> => {
    let record = spotify
    if (record === null) throw new MusicAccountError('off')
    if (record.expiresAt - deps.now() < REFRESH_MARGIN_MS) record = await refreshSpotify(record)
    let response = await send(url, record.accessToken)
    if (response.status === 401) {
      // Once: a token refused before its time (revoked, or the clock is off) gets one refresh.
      record = await refreshSpotify(record)
      response = await send(url, record.accessToken)
      if (response.status === 401) {
        await forget('spotify')
        throw new MusicAccountError('expired')
      }
    }
    if (!response.ok) return failure('spotify', response)
    return readJson(response)
  }

  const getYoutube = async (url: string): Promise<unknown> => {
    const record = youtube
    if (record === null) throw new MusicAccountError('off')
    if ('ended' in record || record.expiresAt - deps.now() <= END_MARGIN_MS) {
      await endYoutube()
      throw new MusicAccountError('expired')
    }
    const response = await send(url, record.accessToken)
    if (response.status === 401) {
      await endYoutube()
      throw new MusicAccountError('expired')
    }
    if (!response.ok) return failure('youtube', response)
    return readJson(response)
  }

  const isApiUrl = (provider: MusicProvider, url: string): boolean => {
    const prefix = API_PREFIXES[provider]
    if (!url.startsWith(prefix)) return false
    try {
      const parsed = new URL(url)
      return parsed.href.startsWith(prefix) && parsed.username === '' && parsed.password === ''
    } catch {
      return false
    }
  }

  // ---- linking ----------------------------------------------------------------------------------

  const completeSpotify = async (code: string, verifier: string, login: LoginTarget) => {
    const response = await tokenRequest(
      new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: login.redirectUri,
        client_id: login.clientId,
        code_verifier: verifier,
      }),
    )
    if (!response.ok) throw await tokenFailure(response)
    const parsed = spotifyTokenSchema.safeParse(await readJson(response))
    if (!parsed.success) throw new MusicAccountError('unexpected')
    await storeSpotify({
      v: 1,
      clientId: login.clientId,
      accessToken: parsed.data.access_token,
      refreshToken: parsed.data.refresh_token ?? null,
      expiresAt: deps.now() + parsed.data.expires_in * 1000,
    })
  }

  const completeYoutube = async (accessToken: string, expiresIn: number, scope: string | null) => {
    if (scope !== null && !scope.split(' ').includes(GOOGLE.scope)) {
      throw new MusicAccountError('scope')
    }
    const record: YoutubeRecord = {
      v: 1,
      accessToken,
      expiresAt: deps.now() + expiresIn * 1000,
    }
    try {
      await deps.local.set(ACCOUNT_KEYS.youtube, record)
    } catch {
      throw new MusicAccountError('storage')
    }
    youtube = record
    watchYoutubeEnd()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async load() {
      const [spotifyId, youtubeId, spotifyRecord, youtubeRecord] = await Promise.all([
        readClientId('spotify'),
        readClientId('youtube'),
        readRecord('spotify', spotifyRecordSchema),
        readRecord('youtube', youtubeRecordSchema),
      ])
      spotify = spotifyRecord
      youtube = youtubeRecord
      watchYoutubeEnd()
      snapshot = {
        ...snapshot,
        loaded: true,
        accounts: {
          spotify: {
            ...snapshot.accounts.spotify,
            clientId: spotifyId,
            status:
              snapshot.accounts.spotify.status === 'linking'
                ? 'linking'
                : spotify === null
                  ? 'unlinked'
                  : 'linked',
          },
          youtube: {
            ...snapshot.accounts.youtube,
            clientId: youtubeId,
            status: youtubeStatus(youtube),
          },
        },
      }
      emit()
    },

    async saveClientId(provider, value) {
      const clientId = cleanClientId(provider, value)
      if (clientId === null) return 'invalid'
      if (clientId === snapshot.accounts[provider].clientId) return 'saved'
      try {
        await deps.local.set(CLIENT_ID_KEYS[provider], clientId)
      } catch {
        return 'storage'
      }
      // A link made with another app's Client ID belongs to that app.
      if (snapshot.accounts[provider].status !== 'unlinked') await forget(provider)
      setView(provider, { clientId, problem: null })
      return 'saved'
    },

    async connect(provider) {
      const fail = (code: AccountErrorCode): AccountErrorCode | 'left' => {
        setOutcome({ provider, kind: 'failed', code })
        return code
      }
      if (!deps.isEnabled()) return fail('off')
      const clientId = snapshot.accounts[provider].clientId
      if (clientId === null) return fail('no-client-id')
      if (deps.session === null) return fail('no-session-storage')
      const state = randomState(deps.crypto)
      const verifier = provider === 'spotify' ? randomVerifier(deps.crypto) : null
      const challenge = verifier === null ? null : await challengeS256(deps.crypto, verifier)
      if (!(await deps.flush().catch(() => false))) return fail('unsaved')
      // Checked again: the flush took time, and the player may have been turned off meanwhile.
      if (!deps.isEnabled()) return fail('off')
      const kept = rememberLogin(deps.session, {
        provider,
        state,
        verifier,
        clientId,
        redirectUri: deps.redirectUri,
        createdAt: deps.now(),
      })
      if (!kept) return fail('no-session-storage')
      const request = { clientId, redirectUri: deps.redirectUri, state }
      deps.leave(
        challenge === null
          ? googleAuthorizeUrl(request)
          : spotifyAuthorizeUrl({ ...request, challenge }),
      )
      return 'left'
    },

    async completeReturn(value) {
      if (value === null) return
      const provider = value.ok ? value.provider : null
      if (!deps.isEnabled()) {
        if (deps.session !== null) forgetLogin(deps.session)
        setOutcome({ provider, kind: 'discarded' })
        return
      }
      if (deps.session === null) {
        setOutcome({ provider, kind: 'failed', code: 'no-session-storage' })
        return
      }
      if (!value.ok) {
        forgetLogin(deps.session)
        setOutcome({ provider: null, kind: 'state', reason: 'malformed' })
        return
      }
      const check = takeLogin(
        deps.session,
        { provider: value.provider, state: value.state },
        deps.now(),
      )
      if (!check.ok) {
        setOutcome({ provider: value.provider, kind: 'state', reason: check.reason })
        return
      }
      const { result } = value
      if (result.kind === 'error') {
        const code: AccountErrorCode =
          result.error === 'access_denied'
            ? 'denied'
            : ERROR_CODES_FOR_CLIENT.has(result.error)
              ? 'invalid-client'
              : 'unexpected'
        setOutcome({ provider: value.provider, kind: 'failed', code })
        return
      }
      setView(value.provider, { status: 'linking', problem: null })
      try {
        if (
          result.kind === 'code' &&
          value.provider === 'spotify' &&
          check.login.verifier !== null
        ) {
          await completeSpotify(result.code, check.login.verifier, check.login)
        } else if (result.kind === 'token' && value.provider === 'youtube') {
          await completeYoutube(result.accessToken, result.expiresIn, result.scope)
        } else {
          throw new MusicAccountError('unexpected')
        }
      } catch (error) {
        const status =
          value.provider === 'spotify'
            ? spotify === null
              ? 'unlinked'
              : 'linked'
            : youtubeStatus(youtube)
        setView(value.provider, { status })
        setOutcome({ provider: value.provider, kind: 'failed', code: accountErrorCode(error) })
        return
      }
      setView(value.provider, { status: 'linked', problem: null, retryAfter: null })
      setOutcome({ provider: value.provider, kind: 'linked' })
    },

    async disconnect(provider) {
      const deleted = await forget(provider)
      setView(provider, { problem: null })
      setOutcome(
        deleted
          ? { provider, kind: 'disconnected' }
          : { provider, kind: 'failed', code: 'storage' },
      )
      return deleted
    },

    dismissOutcome() {
      if (snapshot.outcome !== null) setOutcome(null)
    },

    async get(provider, url) {
      try {
        if (!deps.isEnabled() || !isApiUrl(provider, url)) throw new MusicAccountError('off')
        if (snapshot.accounts[provider].status !== 'linked') throw new MusicAccountError('off')
        const now = deps.now()
        if (now < blockedUntil[provider]) {
          throw new MusicAccountError(
            'rate-limited',
            Math.ceil((blockedUntil[provider] - now) / 1000),
          )
        }
        await adoptStored(provider)
        const result = provider === 'spotify' ? await getSpotify(url) : await getYoutube(url)
        if (snapshot.accounts[provider].problem !== null) {
          setView(provider, { problem: null, retryAfter: null })
        }
        return result
      } catch (error) {
        const code = accountErrorCode(error)
        if (code === 'rate-limited' && error instanceof MusicAccountError) {
          // No retry by itself: requests wait out the limit without being sent.
          const until = deps.now() + (error.retryAfter ?? DEFAULT_RETRY_AFTER_S) * 1000
          blockedUntil[provider] = Math.max(blockedUntil[provider], until)
        }
        if (code !== 'off') {
          setView(provider, {
            problem: code,
            retryAfter:
              code === 'rate-limited'
                ? Math.max(1, Math.ceil((blockedUntil[provider] - deps.now()) / 1000))
                : null,
          })
        }
        throw error instanceof MusicAccountError ? error : new MusicAccountError('unexpected')
      }
    },
  }
}

interface LoginTarget {
  clientId: string
  redirectUri: string
}
