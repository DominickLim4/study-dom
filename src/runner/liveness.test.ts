import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchSilence } from './liveness'

// The clock and the ticks are driven by hand: `tick(ms)` moves the clock, then lets the interval
// run once, as a thread that was busy for `ms` would.
let now = 0

beforeEach(() => {
  now = 0
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  vi.spyOn(performance, 'now').mockImplementation(() => now)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function tick(ms: number) {
  now += ms
  vi.advanceTimersToNextTimer()
}

describe('watchSilence', () => {
  it('reports a peer that stays silent for the limit', () => {
    const silent = vi.fn()
    watchSilence(5000, silent)
    for (let second = 0; second < 4; second += 1) tick(1000)
    expect(silent).not.toHaveBeenCalled()
    tick(1000)
    expect(silent).toHaveBeenCalledTimes(1)
  })

  it('starts over when the peer speaks', () => {
    const silent = vi.fn()
    const watch = watchSilence(5000, silent)
    for (let second = 0; second < 20; second += 1) {
      tick(1000)
      if (second % 3 === 0) watch.heard()
    }
    expect(silent).not.toHaveBeenCalled()
  })

  it('does not count a long freeze of this side as the peer’s silence', () => {
    const silent = vi.fn()
    watchSilence(5000, silent)
    // This thread was blocked for a minute: that counts for two ticks at most.
    tick(60_000)
    expect(silent).not.toHaveBeenCalled()
    tick(1000)
    tick(1000)
    expect(silent).not.toHaveBeenCalled()
    tick(1000)
    expect(silent).toHaveBeenCalledTimes(1)
  })

  it('stops watching', () => {
    const silent = vi.fn()
    watchSilence(2000, silent).stop()
    tick(1000)
    tick(1000)
    tick(1000)
    expect(silent).not.toHaveBeenCalled()
  })
})
