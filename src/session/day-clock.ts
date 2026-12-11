import { useEffect, useState } from 'react'
import { localDate } from '@/vault'

/** What the day clock needs from its surroundings; the browser's by default, fakes in tests. */
export interface DayClockEnv {
  now: () => Date
  setTimer: (run: () => void, ms: number) => unknown
  clearTimer: (timer: unknown) => void
  /** Calls `listener` whenever the page becomes visible again; returns the unsubscribe. */
  onVisible: (listener: () => void) => () => void
}

/** Checks at least this often, so a clock change or a long sleep is caught soon after. */
const MAX_WAIT_MS = 60 * 60_000
/** A little past midnight, so the check never lands a hair before it. */
const PAST_MIDNIGHT_MS = 1000

function msToNextDay(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return next.getTime() - now.getTime() + PAST_MIDNIGHT_MS
}

export const browserDayClockEnv: DayClockEnv = {
  now: () => new Date(),
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => {
    clearTimeout(timer as ReturnType<typeof setTimeout>)
  },
  onVisible: (listener) => {
    const handler = () => {
      if (document.visibilityState === 'visible') listener()
    }
    document.addEventListener('visibilitychange', handler)
    window.addEventListener('focus', handler)
    return () => {
      document.removeEventListener('visibilitychange', handler)
      window.removeEventListener('focus', handler)
    }
  },
}

/**
 * Follows the local date: calls `onChange` with the new 'AAAA-MM-DD' when the day turns (a timer
 * set for just past midnight, checked at least hourly) or when the page comes back into view on
 * another day. `since` is the date the caller shows; a different one now is reported at once.
 * Returns the function that stops it.
 */
export function watchDay(
  onChange: (today: string) => void,
  env: DayClockEnv = browserDayClockEnv,
  since?: string,
): () => void {
  let today = since ?? localDate(env.now())
  let timer: unknown = null
  let stopped = false

  const check = () => {
    if (stopped) return
    const now = env.now()
    const current = localDate(now)
    if (current !== today) {
      today = current
      onChange(current)
    }
    schedule(now)
  }

  const schedule = (now: Date) => {
    if (timer !== null) env.clearTimer(timer)
    timer = env.setTimer(check, Math.min(msToNextDay(now), MAX_WAIT_MS))
  }

  const stopVisible = env.onVisible(check)
  check()
  return () => {
    stopped = true
    if (timer !== null) env.clearTimer(timer)
    stopVisible()
  }
}

/** Today's local date, 'AAAA-MM-DD'; follows midnight and a page shown again on another day. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDate(new Date()))
  // Given the date first shown: a day that turned before the effect ran is reported at once.
  const [shown] = useState(today)
  useEffect(() => watchDay(setToday, undefined, shown), [shown])
  return today
}
