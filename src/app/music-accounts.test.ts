import { afterEach, describe, expect, it, vi } from 'vitest'
import { leaveForLogin } from './music-accounts'

// Where the music login takes the person: in a browser, this tab goes to the provider's page; in
// the installed app, the person's browser opens it (the app's window never leaves the app).

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('leaving for the music login', () => {
  it('goes there in this tab in a browser', () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    leaveForLogin(null)('https://accounts.spotify.com/authorize?x=1')
    expect(assign).toHaveBeenCalledWith('https://accounts.spotify.com/authorize?x=1')
  })

  it('opens the browser from the installed app, and the window stays', () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    const openInBrowser = vi.fn()
    leaveForLogin({ openInBrowser })('https://accounts.spotify.com/authorize?x=1')
    expect(openInBrowser).toHaveBeenCalledWith('https://accounts.spotify.com/authorize?x=1')
    expect(assign).not.toHaveBeenCalled()
  })
})
