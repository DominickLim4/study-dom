import { describe, expect, it } from 'vitest'
import { mondayOf, summarizeStudy } from './activity-summary'
import {
  LOG_VERSION,
  checkEvent,
  newActivityEvent,
  newAttemptEvent,
  newLessonDoneEvent,
  newReviewEvent,
  newStudiedEvent,
  type LogEvent,
} from './log/events'
import { mergeEvents } from './log/log'

const DEVICE = 'mac-a1'
const MIN = 60_000

function focus(end: string, minutes: number, id: string): LogEvent {
  return checkEvent({
    v: LOG_VERSION,
    id,
    at: end,
    device: DEVICE,
    type: 'focus',
    startedAt: new Date(Date.parse(end) - minutes * MIN).toISOString(),
    durationMs: minutes * MIN,
  })
}

const solved = (problem: string, at: string) =>
  newAttemptEvent(
    { problem, solution: 's.py', lang: 'py', passed: 1, total: 1, durationMs: 1 },
    DEVICE,
    new Date(at),
  )
const failed = (problem: string, at: string) =>
  newAttemptEvent(
    { problem, solution: 's.py', lang: 'py', passed: 0, total: 1, durationMs: 1 },
    DEVICE,
    new Date(at),
  )

describe('summarizeStudy', () => {
  // Wednesday 2 December 2026, in UTC.
  const events = mergeEvents([
    [
      focus('2026-11-28T10:00:00.000Z', 25, '01JE5Z1AXRQ2N4V6B8D0F2H4A1'),
      newStudiedEvent({ note: 'N1' }, DEVICE, new Date('2026-11-30T09:00:00Z')),
      solved('P1', '2026-11-30T10:00:00Z'),
      newStudiedEvent({ note: 'N1' }, DEVICE, new Date('2026-12-01T09:00:00Z')),
      solved('P1', '2026-12-01T10:00:00Z'),
      failed('P2', '2026-12-01T11:00:00Z'),
      newReviewEvent(
        { item: 'c-1', kind: 'card', rating: 3 },
        DEVICE,
        new Date('2026-12-01T23:30:00Z'),
      ),
      focus('2026-12-02T00:20:00.000Z', 40, '01JE5Z1AXRQ2N4V6B8D0F2H4A2'),
      solved('P2', '2026-12-02T08:00:00Z'),
      newLessonDoneEvent({ lesson: 'L1', course: 'C' }, DEVICE, new Date('2026-12-02T09:00:00Z')),
      newLessonDoneEvent({ lesson: 'L1', course: 'C' }, DEVICE, new Date('2026-12-02T09:30:00Z')),
      newActivityEvent(
        { activity: 'q', kind: 'quiz', correct: true },
        DEVICE,
        new Date('2026-12-02T10:00:00Z'),
      ),
      newStudiedEvent({ note: 'N2' }, DEVICE, new Date('2026-12-02T11:00:00Z')),
    ],
  ]).events

  it('gives days with study, focus minutes, totals and the streak', () => {
    const summary = summarizeStudy(events, new Date('2026-12-02T12:00:00Z'), {
      timeZone: 'UTC',
      days: 7,
    })
    expect(summary.today).toBe('2026-12-02')
    expect(summary.weekStart).toBe('2026-11-30')
    expect(summary.days).toEqual([
      { date: '2026-11-26', studied: false, focusMinutes: 0 },
      { date: '2026-11-27', studied: false, focusMinutes: 0 },
      { date: '2026-11-28', studied: true, focusMinutes: 25 },
      { date: '2026-11-29', studied: false, focusMinutes: 0 },
      { date: '2026-11-30', studied: true, focusMinutes: 0 },
      { date: '2026-12-01', studied: true, focusMinutes: 0 },
      { date: '2026-12-02', studied: true, focusMinutes: 40 },
    ])
    expect(summary.totals.today).toEqual({
      focusMinutes: 40,
      attempts: 1,
      problemsSolved: 1,
      reviews: 0,
      lessonsDone: 1,
      notesStudied: 1,
    })
    expect(summary.totals.week).toEqual({
      focusMinutes: 40,
      attempts: 4,
      problemsSolved: 2,
      reviews: 1,
      lessonsDone: 1,
      notesStudied: 2,
    })
    expect(summary.totals.all).toEqual({ ...summary.totals.week, focusMinutes: 65 })
    expect(summary.streak).toEqual({ current: 3, longest: 3 })
  })

  it('keeps the streak through today until today is over', () => {
    const tomorrow = summarizeStudy(events, new Date('2026-12-03T20:00:00Z'), { timeZone: 'UTC' })
    expect(tomorrow.streak).toEqual({ current: 3, longest: 3 })
    expect(tomorrow.days).toHaveLength(120)
    const after = summarizeStudy(events, new Date('2026-12-04T00:00:00Z'), { timeZone: 'UTC' })
    expect(after.streak).toEqual({ current: 0, longest: 3 })
    expect(summarizeStudy([], new Date(0)).streak).toEqual({ current: 0, longest: 0 })
  })

  it('counts days in the calendar of the time zone, across midnight', () => {
    const now = new Date('2026-12-02T12:00:00Z')
    // 23:30 UTC on 1 December is 20:30 in São Paulo and 08:30 on the 2nd in Tokyo.
    const saoPaulo = summarizeStudy(events, now, { timeZone: 'America/Sao_Paulo', days: 2 })
    expect(saoPaulo.days).toEqual([
      { date: '2026-12-01', studied: true, focusMinutes: 40 },
      { date: '2026-12-02', studied: true, focusMinutes: 0 },
    ])
    expect(saoPaulo.totals.today.reviews).toBe(0)
    const tokyo = summarizeStudy(events, now, { timeZone: 'Asia/Tokyo', days: 2 })
    expect(tokyo.today).toBe('2026-12-02')
    expect(tokyo.totals.today).toMatchObject({ reviews: 1, focusMinutes: 40 })
    // At 23:59:59 and 00:00:00 local in São Paulo.
    expect(
      summarizeStudy(events, new Date('2026-12-03T02:59:59Z'), { timeZone: 'America/Sao_Paulo' })
        .today,
    ).toBe('2026-12-02')
    expect(
      summarizeStudy(events, new Date('2026-12-03T03:00:00Z'), { timeZone: 'America/Sao_Paulo' })
        .today,
    ).toBe('2026-12-03')
  })

  it('finds Monday', () => {
    expect(mondayOf('2026-12-06')).toBe('2026-11-30')
    expect(mondayOf('2026-11-30')).toBe('2026-11-30')
    expect(mondayOf('2027-01-01')).toBe('2026-12-28')
  })
})
