import { describe, expect, it } from 'vitest'
import { dayOf } from '@/vault/review-format'
import { dateOfDay, dayNumber, localCalendar, weekdayOf } from './calendar'

const HOUR = 3_600_000

describe('localCalendar', () => {
  // Zones with DST switches at midnight (São Paulo until 2019), at 2:00 (New York), by half an
  // hour (Lord Howe), an offset of 5:45 (Kathmandu) and a far east one (Kiritimati, +14).
  const zones = [
    'America/Sao_Paulo',
    'America/New_York',
    'Australia/Lord_Howe',
    'Asia/Kathmandu',
    'Pacific/Kiritimati',
    'UTC',
  ]
  // Stretches around switches: Brazil's 2018 start (4 Nov, 00:00 → 01:00) and 2019 end
  // (17 Feb, 00:00 → 23:00 of the 16th); New York 2026 (8 Mar, 3 Nov); Lord Howe 2026 (5 Apr).
  const windows = [
    '2018-11-03T00:00:00Z',
    '2019-02-15T12:00:00Z',
    '2026-03-07T00:00:00Z',
    '2026-11-01T00:00:00Z',
    '2026-04-04T00:00:00Z',
  ]

  it('gives the same calendar day as dayOf, every 7 minutes across DST switches', () => {
    for (const zone of zones) {
      const calendar = localCalendar(zone)
      for (const start of windows) {
        const from = Date.parse(start)
        for (let ms = from; ms < from + 72 * HOUR; ms += 7 * 60_000) {
          expect(dateOfDay(calendar.at(ms).day), `${zone} ${new Date(ms).toISOString()}`).toBe(
            dayOf(ms, zone),
          )
        }
      }
    }
  })

  it('gives the local hour', () => {
    const saoPaulo = localCalendar('America/Sao_Paulo')
    expect(saoPaulo.at(Date.parse('2026-12-02T02:30:00Z'))).toEqual({
      day: dayNumber('2026-12-01'),
      hour: 23,
    })
    const kathmandu = localCalendar('Asia/Kathmandu')
    // 18:14 UTC is 23:59 in Kathmandu; a minute later it is the next day.
    expect(kathmandu.at(Date.parse('2026-12-01T18:14:00Z')).hour).toBe(23)
    expect(kathmandu.at(Date.parse('2026-12-01T18:15:00Z'))).toEqual({
      day: dayNumber('2026-12-02'),
      hour: 0,
    })
    // The night the clocks went back in Brazil, 23:30 happened twice; both are the 16th.
    const twice = [Date.parse('2019-02-17T01:30:00Z'), Date.parse('2019-02-17T02:30:00Z')]
    expect(twice.map((ms) => saoPaulo.at(ms))).toEqual([
      { day: dayNumber('2019-02-16'), hour: 23 },
      { day: dayNumber('2019-02-16'), hour: 23 },
    ])
  })

  it('uses the device zone when none is given', () => {
    const calendar = localCalendar()
    const ms = Date.parse('2026-07-01T12:00:00Z')
    expect(dateOfDay(calendar.at(ms).day)).toBe(dayOf(ms))
    expect(calendar.at(ms).hour).toBe(new Date(ms).getHours())
  })

  it('finds the instant of a local hour', () => {
    const calendar = localCalendar('America/Sao_Paulo')
    const day = dayNumber('2026-12-02')
    expect(new Date(calendar.instantOf(day, 12)).toISOString()).toBe('2026-12-02T15:00:00.000Z')
    expect(calendar.at(calendar.instantOf(day, 0))).toEqual({ day, hour: 0 })
  })

  it('refuses a zone Intl does not know', () => {
    expect(() => localCalendar('Marte/Base')).toThrow(RangeError)
  })
})

describe('day numbers', () => {
  it('go to and from dates, and know the weekday', () => {
    expect(dayNumber('1970-01-01')).toBe(0)
    expect(dateOfDay(dayNumber('2028-02-29'))).toBe('2028-02-29')
    expect(weekdayOf(dayNumber('2026-12-06'))).toBe(0) // a Sunday
    expect(weekdayOf(dayNumber('2026-12-05'))).toBe(6)
    expect(weekdayOf(dayNumber('1969-12-31'))).toBe(3)
  })
})
