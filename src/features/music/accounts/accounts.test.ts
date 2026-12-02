import { describe, expect, it, vi } from 'vitest'
import type { LocalStore } from '@/platform/types'
import {
  ACCOUNT_KEYS,
  CLIENT_ID_KEYS,
  createMusicAccounts,
  type MusicAccountsDeps,
} from './accounts'
import { MusicAccountError } from './errors'
import type { LoginReturn } from './login-return'
import { PENDING_KEY, type SyncStore } from './pending'

// Secrets used by these tests. Nothing the module throws, returns or writes outside its own keys
// may contain any of them.
const ACCESS = 'access-SECRET-1111'
const ACCESS_2 = 'access-SECRET-2222'
const ACCESS_3 = 'access-SECRET-3333'
const REFRESH = 'refresh-SECRET-aaaa'
const REFRESH_2 = 'refresh-SECRET-bbbb'
const CODE = 'code-SECRET-cccc'
const YT_TOKEN = 'ya29.SECRET-dddd'
const SECRETS = [ACCESS, ACCESS_2, ACCESS_3, REFRESH, REFRESH_2, CODE, YT_TOKEN]

const SPOTIFY_ID = '0123456789abcdef0123456789abcdef'
const GOOGLE_ID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com'
const REDIRECT = 'https://example.test/study-dom/'
const T0 = 1_800_000_000_000
const ME = 'https://api.spotify.com/v1/me/playlists?limit=50&offset=0'
const YT = 'https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true'

interface Call {
  url: string
  init: RequestInit
}

function memoryLocal(): LocalStore & { data: Map<string, unknown>; writes: [string, string][] } {
  const data = new Map<string, unknown>()
  const writes: [string, string][] = []
  return {
    data,
    writes,
    get: <T>(key: string) => Promise.resolve(data.get(key) as T | undefined),
    set: (key, value) => {
      writes.push([key, JSON.stringify(value)])
      data.set(key, structuredClone(value))
      return Promise.resolve()
    },
    delete: (key) => {
      data.delete(key)
      return Promise.resolve()
    },
  }
}

function memorySession(): SyncStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    },
  }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

const PAGE = { items: [], next: null, offset: 0, total: 0, limit: 50, href: ME }

function setup(change: Partial<MusicAccountsDeps> = {}) {
  const local = memoryLocal()
  const session = memorySession()
  const calls: Call[] = []
  const responses: (Response | Error)[] = []
  let now = T0
  let enabled = true
  const left: string[] = []
  const deps: MusicAccountsDeps = {
    local,
    session,
    fetch: (url, init) => {
      calls.push({ url, init })
      const next = responses.shift()
      if (next === undefined) return Promise.reject(new Error('no response queued'))
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
    },
    crypto,
    now: () => now,
    isEnabled: () => enabled,
    redirectUri: REDIRECT,
    flush: () => Promise.resolve(true),
    leave: (url) => {
      left.push(url)
    },
    ...change,
  }
  const accounts = createMusicAccounts(deps)
  return {
    accounts,
    local,
    session,
    calls,
    left,
    respond: (...next: (Response | Error)[]) => {
      responses.push(...next)
    },
    setNow: (value: number) => {
      now = value
    },
    setEnabled: (value: boolean) => {
      enabled = value
    },
  }
}

type Setup = ReturnType<typeof setup>

/** Starts a Spotify login and returns what the provider would send back. */
async function startSpotify(t: Setup): Promise<LoginReturn> {
  await t.accounts.saveClientId('spotify', SPOTIFY_ID)
  expect(await t.accounts.connect('spotify')).toBe('left')
  const state = new URL(t.left.at(-1) ?? '').searchParams.get('state')
  return { ok: true, provider: 'spotify', state, result: { kind: 'code', code: CODE } }
}

