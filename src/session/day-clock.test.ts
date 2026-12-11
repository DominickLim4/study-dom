import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { browserDayClockEnv, watchDay, type DayClockEnv } from './day-clock'

// A fake clock: vitest's timers move Date and setTimeout together; visibility is fired by hand.
function fakeEnv() {
  const visible = new Set<() => void>()
  const env: DayClockEnv = {
    now: () => new Date(),
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (timer) => {
      clearTimeout(timer as ReturnType<typeof setTimeout>)
    },
    onVisible: (listener) => {
      visible.add(listener)
      return () => visible.delete(listener)
    },
  }
  return {
    env,
    show: () => {
      for (const listener of visible) listener()
    },
    listeners: () => visible.size,
  }
}

describe('watchDay', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reports the new local date just after midnight, and nothing before', () => {
    vi.setSystemTime(new Date(2026, 11, 1, 23, 59, 0))
    const { env } = fakeEnv()
    const days: string[] = []
    const stop = watchDay((today) => days.push(today), env)

    vi.advanceTimersByTime(59_000)
    expect(days).toEqual([])
    vi.advanceTimersByTime(2_000)
    expect(days).toEqual(['2026-12-02'])

    // The next midnight too, a whole day later.
    vi.advanceTimersByTime(24 * 3_600_000)
    expect(days).toEqual(['2026-12-02', '2026-12-03'])
    stop()
  })

  it('checks again when the page comes back into view on another day', () => {
    vi.setSystemTime(new Date(2026, 11, 1, 22, 0, 0))
    const { env, show } = fakeEnv()
    const days: string[] = []
    const stop = watchDay((today) => days.push(today), env)

    show()
    expect(days).toEqual([])
    // A laptop asleep overnight: its timers did not run, the clock moved.
    vi.setSystemTime(new Date(2026, 11, 3, 8, 0, 0))
    show()
    expect(days).toEqual(['2026-12-03'])
    stop()
  })

  it('reports at once a day that turned before it started', () => {
    vi.setSystemTime(new Date(2026, 11, 2, 0, 0, 5))
    const { env } = fakeEnv()
    const days: string[] = []
    const stop = watchDay((today) => days.push(today), env, '2026-12-01')
    expect(days).toEqual(['2026-12-02'])
    stop()
  })

  it('stops its timer and its listener', () => {
    vi.setSystemTime(new Date(2026, 11, 1, 23, 59, 59))
    const { env, show, listeners } = fakeEnv()
    const days: string[] = []
    const stop = watchDay((today) => days.push(today), env)
    expect(listeners()).toBe(1)
    stop()
    expect(listeners()).toBe(0)
    vi.advanceTimersByTime(3_600_000)
    show()
    expect(days).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('the browser environment', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('hears the page become visible or focused, and stops hearing it', () => {
    const doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' })
    const win = new EventTarget()
    vi.stubGlobal('document', doc)
    vi.stubGlobal('window', win)
    const heard: string[] = []
    const stop = browserDayClockEnv.onVisible(() => heard.push(doc.visibilityState))

    doc.dispatchEvent(new Event('visibilitychange'))
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    win.dispatchEvent(new Event('focus'))
    expect(heard).toEqual(['visible', 'visible'])

    stop()
    win.dispatchEvent(new Event('focus'))
    expect(heard).toHaveLength(2)
  })

  it('reads the real clock and real timers', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 1, 12))
    expect(browserDayClockEnv.now().getDate()).toBe(1)
    const ran: number[] = []
    const timer = browserDayClockEnv.setTimer(() => ran.push(1), 10)
    browserDayClockEnv.clearTimer(timer)
    vi.advanceTimersByTime(20)
    expect(ran).toEqual([])
  })
})
