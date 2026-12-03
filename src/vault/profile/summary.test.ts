import { ulid } from 'ulid'
import { describe, expect, it } from 'vitest'
import { LOG_VERSION, checkEvent, type LogEvent } from '@/vault/log/events'
import { mergeEvents } from '@/vault/log/log'
import { buildProfileModel, NO_FACTS } from './model'
import {
  GRID_WEEKS,
  HISTORY_PAGE,
  activityGrid,
  historyPage,
  profileSummary,
  type HistoryItem,
} from './summary'

const DEVICE = 'mac-a1'

function review(at: string, item = 'c1'): LogEvent {
  return checkEvent({
    v: LOG_VERSION,
    id: ulid(Date.parse(at)),
    at,
    device: DEVICE,
    type: 'review',
    item,
    kind: 'card',
    rating: 3,
  })
}

function focus(at: string, minutes: number, subject?: object): LogEvent {
  return checkEvent({
    v: LOG_VERSION,
    id: ulid(Date.parse(at)),
    at,
    device: DEVICE,
    type: 'focus',
    startedAt: new Date(Date.parse(at) - minutes * 60_000).toISOString(),
    durationMs: minutes * 60_000,
    ...(subject === undefined ? {} : { subject }),
  })
}

describe('activityGrid', () => {
  it('covers 53 weeks from a Sunday to today, one cell per day', () => {
    const model = buildProfileModel([], NO_FACTS, 'UTC')
    // Thursday 3 December 2026.
    const grid = activityGrid(model, '2026-12-03')
    expect(grid.weeks).toBe(GRID_WEEKS)
    expect(grid.start).toBe('2025-11-30')
    expect(grid.cells[0]).toMatchObject({ date: '2025-11-30', weekday: 0, week: 0, level: 0 })
    expect(grid.cells.at(-1)).toMatchObject({ date: '2026-12-03', weekday: 4, week: 52 })
    expect(grid.cells).toHaveLength(52 * 7 + 5)
    expect(grid).toMatchObject({ activeDays: 0, max: 0, thresholds: [0, 0, 0] })
  })

  it('maps day values to levels by the quartiles of the active days', () => {
    // Values 1, 2, …, 8 on eight days (each review is worth 2 points: 2, 4, … 16).
    const events: LogEvent[] = []
    for (let day = 1; day <= 8; day++) {
      for (let count = 0; count < day; count++) {
        events.push(review(`2026-11-${String(10 + day)}T1${String(count)}:00:00.000Z`))
      }
    }
    const model = buildProfileModel(mergeEvents([events]).events, NO_FACTS, 'UTC')
    const grid = activityGrid(model, '2026-12-03')
    expect(grid.thresholds).toEqual([4, 8, 12])
    const levels = grid.cells.filter((cell) => cell.value > 0).map((cell) => cell.level)
    expect(levels).toEqual([1, 1, 2, 2, 3, 3, 4, 4])
    const busiest = grid.cells.find((cell) => cell.date === '2026-11-18')
    expect(busiest).toMatchObject({ value: 16, level: 4, stats: { reviews: 8, points: 16 } })
    expect(grid.max).toBe(16)
  })

  it('puts an event on its local day, across midnight and DST', () => {
    // New York left DST on 1 November 2026 at 2:00 (back to 1:00). 03:59 UTC on the 1st is 23:59
    // of 31 October (EDT); 05:30 UTC is 01:30 of the 1st; 04:59 UTC on the 2nd is 23:59 of the 1st
    // (EST now) and 05:00 UTC midnight of the 2nd. It began DST on 8 March at 2:00: 04:59 UTC that
    // day was still 23:59 of the 7th.
    const events = mergeEvents([
      [
        review('2026-11-01T03:59:00.000Z', 'a'),
        review('2026-11-01T05:30:00.000Z', 'b'),
        review('2026-11-02T04:59:00.000Z', 'c'),
        review('2026-11-02T05:00:00.000Z', 'd'),
        review('2026-03-08T04:59:00.000Z', 'e'),
      ],
    ]).events
    const model = buildProfileModel(events, NO_FACTS, 'America/New_York')
    const grid = activityGrid(model, '2026-12-03')
    const reviewsOn = (date: string) =>
      grid.cells.find((cell) => cell.date === date)?.stats?.reviews ?? 0
    expect(reviewsOn('2026-10-31')).toBe(1)
    expect(reviewsOn('2026-11-01')).toBe(2)
    expect(reviewsOn('2026-11-02')).toBe(1)
    expect(reviewsOn('2026-03-07')).toBe(1)
    // The cells are calendar days, not 24-hour spans: no day is missing or doubled.
    const dates = grid.cells.map((cell) => cell.date)
    expect(new Set(dates).size).toBe(dates.length)
    expect(dates).toContain('2026-03-08')
    expect(dates).toContain('2026-11-01')
  })
})

