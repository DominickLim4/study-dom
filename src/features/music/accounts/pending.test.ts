import { describe, expect, it } from 'vitest'
import {
  PENDING_KEY,
  PENDING_LIFETIME_MS,
  USED_KEY,
  forgetLogin,
  rememberLogin,
  takeLogin,
  type PendingLogin,
  type SyncStore,
} from './pending'

function memoryStore(): SyncStore & { data: Map<string, string> } {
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

const STATE = 'A'.repeat(43)
const OTHER = 'B'.repeat(43)
const T0 = 1_800_000_000_000

const login = (change: Partial<PendingLogin> = {}): PendingLogin => ({
  provider: 'spotify',
  state: STATE,
  verifier: 'v'.repeat(64),
  clientId: '0123456789abcdef0123456789abcdef',
  redirectUri: 'https://example.test/app/',
  createdAt: T0,
  ...change,
})

describe('the login in progress', () => {
  it('accepts the same provider and state once, within ten minutes', () => {
    const store = memoryStore()
    expect(rememberLogin(store, login())).toBe(true)
    const check = takeLogin(store, { provider: 'spotify', state: STATE }, T0 + 60_000)
    expect(check).toEqual({ ok: true, login: login() })
    expect(store.data.has(PENDING_KEY)).toBe(false)
  })

  it('rejects a state that was never written down', () => {
    const store = memoryStore()
    expect(takeLogin(store, { provider: 'spotify', state: STATE }, T0)).toEqual({
      ok: false,
      reason: 'unknown',
    })
    rememberLogin(store, login())
    expect(takeLogin(store, { provider: 'spotify', state: OTHER }, T0)).toEqual({
      ok: false,
      reason: 'unknown',
    })
  })

  it('rejects a missing or malformed state, and takes the login out anyway', () => {
    const store = memoryStore()
    rememberLogin(store, login())
    expect(takeLogin(store, { provider: 'spotify', state: null }, T0)).toEqual({
      ok: false,
      reason: 'unknown',
    })
    expect(store.data.has(PENDING_KEY)).toBe(false)
    rememberLogin(store, login())
    expect(takeLogin(store, { provider: 'spotify', state: '<script>' }, T0)).toEqual({
      ok: false,
      reason: 'unknown',
    })
  })

  it('names a replay as reused, even after a new login started', () => {
    const store = memoryStore()
    rememberLogin(store, login())
    expect(takeLogin(store, { provider: 'spotify', state: STATE }, T0).ok).toBe(true)
    expect(takeLogin(store, { provider: 'spotify', state: STATE }, T0)).toEqual({
      ok: false,
      reason: 'reused',
    })
    rememberLogin(store, login({ state: OTHER }))
    expect(takeLogin(store, { provider: 'spotify', state: STATE }, T0)).toEqual({
      ok: false,
      reason: 'reused',
    })
    // The replay also took the new login out: it cannot be used either.
    expect(takeLogin(store, { provider: 'spotify', state: OTHER }, T0).ok).toBe(false)
  })

  it('rejects a login older than ten minutes, or from the future', () => {
    const store = memoryStore()
    rememberLogin(store, login())
    expect(
      takeLogin(store, { provider: 'spotify', state: STATE }, T0 + PENDING_LIFETIME_MS + 1),
    ).toEqual({ ok: false, reason: 'expired' })
    rememberLogin(store, login())
    expect(takeLogin(store, { provider: 'spotify', state: STATE }, T0 - 1)).toEqual({
      ok: false,
      reason: 'expired',
    })
  })

  it('rejects a return from the other provider', () => {
    const store = memoryStore()
    rememberLogin(store, login({ provider: 'youtube', verifier: null }))
    expect(takeLogin(store, { provider: 'spotify', state: STATE }, T0)).toEqual({
      ok: false,
      reason: 'wrong-provider',
    })
  })

  it('treats a tampered record as no login at all', () => {
    const store = memoryStore()
    store.setItem(PENDING_KEY, JSON.stringify({ ...login(), extra: 1 }))
    expect(takeLogin(store, { provider: 'spotify', state: STATE }, T0).ok).toBe(false)
    store.setItem(PENDING_KEY, '{not json')
    expect(takeLogin(store, { provider: 'spotify', state: STATE }, T0).ok).toBe(false)
    store.setItem(USED_KEY, '"nonsense"')
    rememberLogin(store, login())
    expect(takeLogin(store, { provider: 'spotify', state: STATE }, T0).ok).toBe(true)
  })

  it('says so when the storage refuses, and forgets on request', () => {
    const refusing: SyncStore = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(rememberLogin(refusing, login())).toBe(false)
    expect(takeLogin(refusing, { provider: 'spotify', state: STATE }, T0).ok).toBe(false)
    forgetLogin(refusing)
    const store = memoryStore()
    rememberLogin(store, login())
    forgetLogin(store)
    expect(store.data.has(PENDING_KEY)).toBe(false)
    expect(rememberLogin(store, login({ state: 'short' }))).toBe(false)
  })
})
