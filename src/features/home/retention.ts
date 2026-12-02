import type { DaySummary } from '@/vault'

// The retention line's layout: which days fit the width, and how heavy each mark is. Past days
// (today included) carry what was studied, weighted by focused minutes; the days after today
// carry the reviews forecast to fall due. Pure, so it can be tested at any width.

/** One day's column: the mark and the gap after it. */
export const DAY_SLOT_PX = 16
/** Fewer than this many days is not a line any more. */
export const MIN_DAYS = 14
/** The lightest visible weight of a studied day, so a day with no focus minutes still shows. */
export const STUDIED_FLOOR = 0.3
/** The lightest visible weight of a forecast day with at least one review. */
export const FORECAST_FLOOR = 0.15

export interface RetentionInput {
  today: string
  /** Oldest first, ending today. */
  days: readonly DaySummary[]
  /** From today, the reviews falling due each day (today's includes the overdue). */
  forecast: readonly { date: string; due: number }[]
}

export interface RetentionDay {
  date: string
  side: 'past' | 'today' | 'future'
  studied: boolean
  focusMinutes: number
  /** Reviews forecast to fall due that day (today: due now and later today). */
  due: number
  /** 0 to 1: how tall the mark is; 0 is drawn as an empty tick. */
  weight: number
}

export interface RetentionLayout {
  /** In order: the past, today (the hinge), then the future. */
  days: RetentionDay[]
  /** Nothing studied in the shown past and nothing forecast: a new vault. */
  empty: boolean
}

/** How many past days (today included) and future days fit `width` pixels. */
export function dayCounts(
  width: number,
  available: { past: number; future: number },
): { past: number; future: number } {
  const slots = Math.max(MIN_DAYS, Math.floor(width / DAY_SLOT_PX))
  const future = Math.min(available.future, Math.max(7, Math.round(slots * 0.3)))
  const past = Math.min(available.past, Math.max(1, slots - future))
  return { past, future }
}

export function retentionLayout(input: RetentionInput, width: number): RetentionLayout {
  const forecast = new Map(input.forecast.map((day) => [day.date, day.due]))
  const futureDays = input.forecast.filter((day) => day.date > input.today)
  const { past, future } = dayCounts(width, {
    past: input.days.length,
    future: futureDays.length,
  })
  const shownPast = input.days.slice(-past)
  const shownFuture = futureDays.slice(0, future)
  const maxMinutes = Math.max(0, ...shownPast.map((day) => day.focusMinutes))
  const maxDue = Math.max(0, ...shownFuture.map((day) => day.due))

  const pastWeight = (day: DaySummary) => {
    if (!day.studied && day.focusMinutes === 0) return 0
    if (maxMinutes === 0) return STUDIED_FLOOR
    return STUDIED_FLOOR + (1 - STUDIED_FLOOR) * (day.focusMinutes / maxMinutes)
  }
  const days: RetentionDay[] = shownPast.map((day) => ({
    date: day.date,
    side: day.date === input.today ? 'today' : 'past',
    studied: day.studied,
    focusMinutes: day.focusMinutes,
    due: day.date === input.today ? (forecast.get(day.date) ?? 0) : 0,
    weight: pastWeight(day),
  }))
  for (const day of shownFuture) {
    days.push({
      date: day.date,
      side: 'future',
      studied: false,
      focusMinutes: 0,
      due: day.due,
      weight:
        day.due === 0 || maxDue === 0
          ? 0
          : FORECAST_FLOOR + (1 - FORECAST_FLOOR) * (day.due / maxDue),
    })
  }
  const empty =
    shownPast.every((day) => !day.studied && day.focusMinutes === 0) &&
    input.forecast.every((day) => day.due === 0)
  return { days, empty }
}

/** The same facts as the drawing, as one sentence. */
export function retentionFacts(layout: RetentionLayout): {
  pastDays: number
  studiedDays: number
  focusMinutes: number
  futureDays: number
  forecastDue: number
} {
  const past = layout.days.filter((day) => day.side !== 'future')
  const future = layout.days.filter((day) => day.side === 'future')
  return {
    pastDays: past.length,
    studiedDays: past.filter((day) => day.studied).length,
    focusMinutes: past.reduce((sum, day) => sum + day.focusMinutes, 0),
    futureDays: future.length,
    forecastDue: future.reduce((sum, day) => sum + day.due, 0),
  }
}