describe('profileSummary', () => {
  it('gives totals, level, the series and today in the time zone', () => {
    const events = mergeEvents([
      [focus('2026-12-02T01:00:00.000Z', 30), review('2026-12-02T12:00:00.000Z')],
    ]).events
    const model = buildProfileModel(events, NO_FACTS, 'America/Sao_Paulo')
    const summary = profileSummary(model, new Date('2026-12-02T02:00:00Z'))
    expect(summary).toMatchObject({
      today: '2026-12-01',
      timeZone: 'America/Sao_Paulo',
      rulesVersion: 1,
      totals: { focusSessions: 1, focusMinutes: 30, reviews: 1, points: 32, studyDays: 2 },
      level: { level: 1, points: 32 },
    })
    expect(summary.series.map((day) => [day.date, day.focusMinutes, day.reviews])).toEqual([
      ['2026-12-01', 30, 0],
      ['2026-12-02', 0, 1],
    ])
  })
})

describe('historyPage', () => {
  const events = mergeEvents([
    [
      focus('2026-12-01T10:00:00.000Z', 25, { kind: 'note', id: 'N1' }),
      focus('2026-12-01T11:00:00.000Z', 10),
      ...Array.from({ length: 5 }, (_, index) =>
        review(`2026-12-02T1${String(index)}:00:00.000Z`, `card-${String(index)}`),
      ),
    ],
  ]).events
  const model = buildProfileModel(events, NO_FACTS, 'UTC')
  const titles = (item: HistoryItem) =>
    item.kind === 'note' && item.id === 'N1'
      ? { title: 'Grafos', path: 'notas/Grafos.md' }
      : item.kind === 'card' && item.id === 'card-4'
        ? { title: 'O que é um heap?' }
        : null

  it('reads newest first, grouped by day, with titles and points, a page at a time', () => {
    const first = historyPage(model, titles, { limit: 4 })
    expect(first.total).toBe(7)
    expect(first.days.map((day) => [day.date, day.entries.length])).toEqual([['2026-12-02', 4]])
    expect(first.days[0]?.entries[0]).toMatchObject({
      label: 'Revisão de cartão',
      item: { kind: 'card', id: 'card-4', title: 'O que é um heap?' },
      points: 2,
      awards: [{ rule: 'review', points: 2 }],
    })
    expect(first.next).not.toBeNull()
    const second = historyPage(model, titles, { cursor: first.next, limit: 4 })
    expect(second.days.map((day) => [day.date, day.entries.length])).toEqual([
      ['2026-12-02', 1],
      ['2026-12-01', 2],
    ])
    expect(second.next).toBeNull()
    const [noSubject, note] = second.days[1]?.entries ?? []
    expect(noSubject).toMatchObject({ kind: 'focus', item: null, points: 10 })
    expect(note).toMatchObject({
      item: { kind: 'note', id: 'N1', title: 'Grafos', path: 'notas/Grafos.md' },
      points: 25,
    })
    const ids = [...first.days, ...second.days].flatMap((day) => day.entries.map((e) => e.id))
    expect(ids).toEqual([...events].reverse().map((event) => event.id))
  })

  it('keeps the page size within bounds and refuses a cursor it did not make', () => {
    expect(historyPage(model, titles).days.flatMap((day) => day.entries)).toHaveLength(7)
    expect(HISTORY_PAGE.max).toBeGreaterThan(HISTORY_PAGE.default)
    expect(
      historyPage(model, titles, { limit: 0 }).days.flatMap((day) => day.entries),
    ).toHaveLength(1)
    expect(() => historyPage(model, titles, { cursor: 'qualquer coisa' })).toThrow(RangeError)
    // A cursor before every item gives an empty last page.
    expect(historyPage(model, titles, { cursor: '2000-01-01T00:00:00.000Z|x' })).toMatchObject({
      days: [],
      next: null,
    })
  })
})
