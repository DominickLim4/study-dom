import { describe, expect, it } from 'vitest'
import { SPOTIFY, API_ORIGINS } from '@/features/music/accounts/providers'
import { PLAYER_ORIGINS } from '@/features/music/embed'
import { PLAYER_CONNECTIONS, PLAYER_FRAMES, webContentPolicy } from './content-policy'

const scripts = ['sha256-AAAA', 'sha256-BBBB']

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(';').map((part) => {
      const [name = '', ...values] = part.trim().split(/\s+/u)
      return [name, values]
    }),
  )
}

describe('the web content policy', () => {
  it('names exactly the origins the music player uses, and nothing else remote', () => {
    const policy = directives(webContentPolicy({ scripts }))

    for (const [name, values] of policy) {
      const remote = values.filter((value) => /^(https?|wss?):/u.test(value))
      if (name === 'frame-src') {
        expect(remote).toEqual(['https://open.spotify.com', 'https://www.youtube-nocookie.com'])
      } else if (name === 'connect-src') {
        expect(remote).toEqual([
          'https://accounts.spotify.com',
          'https://api.spotify.com',
          'https://www.googleapis.com',
        ])
      } else {
        expect(remote, name).toEqual([])
      }
    }
  })

  it('keeps its player origins in step with what the music feature loads and calls', () => {
    // The frames the player embeds, and every address a fetch of the linked accounts reaches:
    // Spotify's token exchange and both APIs. Google's login is a redirect of the page, no fetch.
    expect([...PLAYER_FRAMES].sort()).toEqual(Object.values(PLAYER_ORIGINS).sort())
    expect([...PLAYER_CONNECTIONS].sort()).toEqual(
      [...new Set([new URL(SPOTIFY.token).origin, ...Object.values(API_ORIGINS)])].sort(),
    )
  })

  it('has no wildcard source anywhere', () => {
    const policy = webContentPolicy({ scripts })

    expect(policy).not.toMatch(/\*/u)
    expect(policy).not.toMatch(/(^|\s)(https?|wss?):(\s|;|$)/u)
  })

  it('starts from nothing and lets the page talk only to itself and the player', () => {
    const policy = directives(webContentPolicy({ scripts }))

    expect(policy.get('default-src')).toEqual(["'none'"])
    expect(policy.get('connect-src')?.[0]).toBe("'self'")
    expect(policy.get('img-src')).toEqual(["'self'", 'data:', 'blob:'])
    expect(policy.get('manifest-src')).toEqual(["'self'"])
    expect(policy.get('object-src')).toEqual(["'none'"])
    expect(policy.get('base-uri')).toEqual(["'none'"])
    expect(policy.get('form-action')).toEqual(["'none'"])
  })

  it('allows the page its inline scripts by their hashes, never inline scripts in general', () => {
    const scriptSrc = directives(webContentPolicy({ scripts })).get('script-src') ?? []

    expect(scriptSrc).toContain("'self'")
    expect(scriptSrc).toContain("'sha256-AAAA'")
    expect(scriptSrc).toContain("'sha256-BBBB'")
    expect(scriptSrc).not.toContain("'unsafe-inline'")
  })

  it('runs no code made from text in the window: eval and blob: scripts stay in the runner frame', () => {
    const scriptSrc = directives(webContentPolicy({ scripts })).get('script-src') ?? []

    expect(scriptSrc).not.toContain("'unsafe-eval'")
    expect(scriptSrc).not.toContain('blob:')
    expect(scriptSrc).not.toContain('data:')
  })
})
