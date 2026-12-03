import type { LogEvent } from './log/events'
import { addDays, dayOf } from './review-format'

// What the log says about studying, per local calendar day, for the retention line and the
// progress screen. Pure, from the merged log; no YAML, no FSRS: page code may import it.

/** Event types that mean something was studied that day. */
export const STUDY_EVENT_TYPES = [
  'attempt',
  'review',
  'lesson-done',
  'activity',
  'studied',
  'focus',
] as const

export const SUMMARY_DAYS = 120

/** True for an event that makes its day a day of study (see STUDY_EVENT_TYPES). */
export function isStudyEvent(event: LogEvent): boolean {
  return (STUDY_EVENT_TYPES as readonly string[]).includes(event.type)
}

/**
 * The study streak, the one rule for it: `current` is the run of consecutive days with study
 * ending today, or ending yesterday while today has none yet (a day only breaks the streak once it
 * is over); `longest` is the longest run ever. Days are 'AAAA-MM-DD' in one calendar.
 */
export function studyStreak(
  studied: ReadonlySet<string>,
  today: string,
): { current: number; longest: number } {
  let current = 0
  for (
    let day = studied.has(today) ? today : addDays(today, -1);
    studied.has(day);
    day = addDays(day, -1)
  ) {
    current++
  }
  let longest = 0
  for (const day of studied) {
    if (studied.has(addDays(day, -1))) continue
    let run = 0
    for (let next = day; studied.has(next); next = addDays(next, 1)) run++
    longest = Math.max(longest, run)
  }
  return { current, longest }
}

export interface DaySummary {
  /** 'AAAA-MM-DD' */
  date: string
  studied: boolean
  /** Focused minutes of the sessions that ended that day, rounded. */
  focusMinutes: number
}

export interface StudyTotals {
  /** Focused minutes of the sessions that ended in the period, rounded. */
  focusMinutes: number
  attempts: number
  /** Problems whose first solved attempt (ever) was in the period. */
  problemsSolved: number
  /** Review events (cards and problems). */
  reviews: number
  /** Lessons first marked done in the period. */
  lessonsDone: number
  /** Notes marked as studied in the period (each note once). */
  notesStudied: number
}

export interface StudySummary {
  now: string
  today: string
  /** Monday of this week, local. */
  weekStart: string
  /** The last `days` days, oldest first, ending today. */
  days: DaySummary[]
  totals: { today: StudyTotals; week: StudyTotals; all: StudyTotals }
  /**
   * current: consecutive days with study ending today, or ending yesterday while today has none
   * yet (a day only breaks the streak once it is over); longest: the longest run ever.
   */
  streak: { current: number; longest: number }
}

function emptyTotals(): StudyTotals {
  return {
    focusMinutes: 0,
    attempts: 0,
    problemsSolved: 0,
    reviews: 0,
    lessonsDone: 0,
    notesStudied: 0,
  }
}

/** Monday of the week of `date`. */
export function mondayOf(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  const weekday = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1)).getUTCDay()
  return addDays(date, -((weekday + 6) % 7))
}

/**
 * Days with study, focused minutes and totals from the merged log (see mergeEvents), at `now`, in
 * the calendar of `timeZone` (the local one when absent). An event belongs to the day of its `at`;
 * a focus session to the day it ended.
 */
export function summarizeStudy(
  events: readonly LogEvent[],
  now: Date,
  options: { timeZone?: string; days?: number } = {},
): StudySummary {
  const zone = options.timeZone
  const count = Math.max(1, Math.floor(options.days ?? SUMMARY_DAYS))
  const today = dayOf(now, zone)
  const weekStart = mondayOf(today)
  const weekEnd = addDays(weekStart, 6)
  const studied = new Set<string>()
  const focusMs = new Map<string, number>()
  const periods = { today: emptyTotals(), week: emptyTotals(), all: emptyTotals() }
  const focusTotals = { today: 0, week: 0, all: 0 }
  const firstSolved = new Map<string, string>()
  const firstDone = new Map<string, string>()
  const notes = { today: new Set<string>(), week: new Set<string>(), all: new Set<string>() }

  for (const event of events) {
    const day = dayOf(new Date(event.at), zone)
    if (isStudyEvent(event)) studied.add(day)
    const inPeriods = [
      'all' as const,
      ...(day >= weekStart && day <= weekEnd ? (['week'] as const) : []),
      ...(day === today ? (['today'] as const) : []),
    ]
    for (const period of inPeriods) {
      const totals = periods[period]
      if (event.type === 'attempt') totals.attempts++
      else if (event.type === 'review') totals.reviews++
      else if (event.type === 'focus') focusTotals[period] += event.durationMs
      else if (event.type === 'studied') notes[period].add(event.note)
    }
    if (event.type === 'focus') focusMs.set(day, (focusMs.get(day) ?? 0) + event.durationMs)
    if (event.type === 'attempt' && event.total > 0 && event.passed === event.total) {
      if (!firstSolved.has(event.problem)) firstSolved.set(event.problem, day)
    }
    if (event.type === 'lesson-done' && !firstDone.has(event.lesson))
      firstDone.set(event.lesson, day)
  }
  for (const period of ['today', 'week', 'all'] as const) {
    const inside = (day: string) =>
      period === 'all' || (period === 'week' ? day >= weekStart && day <= weekEnd : day === today)
    periods[period].focusMinutes = Math.round(focusTotals[period] / 60_000)
    periods[period].notesStudied = notes[period].size
    periods[period].problemsSolved = [...firstSolved.values()].filter(inside).length
    periods[period].lessonsDone = [...firstDone.values()].filter(inside).length
  }

  const days: DaySummary[] = []
  for (let back = count - 1; back >= 0; back--) {
    const date = addDays(today, -back)
    days.push({
      date,
      studied: studied.has(date),
      focusMinutes: Math.round((focusMs.get(date) ?? 0) / 60_000),
    })
  }

  return {
    now: now.toISOString(),
    today,
    weekStart,
    days,
    totals: periods,
    streak: studyStreak(studied, today),
  }
}
