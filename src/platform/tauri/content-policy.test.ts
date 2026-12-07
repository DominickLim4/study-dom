import { describe, expect, it } from 'vitest'
import { desktopContentPolicy } from './content-policy'

const scripts = ['sha256-AAAA']

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(';').map((part) => {
      const [name = '', ...values] = part.trim().split(/\s+/u)
      return [name, values]
    }),
  )
}

describe('the desktop content policy', () => {
  it('reaches no remote origin except the music player frames', () => {
    const policy = directives(desktopContentPolicy({ scripts }))

    for (const [name, values] of policy) {
      const remote = values.filter((value) => /^(https?|wss?):/u.test(value))
      if (name === 'frame-src') {
        expect(remote).toEqual(['https://open.spotify.com', 'https://www.youtube-nocookie.com'])
      } else if (name === 'connect-src') {
        // The app's own calls into the shell, never leaving the computer.
        expect(remote).toEqual(['http://ipc.localhost'])
      } else {
        expect(remote, name).toEqual([])
      }
    }
  })

  it('starts from nothing and lets the page talk only to itself and the app', () => {
    const policy = directives(desktopContentPolicy({ scripts }))

    expect(policy.get('default-src')).toEqual(["'none'"])
    expect(policy.get('connect-src')).toEqual(["'self'", 'ipc:', 'http://ipc.localhost'])
    expect(policy.get('object-src')).toEqual(["'none'"])
    expect(policy.get('base-uri')).toEqual(["'none'"])
    expect(policy.get('form-action')).toEqual(["'none'"])
  })

  it('allows the code runner frame script by its hash, never inline scripts in general', () => {
    const scriptSrc = directives(desktopContentPolicy({ scripts })).get('script-src') ?? []

    expect(scriptSrc).toContain("'self'")
    expect(scriptSrc).toContain("'sha256-AAAA'")
    expect(scriptSrc).not.toContain("'unsafe-inline'")
  })

  it('lets the development server push updates, and only in development', () => {
    const dev = directives(desktopContentPolicy({ scripts, devServer: 'localhost:1420' }))
    const built = directives(desktopContentPolicy({ scripts }))

    expect(dev.get('connect-src')).toContain('ws://localhost:1420')
    expect(built.get('connect-src')?.some((value) => value.startsWith('ws:'))).toBe(false)
  })
})