async function linkSpotify(t: Setup, refreshToken: string | null = REFRESH): Promise<void> {
  const back = await startSpotify(t)
  t.respond(
    json({
      access_token: ACCESS,
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'playlist-read-private',
      ...(refreshToken === null ? {} : { refresh_token: refreshToken }),
    }),
  )
  await t.accounts.completeReturn(back)
  expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('linked')
}

async function linkYoutube(t: Setup, expiresIn = 3600): Promise<void> {
  await t.accounts.saveClientId('youtube', GOOGLE_ID)
  await t.accounts.connect('youtube')
  const state = new URL(t.left.at(-1) ?? '').searchParams.get('state')
  await t.accounts.completeReturn({
    ok: true,
    provider: 'youtube',
    state,
    result: {
      kind: 'token',
      accessToken: YT_TOKEN,
      expiresIn,
      scope: 'https://www.googleapis.com/auth/youtube.readonly',
    },
  })
}

function expectNoSecret(text: string): void {
  for (const secret of SECRETS) expect(text).not.toContain(secret)
}

async function failure(promise: Promise<unknown>): Promise<MusicAccountError> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(MusicAccountError)
    const thrown = error as MusicAccountError
    expectNoSecret(`${thrown.message} ${String(thrown.stack)} ${JSON.stringify(thrown)}`)
    return thrown
  }
  throw new Error('expected a failure')
}

describe('Client IDs', () => {
  it('saves only a Client ID of the provider’s shape', async () => {
    const t = setup()
    expect(await t.accounts.saveClientId('spotify', 'nope')).toBe('invalid')
    expect(await t.accounts.saveClientId('spotify', GOOGLE_ID)).toBe('invalid')
    expect(await t.accounts.saveClientId('youtube', SPOTIFY_ID)).toBe('invalid')
    expect(await t.accounts.saveClientId('spotify', ` ${SPOTIFY_ID}\n`)).toBe('saved')
    expect(await t.accounts.saveClientId('youtube', GOOGLE_ID)).toBe('saved')
    expect(t.local.data.get(CLIENT_ID_KEYS.spotify)).toBe(SPOTIFY_ID)
    expect(t.accounts.getSnapshot().accounts.youtube.clientId).toBe(GOOGLE_ID)

    const again = setup({ local: t.local })
    await again.accounts.load()
    expect(again.accounts.getSnapshot().accounts.spotify.clientId).toBe(SPOTIFY_ID)
  })

  it('says when the device refuses to keep it', async () => {
    const t = setup()
    t.local.set = () => Promise.reject(new Error('quota'))
    expect(await t.accounts.saveClientId('spotify', SPOTIFY_ID)).toBe('storage')
  })
})

