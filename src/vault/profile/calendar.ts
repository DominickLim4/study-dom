// Local calendar days and hours of many instants, fast: the profile reads every event of the log
// (years of them) and needs each one's day and hour in the person's time zone. Formatting each
// instant with Intl is too slow for that, so the zone's UTC offset is found once per UTC day and
// reused for every instant of that day; a day on which the offset changes (a DST switch) is
// resolved per quarter hour, the granularity of every offset and switch in current zone rules.
// The results agree with dayOf in review-format (there is a test).

export const DAY_MS = 86_400_000
const QUARTER_MS = 900_000

/** Days since 1970-01-01 of a calendar date 'AAAA-MM-DD'. */
export function dayNumber(date: string): number {
  const [year, month, day] = date.split('-').map(Number)
  return Math.round(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1) / DAY_MS)
}

/** The calendar date 'AAAA-MM-DD' of a day number. */
export function dateOfDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10)
}

/** 0 for Sunday … 6 for Saturday. */
export function weekdayOf(day: number): number {
  return (((day + 4) % 7) + 7) % 7
}

export interface LocalTime {
  /** Days since 1970-01-01 of the local calendar date. */
  day: number
  /** 0–23, local. */
  hour: number
}

export interface LocalCalendar {
  readonly timeZone: string | undefined
  /** The local calendar day and hour of an instant (milliseconds since the epoch). */
  at(ms: number): LocalTime
  /** An instant of `hour`:00 local time on `day` (off by the gap when that hour does not exist). */
  instantOf(day: number, hour: number): number
}

const offsetFormats = new Map<string, Intl.DateTimeFormat>()

function zoneFormat(timeZone: string): Intl.DateTimeFormat {
  let format = offsetFormats.get(timeZone)
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    offsetFormats.set(timeZone, format)
  }
  return format
}

/** The zone's offset from UTC at `ms`, in milliseconds (local = UTC + offset). */
function exactOffset(timeZone: string | undefined, ms: number): number {
  if (timeZone === undefined) return -new Date(ms).getTimezoneOffset() * 60_000
  const parts: Record<string, number> = {}
  for (const part of zoneFormat(timeZone).formatToParts(new Date(ms))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value)
  }
  const local = Date.UTC(
    parts['year'] ?? 1970,
    (parts['month'] ?? 1) - 1,
    parts['day'] ?? 1,
    parts['hour'] ?? 0,
    parts['minute'] ?? 0,
    parts['second'] ?? 0,
  )
  return local - Math.floor(ms / 1000) * 1000
}

/**
 * A calendar of `timeZone` (IANA), or of the device's own zone when absent. Throws RangeError for
 * a zone name Intl does not know.
 */
export function localCalendar(timeZone?: string): LocalCalendar {
  if (timeZone !== undefined) zoneFormat(timeZone)
  /** UTC day → its offset, or null when the offset changes during that day. */
  const byDay = new Map<number, number | null>()
  const byQuarter = new Map<number, number>()

  const offsetAt = (ms: number): number => {
    const utcDay = Math.floor(ms / DAY_MS)
    let offset = byDay.get(utcDay)
    if (offset === undefined) {
      const start = exactOffset(timeZone, utcDay * DAY_MS)
      const end = exactOffset(timeZone, (utcDay + 1) * DAY_MS - 1)
      offset = start === end ? start : null
      byDay.set(utcDay, offset)
    }
    if (offset !== null) return offset
    const quarter = Math.floor(ms / QUARTER_MS)
    let exact = byQuarter.get(quarter)
    if (exact === undefined) {
      exact = exactOffset(timeZone, quarter * QUARTER_MS)
      byQuarter.set(quarter, exact)
    }
    return exact
  }

  return {
    timeZone,
    at(ms) {
      const local = ms + offsetAt(ms)
      const day = Math.floor(local / DAY_MS)
      return { day, hour: Math.floor((local - day * DAY_MS) / 3_600_000) }
    },
    instantOf(day, hour) {
      const wall = day * DAY_MS + hour * 3_600_000
      // Two rounds settle on the offset in force at that wall time (in a DST gap, an hour off).
      return wall - offsetAt(wall - offsetAt(wall))
    },
  }
}
