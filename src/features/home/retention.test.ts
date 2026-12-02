import { describe, expect, it } from 'vitest'
import { addDays, type DaySummary } from '@/vault'
import {
  FORECAST_FLOOR,
  MIN_DAYS,
  STUDIED_FLOOR,
  dayCounts,
  retentionFacts,
  retentionLayout,
  type RetentionInput,
} from './retention'

const TODAY = '2026-12-01'

function input(
  studied: Record<number, number | true> = {},
  due: Record<number, number> = {},
): RetentionInput {
  const days: DaySummary[] = []
  for (let n = 119; n >= 0; n--) {
    const mark = studied[n]
    days.push({
      date: addDays(TODAY, -n),
      studied: mark !== undefined,
      focusMinutes: typeof mark === 'number' ? mark : 0,
    })
  }
  const forecast = Array.from({ length: 30 }, (_, n) => ({
    date: addDays(TODAY, n),
    due: due[n] ?? 0,
  }))
  return { today: TODAY, days, forecast }
}

describe('the retention line layout', () => {
  it('fits more days in a wide pane and fewer, not squeezed, on a phone', () => {
    const available = { past: 120, future: 29 }
    expect(dayCounts(1100, available)).toEqual({ past: 48, future: 20 })
    expect(dayCounts(358, available)).toEqual({ past: 15, future: 7 })
    // Never fewer than MIN_DAYS columns, even in a tiny pane.
    const tiny = dayCounts(100, available)
    expect(tiny.past + tiny.future).toBe(MIN_DAYS)
    // Never more than there is.
    expect(dayCounts(5000, { past: 120, future: 29 }).future).toBe(29)
    expect(dayCounts(5000, { past: 3, future: 29 }).past).toBe(3)
  })

  it('puts today at the hinge between the past and the forecast', () => {
    const layout = retentionLayout(input({ 0: 20 }, { 0: 4, 1: 2 }), 358)
    const sides = layout.days.map((day) => day.side)
    expect(sides.filter((side) => side === 'today')).toHaveLength(1)
    const hinge = sides.indexOf('today')
    expect(sides.slice(0, hinge).every((side) => side === 'past')).toBe(true)
    expect(sides.slice(hinge + 1).every((side) => side === 'future')).toBe(true)
    expect(layout.days[hinge]).toMatchObject({ date: TODAY, due: 4, focusMinutes: 20 })
    expect(layout.days[hinge + 1]?.date).toBe('2026-12-02')
  })

  it('weighs studied days by focused minutes, with a floor, and forecast days by reviews', () => {
    const layout = retentionLayout(input({ 0: 60, 1: 30, 2: true }, { 1: 10, 2: 5, 3: 0 }), 358)
    const byDate = new Map(layout.days.map((day) => [day.date, day]))
    expect(byDate.get(TODAY)?.weight).toBe(1)
    expect(byDate.get('2026-11-30')?.weight).toBeCloseTo(STUDIED_FLOOR + (1 - STUDIED_FLOOR) * 0.5)
    expect(byDate.get('2026-11-29')?.weight).toBe(STUDIED_FLOOR)
    expect(byDate.get('2026-11-28')?.weight).toBe(0)
    expect(byDate.get('2026-12-02')?.weight).toBe(1)
    expect(byDate.get('2026-12-03')?.weight).toBeCloseTo(
      FORECAST_FLOOR + (1 - FORECAST_FLOOR) * 0.5,
    )
    expect(byDate.get('2026-12-04')?.weight).toBe(0)
    expect(layout.empty).toBe(false)
  })

  it('studied days without focus minutes all get the floor', () => {
    const layout = retentionLayout(input({ 0: true, 3: true }), 358)
    expect(layout.days.filter((day) => day.weight > 0).map((day) => day.weight)).toEqual([
      STUDIED_FLOOR,
      STUDIED_FLOOR,
    ])
  })

  it('is empty for a new vault, and its facts say so', () => {
    const layout = retentionLayout(input(), 1100)
    expect(layout.empty).toBe(true)
    expect(layout.days.every((day) => day.weight === 0)).toBe(true)
    expect(retentionFacts(layout)).toEqual({
      pastDays: 48,
      studiedDays: 0,
      focusMinutes: 0,
      futureDays: 20,
      forecastDue: 0,
    })
  })

  it('counts the facts of the shown days', () => {
    const layout = retentionLayout(input({ 0: 25, 5: 10, 40: 90 }, { 2: 3, 4: 1 }), 358)
    expect(retentionFacts(layout)).toEqual({
      pastDays: 15,
      studiedDays: 2,
      focusMinutes: 35,
      futureDays: 7,
      forecastDue: 4,
    })
  })
})