describe('connecting', () => {
  it('saves the open edits, writes the login down, then leaves for the authorize page', async () => {
    const order: string[] = []
    const t = setup({
      flush: () => {
        order.push('flush')
        return Promise.resolve(true)
      },
      leave: (url) => {
        order.push('leave')
        t.left.push(url)
      },
    })
    await t.accounts.saveClientId('spotify', SPOTIFY_ID)
    expect(await t.accounts.connect('spotify')).toBe('left')
    expect(order).toEqual(['flush', 'leave'])
    const url = new URL(t.left[0] ?? '')
    expect(url.origin + url.pathname).toBe('https://accounts.spotify.com/authorize')
    expect(url.searchParams.get('client_id')).toBe(SPOTIFY_ID)
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('scope')).toBe('playlist-read-private playlist-read-collaborative')
    const pending = JSON.parse(t.session.data.get(PENDING_KEY) ?? '{}') as Record<string, unknown>
    expect(pending['state']).toBe(url.searchParams.get('state'))
    expect(String(pending['verifier'])).toHaveLength(64)
    // The challenge is of the verifier written down, and the verifier itself never leaves.
    expect(t.left[0]).not.toContain(String(pending['verifier']))
    expect(t.calls).toEqual([])
  })

  it('asks Google for a token by redirect, with the read-only YouTube scope', async () => {
    const t = setup()
    await t.accounts.saveClientId('youtube', GOOGLE_ID)
    await t.accounts.connect('youtube')
    const url = new URL(t.left[0] ?? '')
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(url.searchParams.get('response_type')).toBe('token')
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/youtube.readonly')
    expect(url.searchParams.has('include_granted_scopes')).toBe(false)
  })

  it('does not leave when the edits could not be saved', async () => {
    const t = setup({ flush: () => Promise.resolve(false) })
    await t.accounts.saveClientId('spotify', SPOTIFY_ID)
    expect(await t.accounts.connect('spotify')).toBe('unsaved')
    expect(t.left).toEqual([])
    expect(t.session.data.has(PENDING_KEY)).toBe(false)
    const rejecting = setup({ flush: () => Promise.reject(new Error('disk')) })
    await rejecting.accounts.saveClientId('spotify', SPOTIFY_ID)
    expect(await rejecting.accounts.connect('spotify')).toBe('unsaved')
    expect(rejecting.left).toEqual([])
  })

  it('does not leave with the player off, without a Client ID or without session storage', async () => {
    const off = setup()
    await off.accounts.saveClientId('spotify', SPOTIFY_ID)
    off.setEnabled(false)
    expect(await off.accounts.connect('spotify')).toBe('off')
    expect(await setup().accounts.connect('spotify')).toBe('no-client-id')
    const noSession = setup({ session: null })
    await noSession.accounts.saveClientId('youtube', GOOGLE_ID)
    expect(await noSession.accounts.connect('youtube')).toBe('no-session-storage')
    for (const t of [off, noSession]) expect(t.left).toEqual([])
  })
})

