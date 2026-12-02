// The optional per-card timer of a study session, as plain data: how long the card has, how much
// of it is left, and whether it runs. Times are milliseconds of one monotonic clock (performance.now
// in the screen, any number in tests).

/** The choices offered before a session; 0 is no timer (the default). */
export const TIMER_CHOICES = [0, 10, 20, 30, 60] as const
export type TimerChoice = (typeof TIMER_CHOICES)[number]

export function isTimerChoice(value: unknown): value is TimerChoice {
  return (TIMER_CHOICES as readonly unknown[]).includes(value)
}

export interface CardTimer {
  /** The whole time of a card. */
  duration: number
  /** What was left when it last stopped (or the whole time, before it ran). */
  left: number
  /** When it last started running; null while paused. */
  since: number | null
}

/** A timer of `seconds` for a new card, running from `now`. */
export function startTimer(seconds: number, now: number): CardTimer {
  const duration = seconds * 1000
  return { duration, left: duration, since: now }
}

/** Time left at `now`, never below zero. */
export function timeLeft(timer: CardTimer, now: number): number {
  const left = timer.since === null ? timer.left : timer.left - (now - timer.since)
  return Math.max(0, left)
}

export function isRunning(timer: CardTimer): boolean {
  return timer.since !== null
}

export function pauseTimer(timer: CardTimer, now: number): CardTimer {
  if (timer.since === null) return timer
  return { ...timer, left: timeLeft(timer, now), since: null }
}

export function resumeTimer(timer: CardTimer, now: number): CardTimer {
  if (timer.since !== null || timer.left <= 0) return timer
  return { ...timer, since: now }
}

/** Whole seconds shown: 20 → 1 counts up, so the last second shows 1, not 0. */
export function secondsShown(timer: CardTimer, now: number): number {
  return Math.ceil(timeLeft(timer, now) / 1000)
}

/** The share of the time still left (1 at the start, 0 when out). */
export function shareLeft(timer: CardTimer, now: number): number {
  return timer.duration === 0 ? 0 : timeLeft(timer, now) / timer.duration
}
