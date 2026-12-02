import { describe, expect, it } from 'vitest'
import { captureLoginReturn, readLoginReturn, type ReturnCapture } from './login-return'

const APP = 'https://example.test/study-dom/'
const STATE = 'S'.repeat(43)
const CODE = 'AQD_code-from.spotify~1'
const TOKEN = 'ya29.a0Af_fake-token'

function value(capture: ReturnCapture) {
  if (!capture.found) throw new Error('no return found')
  return capture.value
}

describe('readLoginReturn', () => {
  it('finds nothing in an ordinary address, a route or the development pages', () => {
    expect(readLoginReturn(APP)).toEqual({ found: false })
    expect(readLoginReturn(`${APP}#/configuracoes/musica`)).toEqual({ found: false })
    expect(readLoginReturn(`${APP}#/notes/a%20b.md`)).toEqual({ found: false })
    expect(readLoginReturn(`${APP}?state=first-run`)).toEqual({ found: false })
    expect(readLoginReturn(`${APP}#section`)).toEqual({ found: false })
    expect(readLoginReturn('not a url')).toEqual({ found: false })
  })

  it("reads Spotify's code and state from the query, and cleans the whole address", () => {
    const capture = readLoginReturn(`${APP}?code=${CODE}&state=${STATE}#/notes`)
    expect(capture).toEqual({
      found: true,
      cleanUrl: APP,
      value: { ok: true, provider: 'spotify', state: STATE, result: { kind: 'code', code: CODE } },
    })
  })

  it("reads Spotify's error", () => {
    expect(value(readLoginReturn(`${APP}?error=access_denied&state=${STATE}`))).toEqual({
      ok: true,
      provider: 'spotify',
      state: STATE,
      result: { kind: 'error', error: 'access_denied' },
    })
  })

  it("reads Google's token from the fragment", () => {
    const href = `${APP}#access_token=${TOKEN}&token_type=Bearer&expires_in=3599&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fyoutube.readonly&state=${STATE}`
    expect(readLoginReturn(href)).toEqual({
      found: true,
      cleanUrl: APP,
      value: {
        ok: true,
        provider: 'youtube',
        state: STATE,
        result: {
          kind: 'token',
          accessToken: TOKEN,
          expiresIn: 3599,
          scope: 'https://www.googleapis.com/auth/youtube.readonly',
        },
      },
    })
    expect(value(readLoginReturn(`${APP}#error=access_denied&state=${STATE}`))).toEqual({
      ok: true,
      provider: 'youtube',
      state: STATE,
      result: { kind: 'error', error: 'access_denied' },
    })
  })

  it('keeps a missing state as null, for the check to reject', () => {
    expect(value(readLoginReturn(`${APP}?code=${CODE}`))).toMatchObject({ ok: true, state: null })
    expect(value(readLoginReturn(`${APP}#access_token=${TOKEN}`))).toMatchObject({
      ok: true,
      state: null,
      result: { expiresIn: 3600 },
    })
  })

  it('ignores extra parameters but cleans them out of the address', () => {
    const capture = readLoginReturn(`${APP}?code=${CODE}&state=${STATE}&utm=x&next=%2F%2Fevil`)
    expect(capture).toMatchObject({ found: true, cleanUrl: APP, value: { ok: true } })
  })

  it.each([
    ['a repeated code', `?code=${CODE}&code=other&state=${STATE}`],
    ['a repeated state', `?code=${CODE}&state=${STATE}&state=${STATE}`],
    ['a code and an error', `?code=${CODE}&error=access_denied&state=${STATE}`],
    ['a code of other characters', `?code=%3Cscript%3E&state=${STATE}`],
    ['an empty code', `?code=&state=${STATE}`],
    ['a huge code', `?code=${'a'.repeat(3000)}&state=${STATE}`],
    ['a huge state', `?code=${CODE}&state=${'s'.repeat(300)}`],
    ['a huge query', `?code=${CODE}&state=${STATE}&pad=${'p'.repeat(20_000)}`],
    ['an error of other characters', `?error=Bad%20Thing&state=${STATE}`],
    ['both a query and a fragment', `?code=${CODE}&state=${STATE}#access_token=${TOKEN}`],
    ['a repeated token', `#access_token=${TOKEN}&access_token=${TOKEN}&state=${STATE}`],
    ['a token of other characters', `#access_token=%22%3E%3Cimg&state=${STATE}`],
    ['a token type other than Bearer', `#access_token=${TOKEN}&token_type=mac&state=${STATE}`],
    ['a lifetime that is not a number', `#access_token=${TOKEN}&expires_in=1e9&state=${STATE}`],
    ['a lifetime of zero', `#access_token=${TOKEN}&expires_in=0&state=${STATE}`],
    ['a lifetime of days', `#access_token=${TOKEN}&expires_in=999999&state=${STATE}`],
    ['a huge scope', `#access_token=${TOKEN}&scope=${'s'.repeat(3000)}&state=${STATE}`],
    ['a token and an error', `#access_token=${TOKEN}&error=access_denied&state=${STATE}`],
    ['only a state in the fragment', `#state=${STATE}`],
  ])('calls %s malformed, and still cleans the address', (_name, suffix) => {
    expect(readLoginReturn(`${APP}${suffix}`)).toEqual({
      found: true,
      cleanUrl: APP,
      value: { ok: false, reason: 'malformed' },
    })
  })

  it('takes a token aimed at the hash router out before the router can see it', () => {
    // A link crafted to look like a route but carrying a token: not a route, so a return.
    const capture = readLoginReturn(`${APP}#access_token=${TOKEN}&state=/configuracoes`)
    expect(capture).toMatchObject({ found: true, cleanUrl: APP })
  })
})

describe('captureLoginReturn', () => {
  it('replaces the address before handing the return back', () => {
    let address = `${APP}?code=${CODE}&state=${STATE}`
    const seen: string[] = []
    const result = captureLoginReturn(
      {
        href: () => address,
        replace: (url) => {
          seen.push(url)
          address = url
        },
      },
      '#/configuracoes/musica',
    )
    expect(seen).toEqual([`${APP}#/configuracoes/musica`])
    expect(address).not.toContain(CODE)
    expect(result).toMatchObject({ ok: true, provider: 'spotify' })
  })

  it('leaves an ordinary address alone', () => {
    const replaced: string[] = []
    const result = captureLoginReturn(
      {
        href: () => `${APP}#/notes`,
        replace: (url) => {
          replaced.push(url)
        },
      },
      '#/configuracoes/musica',
    )
    expect(result).toBeNull()
    expect(replaced).toEqual([])
  })
})