describe('a login return', () => {
  it('exchanges Spotify’s code with the verifier, and keeps the tokens only under its key', async () => {
    const t = setup()
    await linkSpotify(t)
    const exchange = t.calls[0]
    expect(exchange?.url).toBe('https://accounts.spotify.com/api/token')
    expect(exchange?.init.method).toBe('POST')
    expect(exchange?.init.credentials).toBe('omit')
    const body = new URLSearchParams(exchange?.init.body as string)
    expect(body.get('grant_type')).toBe('authorization_code')
    expect(body.get('code')).toBe(CODE)
    expect(body.get('redirect_uri')).toBe(REDIRECT)
    expect(body.get('client_id')).toBe(SPOTIFY_ID)
    expect(body.get('code_verifier')).toHaveLength(64)

    for (const [key, written] of t.local.writes) {
      if (key !== ACCOUNT_KEYS.spotify) expectNoSecret(written)
    }
    expect(t.local.writes.filter(([key]) => key === ACCOUNT_KEYS.spotify)).toHaveLength(1)
    expectNoSecret(JSON.stringify(t.accounts.getSnapshot()))
    expectNoSecret(JSON.stringify([...t.session.data.entries()]))
    expect(t.accounts.getSnapshot().outcome).toEqual({ provider: 'spotify', kind: 'linked' })

    const again = setup({ local: t.local })
    await again.accounts.load()
    expect(again.accounts.getSnapshot().accounts.spotify.status).toBe('linked')
  })

  it.each([
    ['forged', (state: string | null) => `${state ?? ''}x`.slice(1)],
    ['missing', () => null],
  ])('rejects a %s state and stores nothing', async (_name, forge) => {
    const t = setup()
    const back = await startSpotify(t)
    if (!back.ok) throw new Error('unreachable')
    await t.accounts.completeReturn({ ...back, state: forge(back.state) })
    expect(t.calls).toEqual([])
    expect(t.local.data.has(ACCOUNT_KEYS.spotify)).toBe(false)
    expect(t.accounts.getSnapshot().outcome).toMatchObject({ kind: 'state', reason: 'unknown' })
  })

  it('rejects a replayed return', async () => {
    const t = setup()
    const back = await startSpotify(t)
    t.respond(json({ access_token: ACCESS, token_type: 'Bearer', expires_in: 3600 }))
    await t.accounts.completeReturn(back)
    await t.accounts.completeReturn(back)
    expect(t.calls).toHaveLength(1)
    expect(t.accounts.getSnapshot().outcome).toMatchObject({ kind: 'state', reason: 'reused' })
  })

  it('rejects an expired login and one for the other provider', async () => {
    const t = setup()
    const back = await startSpotify(t)
    t.setNow(T0 + 11 * 60_000)
    await t.accounts.completeReturn(back)
    expect(t.accounts.getSnapshot().outcome).toMatchObject({ kind: 'state', reason: 'expired' })

    t.setNow(T0)
    const second = await startSpotify(t)
    if (!second.ok) throw new Error('unreachable')
    await t.accounts.completeReturn({
      ok: true,
      provider: 'youtube',
      state: second.state,
      result: { kind: 'token', accessToken: YT_TOKEN, expiresIn: 3600, scope: null },
    })
    expect(t.accounts.getSnapshot().outcome).toMatchObject({
      kind: 'state',
      reason: 'wrong-provider',
    })
    expect(t.calls).toEqual([])
    expect(t.local.data.has(ACCOUNT_KEYS.youtube)).toBe(false)
  })

  it('discards a return that arrives with the player off, and a malformed one', async () => {
    const t = setup()
    const back = await startSpotify(t)
    t.setEnabled(false)
    await t.accounts.completeReturn(back)
    expect(t.accounts.getSnapshot().outcome).toEqual({ provider: 'spotify', kind: 'discarded' })
    expect(t.session.data.has(PENDING_KEY)).toBe(false)
    t.setEnabled(true)
    await t.accounts.completeReturn({ ok: false, reason: 'malformed' })
    expect(t.accounts.getSnapshot().outcome).toMatchObject({ kind: 'state', reason: 'malformed' })
    expect(t.calls).toEqual([])
    await t.accounts.completeReturn(null)
  })

  it.each([
    ['access_denied', 'denied'],
    ['invalid_client', 'invalid-client'],
    ['redirect_uri_mismatch', 'invalid-client'],
    ['server_error', 'unexpected'],
  ] as const)('names the provider’s %s', async (error, code) => {
    const t = setup()
    const back = await startSpotify(t)
    if (!back.ok) throw new Error('unreachable')
    await t.accounts.completeReturn({ ...back, result: { kind: 'error', error } })
    expect(t.accounts.getSnapshot().outcome).toEqual({
      provider: 'spotify',
      kind: 'failed',
      code,
    })
  })

  it.each([
    [json({ error: 'invalid_client', error_description: CODE }, 400), 'invalid-client'],
    [json({ error: 'invalid_grant' }, 400), 'code-rejected'],
    [json({ unexpected: true }), 'unexpected'],
    [new Response('<html>', { status: 200 }), 'unexpected'],
    [json({}, 503), 'unavailable'],
    [json({}, 429, { 'retry-after': '7' }), 'rate-limited'],
    [new TypeError('Failed to fetch'), 'offline'],
  ] as const)('reports a failed exchange (%#) without storing anything', async (answer, code) => {
    const t = setup()
    const back = await startSpotify(t)
    t.respond(answer)
    await t.accounts.completeReturn(back)
    expect(t.accounts.getSnapshot().outcome).toEqual({ provider: 'spotify', kind: 'failed', code })
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('unlinked')
    expect(t.local.data.has(ACCOUNT_KEYS.spotify)).toBe(false)
    expectNoSecret(JSON.stringify(t.accounts.getSnapshot()))
  })

  it('stores Google’s token, and refuses one without the scope', async () => {
    const t = setup()
    await linkYoutube(t)
    expect(t.accounts.getSnapshot().accounts.youtube.status).toBe('linked')
    expect(t.calls).toEqual([])
    for (const [key, written] of t.local.writes) {
      if (key !== ACCOUNT_KEYS.youtube) expectNoSecret(written)
    }

    const narrow = setup()
    await narrow.accounts.saveClientId('youtube', GOOGLE_ID)
    await narrow.accounts.connect('youtube')
    const state = new URL(narrow.left[0] ?? '').searchParams.get('state')
    await narrow.accounts.completeReturn({
      ok: true,
      provider: 'youtube',
      state,
      result: { kind: 'token', accessToken: YT_TOKEN, expiresIn: 3600, scope: 'email' },
    })
    expect(narrow.accounts.getSnapshot().outcome).toMatchObject({ kind: 'failed', code: 'scope' })
    expect(narrow.local.data.has(ACCOUNT_KEYS.youtube)).toBe(false)
  })

  it('reports a device store that refuses the link', async () => {
    const t = setup()
    const back = await startSpotify(t)
    t.local.set = () => Promise.reject(new Error('quota'))
    t.respond(json({ access_token: ACCESS, token_type: 'Bearer', expires_in: 3600 }))
    await t.accounts.completeReturn(back)
    expect(t.accounts.getSnapshot().outcome).toMatchObject({ kind: 'failed', code: 'storage' })
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('unlinked')
  })
})

