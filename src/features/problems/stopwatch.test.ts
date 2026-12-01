import { describe, expect, it } from 'vitest'
import { Stopwatch, formatElapsed } from './stopwatch'

function clock() {
  let time = 1_000_000
  return {
    now: () => time,
    advance(ms: number) {
      time += ms
    },
  }
}

describe('Stopwatch', () => {
  it('stays at zero until first used, then counts', () => {
    const c = clock()
    const watch = new Stopwatch(c.now)
    c.advance(5000)
    expect(watch.state).toBe('idle')
    expect(watch.elapsed()).toBe(0)
    watch.touch()
    c.advance(1500)
    expect(watch.state).toBe('running')
    expect(watch.elapsed()).toBe(1500)
  })

  it('does not count while paused, and touching does not resume a pause', () => {
    const c = clock()
    const watch = new Stopwatch(c.now)
    watch.touch()
    c.advance(1000)
    watch.pause()
    c.advance(60_000)
    watch.touch()
    expect(watch.state).toBe('paused')
    expect(watch.elapsed()).toBe(1000)
    watch.toggle()
    c.advance(500)
    expect(watch.elapsed()).toBe(1500)
    watch.toggle()
    expect(watch.state).toBe('paused')
  })

  it('resets to idle and tells its listeners', () => {
    const c = clock()
    const watch = new Stopwatch(c.now)
    let calls = 0
    const stop = watch.subscribe(() => calls++)
    watch.touch()
    watch.touch()
    c.advance(10)
    watch.reset()
    expect(watch.state).toBe('idle')
    expect(watch.elapsed()).toBe(0)
    expect(calls).toBe(2)
    stop()
    watch.touch()
    expect(calls).toBe(2)
  })

  it('formats minutes and hours', () => {
    expect(formatElapsed(0)).toBe('00:00')
    expect(formatElapsed(249_999)).toBe('04:09')
    expect(formatElapsed(3_723_000)).toBe('1:02:03')
    expect(formatElapsed(-5)).toBe('00:00')
  })
})
