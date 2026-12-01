import { afterEach, describe, expect, it } from 'vitest'
import { isCalendarDate, localDate } from './dates'

// H5: "today" follows the local clock. Node applies a new TZ as soon as it is set, so each case
// runs under zones on both sides of UTC, and the whole file also runs under a TZ set from outside.
const originalZone = process.env['TZ']
afterEach(() => {
  if (originalZone === undefined) delete process.env['TZ']
  else process.env['TZ'] = originalZone
})

function inZone<T>(zone: string, run: () => T): T {
  process.env['TZ'] = zone
  return run()
}

describe('localDate', () => {
  it('is the local calendar date around midnight, in any zone', () => {
    for (const zone of [
      'UTC',
      'America/Sao_Paulo',
      'Asia/Tokyo',
      'Pacific/Kiritimati',
      'Pacific/Pago_Pago',
    ]) {
      inZone(zone, () => {
        expect(localDate(new Date(2026, 11, 1, 23, 59, 59, 999)), zone).toBe('2026-12-01')
        expect(localDate(new Date(2026, 11, 2, 0, 0, 0, 0)), zone).toBe('2026-12-02')
        expect(localDate(new Date(2026, 0, 1, 0, 0)), zone).toBe('2026-01-01')
        expect(localDate(new Date(2025, 11, 31, 23, 59)), zone).toBe('2025-12-31')
      })
    }
  })

  it('gives the date of the zone, not of UTC, for one instant', () => {
    const instant = new Date('2026-12-01T23:30:00Z')
    expect(inZone('UTC', () => localDate(instant))).toBe('2026-12-01')
    expect(inZone('Asia/Tokyo', () => localDate(instant))).toBe('2026-12-02')
    expect(inZone('Pacific/Kiritimati', () => localDate(instant))).toBe('2026-12-02')
    expect(inZone('America/Sao_Paulo', () => localDate(instant))).toBe('2026-12-01')
    const early = new Date('2026-12-02T02:00:00Z')
    expect(inZone('America/Los_Angeles', () => localDate(early))).toBe('2026-12-01')
    expect(inZone('Pacific/Pago_Pago', () => localDate(early))).toBe('2026-12-01')
  })

  it('pads years, months and days', () => {
    expect(localDate(new Date(2027, 0, 5))).toBe('2027-01-05')
    const ancient = new Date(2026, 0, 1)
    ancient.setFullYear(987)
    expect(localDate(ancient)).toBe('0987-01-01')
  })
})

describe('isCalendarDate', () => {
  it('accepts dates that exist', () => {
    for (const date of ['2026-12-05', '2024-02-29', '2000-02-29', '0001-01-01', '9999-12-31']) {
      expect(isCalendarDate(date), date).toBe(true)
    }
  })

  it('refuses impossible or malformed dates', () => {
    for (const date of [
      '2026-13-45',
      '2026-02-30',
      '2026-02-29',
      '1900-02-29',
      '2026-04-31',
      '2026-00-10',
      '2026-01-00',
      '0000-01-01',
      '2026-1-05',
      '26-01-05',
      '2026-01-05T00:00',
      ' 2026-01-05',
      'amanhã',
      '',
      '２０２６-01-05',
    ]) {
      expect(isCalendarDate(date), date).toBe(false)
    }
  })
})