describe('authorized requests', () => {
  it('sends nothing while the player is off, the account is unlinked or the address is foreign', async () => {
    const t = setup()
    expect((await failure(t.accounts.get('spotify', ME))).code).toBe('off')
    await linkSpotify(t)
    const before = t.calls.length
    t.setEnabled(false)
    expect((await failure(t.accounts.get('spotify', ME))).code).toBe('off')
    t.setEnabled(true)
    for (const url of [
      'https://evil.test/v1/me/playlists',
      'https://api.spotify.com.evil.test/v1/',
      'https://api.spotify.com/v2/me',
      'https://user:pw@api.spotify.com/v1/me',
      YT,
    ]) {
      expect((await failure(t.accounts.get('spotify', url))).code).toBe('off')
    }
    expect((await failure(t.accounts.get('youtube', YT))).code).toBe('off')
    expect(t.calls).toHaveLength(before)
  })

  it('sends the token only to the API, without cookies or referrer', async () => {
    const t = setup()
    await linkSpotify(t)
    t.respond(json(PAGE))
    expect(await t.accounts.get('spotify', ME)).toEqual(PAGE)
    const call = t.calls.at(-1)
    expect(call?.url).toBe(ME)
    expect(new Headers(call?.init.headers).get('authorization')).toBe(`Bearer ${ACCESS}`)
    expect(call?.init.credentials).toBe('omit')
    expect(call?.init.referrerPolicy).toBe('no-referrer')
  })

  it('refreshes shortly before expiry and stores the rotated refresh token', async () => {
    const t = setup()
    await linkSpotify(t)
    t.setNow(T0 + 3600_000 - 30_000)
    t.respond(
      json({
        access_token: ACCESS_2,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: REFRESH_2,
      }),
      json(PAGE),
    )
    await t.accounts.get('spotify', ME)
    const refresh = new URLSearchParams(t.calls.at(-2)?.init.body as string)
    expect(refresh.get('grant_type')).toBe('refresh_token')
    expect(refresh.get('refresh_token')).toBe(REFRESH)
    expect(refresh.get('client_id')).toBe(SPOTIFY_ID)
    expect(new Headers(t.calls.at(-1)?.init.headers).get('authorization')).toBe(
      `Bearer ${ACCESS_2}`,
    )
    expect(t.local.data.get(ACCOUNT_KEYS.spotify)).toMatchObject({
      accessToken: ACCESS_2,
      refreshToken: REFRESH_2,
    })

    // A refresh without a new refresh token keeps the one there is.
    t.setNow(T0 + 2 * 3600_000)
    t.respond(json({ access_token: ACCESS_3, token_type: 'Bearer', expires_in: 3600 }), json(PAGE))
    await t.accounts.get('spotify', ME)
    expect(t.local.data.get(ACCOUNT_KEYS.spotify)).toMatchObject({
      accessToken: ACCESS_3,
      refreshToken: REFRESH_2,
    })
  })

  it('shares one refresh between requests made at the same time', async () => {
    const t = setup()
    await linkSpotify(t)
    t.setNow(T0 + 3600_000)
    t.respond(
      json({ access_token: ACCESS_2, token_type: 'Bearer', expires_in: 3600 }),
      json(PAGE),
      json(PAGE),
    )
    await Promise.all([t.accounts.get('spotify', ME), t.accounts.get('spotify', ME)])
    expect(t.calls.filter((call) => call.url.includes('/api/token'))).toHaveLength(2) // exchange + 1
  })

  it('retries a 401 once after a refresh, and unlinks when it happens again', async () => {
    const t = setup()
    await linkSpotify(t)
    t.respond(
      json({}, 401),
      json({ access_token: ACCESS_2, token_type: 'Bearer', expires_in: 3600 }),
      json(PAGE),
    )
    expect(await t.accounts.get('spotify', ME)).toEqual(PAGE)

    t.respond(
      json({}, 401),
      json({ access_token: ACCESS_3, token_type: 'Bearer', expires_in: 3600 }),
      json({}, 401),
    )
    const thrown = await failure(t.accounts.get('spotify', ME))
    expect(thrown.code).toBe('expired')
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('unlinked')
    expect(t.local.data.has(ACCOUNT_KEYS.spotify)).toBe(false)
    const sent = t.calls.length
    await failure(t.accounts.get('spotify', ME))
    expect(t.calls).toHaveLength(sent)
  })

  it('unlinks when the refresh token was revoked', async () => {
    const t = setup()
    await linkSpotify(t)
    t.setNow(T0 + 3600_000)
    t.respond(json({ error: 'invalid_grant', error_description: REFRESH }, 400))
    expect((await failure(t.accounts.get('spotify', ME))).code).toBe('expired')
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('unlinked')
    expect(t.local.data.has(ACCOUNT_KEYS.spotify)).toBe(false)
  })

  it('unlinks an expired grant that has no refresh token', async () => {
    const t = setup()
    await linkSpotify(t, null)
    t.setNow(T0 + 3600_000)
    expect((await failure(t.accounts.get('spotify', ME))).code).toBe('expired')
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('unlinked')
  })

  it('keeps the link when a refresh fails for the network', async () => {
    const t = setup()
    await linkSpotify(t)
    t.setNow(T0 + 3600_000)
    t.respond(new TypeError('Failed to fetch'))
    expect((await failure(t.accounts.get('spotify', ME))).code).toBe('offline')
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('linked')
  })

  it('names a 403 from Spotify as an account not on the app’s list', async () => {
    const t = setup()
    await linkSpotify(t)
    t.respond(json({ error: { status: 403, message: 'User not registered' } }, 403))
    expect((await failure(t.accounts.get('spotify', ME))).code).toBe('not-allowed')
    expect(t.accounts.getSnapshot().accounts.spotify.problem).toBe('not-allowed')
    t.respond(json(PAGE))
    await t.accounts.get('spotify', ME)
    expect(t.accounts.getSnapshot().accounts.spotify.problem).toBeNull()
  })

  it('honours Retry-After on a 429 and sends nothing until then', async () => {
    const t = setup()
    await linkSpotify(t)
    t.respond(json({}, 429, { 'Retry-After': '20' }))
    const thrown = await failure(t.accounts.get('spotify', ME))
    expect(thrown.code).toBe('rate-limited')
    expect(thrown.retryAfter).toBe(20)
    expect(t.accounts.getSnapshot().accounts.spotify.retryAfter).toBe(20)
    const sent = t.calls.length
    t.setNow(T0 + 10_000)
    expect((await failure(t.accounts.get('spotify', ME))).retryAfter).toBe(10)
    expect(t.calls).toHaveLength(sent)
    t.setNow(T0 + 21_000)
    t.respond(json(PAGE))
    await t.accounts.get('spotify', ME)
    expect(t.calls).toHaveLength(sent + 1)
  })

  it.each([
    [json({}, 500), 'unavailable'],
    [json({}, 404), 'unexpected'],
    [new Response('x'.repeat(3 * 1024 * 1024)), 'unexpected'],
    [new Response('not json'), 'unexpected'],
    [new TypeError('Failed to fetch'), 'offline'],
  ] as const)('reports a failed request (%#)', async (answer, code) => {
    const t = setup()
    await linkSpotify(t)
    t.respond(answer)
    expect((await failure(t.accounts.get('spotify', ME))).code).toBe(code)
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('linked')
  })

  it('ends the YouTube link after its hour, and on a 401', async () => {
    const t = setup()
    await linkYoutube(t)
    t.respond(json({ kind: 'youtube#playlistListResponse', items: [] }))
    await t.accounts.get('youtube', YT)
    expect(new Headers(t.calls.at(-1)?.init.headers).get('authorization')).toBe(
      `Bearer ${YT_TOKEN}`,
    )
    t.respond(json({}, 401))
    expect((await failure(t.accounts.get('youtube', YT))).code).toBe('expired')
    expect(t.accounts.getSnapshot().accounts.youtube.status).toBe('ended')
    expect(t.local.data.get(ACCOUNT_KEYS.youtube)).toEqual({ v: 1, ended: true })

    const late = setup()
    await linkYoutube(late)
    late.setNow(T0 + 3600_000)
    expect((await failure(late.accounts.get('youtube', YT))).code).toBe('expired')
    expect(late.calls).toEqual([])
    const reloaded = setup({ local: late.local, now: () => T0 + 3600_000 })
    await reloaded.accounts.load()
    expect(reloaded.accounts.getSnapshot().accounts.youtube.status).toBe('ended')
  })

  it('marks the YouTube link ended when its timer fires', async () => {
    const scheduled: { run: () => void; delay: number }[] = []
    const t = setup({
      schedule: (run, delay) => {
        scheduled.push({ run, delay })
        return () => undefined
      },
    })
    await linkYoutube(t, 600)
    expect(scheduled.at(-1)?.delay).toBe(570_000)
    scheduled.at(-1)?.run()
    await vi.waitFor(() => {
      expect(t.accounts.getSnapshot().accounts.youtube.status).toBe('ended')
    })
    expectNoSecret(JSON.stringify([...t.local.data.values()]))
  })

  it('names YouTube’s quota and permission refusals', async () => {
    const t = setup()
    await linkYoutube(t)
    t.respond(json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403))
    expect((await failure(t.accounts.get('youtube', YT))).code).toBe('rate-limited')
    const u = setup()
    await linkYoutube(u)
    u.respond(json({ error: { errors: [{ reason: 'insufficientPermissions' }] } }, 403))
    expect((await failure(u.accounts.get('youtube', YT))).code).toBe('forbidden')
  })
})

describe('the device store', () => {
  it('drops a record it did not write, rather than send it anywhere', async () => {
    const t = setup()
    t.local.data.set(ACCOUNT_KEYS.spotify, { v: 1, accessToken: ACCESS, extra: 'x' })
    t.local.data.set(ACCOUNT_KEYS.youtube, 'nonsense')
    await t.accounts.load()
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('unlinked')
    expect(t.accounts.getSnapshot().accounts.youtube.status).toBe('unlinked')
    expect(t.local.data.has(ACCOUNT_KEYS.spotify)).toBe(false)
  })

  it('reads an unreadable store as nothing linked', async () => {
    const t = setup()
    t.local.get = () => Promise.reject(new Error('blocked'))
    await t.accounts.load()
    expect(t.accounts.getSnapshot()).toMatchObject({
      loaded: true,
      accounts: { spotify: { status: 'unlinked', clientId: null } },
    })
  })

  it('disconnects by deleting the tokens, and says where to revoke', async () => {
    const t = setup()
    await linkSpotify(t)
    await linkYoutube(t)
    expect(await t.accounts.disconnect('spotify')).toBe(true)
    expect(t.local.data.has(ACCOUNT_KEYS.spotify)).toBe(false)
    expect(t.accounts.getSnapshot().outcome).toEqual({ provider: 'spotify', kind: 'disconnected' })
    expect(await t.accounts.disconnect('youtube')).toBe(true)
    expect(t.local.data.has(ACCOUNT_KEYS.youtube)).toBe(false)
    expectNoSecret(JSON.stringify([...t.local.data.values()]))
    t.accounts.dismissOutcome()
    expect(t.accounts.getSnapshot().outcome).toBeNull()

    const broken = setup()
    broken.local.delete = () => Promise.reject(new Error('blocked'))
    expect(await broken.accounts.disconnect('spotify')).toBe(false)
  })

  it('follows another tab: its rotated tokens, and its disconnect', async () => {
    const t = setup()
    await linkSpotify(t)
    const other = setup({ local: t.local })
    await other.accounts.load()
    // The other tab refreshes first and gets a new refresh token.
    other.setNow(T0 + 3600_000)
    other.respond(
      json({
        access_token: ACCESS_2,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: REFRESH_2,
      }),
      json(PAGE),
    )
    await other.accounts.get('spotify', ME)
    // This tab starts from what is stored now: no refresh with the used-up token.
    t.setNow(T0 + 3600_000)
    t.respond(json(PAGE))
    await t.accounts.get('spotify', ME)
    expect(t.calls.filter((call) => call.url.includes('/api/token'))).toHaveLength(1)
    expect(new Headers(t.calls.at(-1)?.init.headers).get('authorization')).toBe(
      `Bearer ${ACCESS_2}`,
    )

    await other.accounts.disconnect('spotify')
    const sent = t.calls.length
    expect((await failure(t.accounts.get('spotify', ME))).code).toBe('off')
    expect(t.calls).toHaveLength(sent)
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('unlinked')
  })

  it('takes the next refresh token another tab stored when its own was refused', async () => {
    const t = setup()
    await linkSpotify(t)
    t.setNow(T0 + 3600_000)
    // Between this tab's read and its refresh, another tab rotated the tokens.
    const rotated = {
      v: 1,
      clientId: SPOTIFY_ID,
      accessToken: ACCESS_3,
      refreshToken: REFRESH_2,
      expiresAt: T0 + 2 * 3600_000,
    }
    const realGet = t.local.get.bind(t.local)
    let reads = 0
    t.local.get = <T>(key: string) => {
      reads += 1
      if (key === ACCOUNT_KEYS.spotify && reads > 1) t.local.data.set(key, rotated)
      return realGet<T>(key)
    }
    t.respond(json({ error: 'invalid_grant' }, 400), json(PAGE))
    await t.accounts.get('spotify', ME)
    expect(new Headers(t.calls.at(-1)?.init.headers).get('authorization')).toBe(
      `Bearer ${ACCESS_3}`,
    )
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('linked')
  })

  it('ends the link when another Client ID is saved', async () => {
    const t = setup()
    await linkSpotify(t)
    expect(await t.accounts.saveClientId('spotify', SPOTIFY_ID)).toBe('saved')
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('linked')
    expect(await t.accounts.saveClientId('spotify', 'f'.repeat(32))).toBe('saved')
    expect(t.accounts.getSnapshot().accounts.spotify.status).toBe('unlinked')
    expect(t.local.data.has(ACCOUNT_KEYS.spotify)).toBe(false)
  })

  it('tells its listeners, and stops when they leave', async () => {
    const t = setup()
    const heard = vi.fn()
    const stop = t.accounts.subscribe(heard)
    await t.accounts.saveClientId('spotify', SPOTIFY_ID)
    expect(heard).toHaveBeenCalled()
    stop()
    heard.mockClear()
    await t.accounts.saveClientId('youtube', GOOGLE_ID)
    expect(heard).not.toHaveBeenCalled()
  })
})
