import { describe, expect, it } from 'vitest'
import type { ActivityGrid, BadgeState, DayStats, GridCell, Level } from '@/vault'
import {
  celebrationOf,
  cellDescription,
  dayBreakdown,
  gridColumns,
  gridSummary,
  historyDay,
  initials,
  monthLabels,
  newlyUnlocked,
  readSeen,
  seenOf,
  sortBadges,
} from './model'

function stats(date: string, fields: Partial<DayStats>): DayStats {
  return {
    date,
    focusSessions: 0,
    focusMinutes: 0,
    reviews: 0,
    packReviews: 0,
    attempts: 0,
    solved: 0,
    activities: 0,
    lessons: 0,
    courses: 0,
    notes: 0,
    posts: 0,
    packs: 0,
    points: 0,
    value: 0,
    studied: false,
    ...fields,
  }
}

/** A grid of `days` days ending on Thursday 2026-12-03, its first column starting on a Sunday. */
function grid(values: Record<string, number>, days = 18): ActivityGrid {
  const end = Date.UTC(2026, 11, 3)
  const start = end - 86_400_000 * (days - 1)
  const first = new Date(start).getUTCDay()
  const begin = start - first * 86_400_000
  const cells: GridCell[] = []
  for (let time = begin; time <= end; time += 86_400_000) {
    const date = new Date(time).toISOString().slice(0, 10)
    const value = values[date] ?? 0
    cells.push({
      date,
      weekday: new Date(time).getUTCDay(),
      week: Math.floor((time - begin) / (7 * 86_400_000)),
      value,
      level: value === 0 ? 0 : value > 50 ? 4 : 1,
      stats: value === 0 ? null : stats(date, { points: value, value, reviews: value / 2 }),
    })
  }
  return {
    start: cells[0]?.date ?? '',
    end: '2026-12-03',
    weekStart: 'sunday',
    weeks: 53,
    cells,
    thresholds: [1, 2, 3],
    activeDays: Object.values(values).filter((value) => value > 0).length,
    max: Math.max(0, ...Object.values(values)),
  }
}

function badge(
  id: string,
  tiers: [string | null, string | null, string | null],
  value: number,
  target: number,
): BadgeState {
  const names = ['bronze', 'prata', 'ouro'] as const
  const reached = tiers.filter((tier) => tier !== null).length
  return {
    id,
    name: id,
    description: '',
    unit: 'dias',
    tiers: tiers.map((unlockedAt, index) => ({
      tier: names[index] ?? 'bronze',
      threshold: (index + 1) * 10,
      unlockedAt,
    })),
    tier: reached === 0 ? null : (names[reached - 1] ?? null),
    unlockedAt: tiers[0],
    progress: { value, target },
  }
}

const level = (value: number): Level => ({
  level: value,
  points: 0,
  floor: 0,
  next: 100,
  into: 0,
  span: 100,
  progress: 0,
})

describe('day words', () => {
  it('names today and yesterday, then the weekday and the date', () => {
    expect(historyDay('2026-12-03', '2026-12-03')).toBe('Hoje')
    expect(historyDay('2026-12-02', '2026-12-03')).toBe('Ontem')
    expect(historyDay('2026-11-30', '2026-12-03')).toBe('Segunda, 30 de novembro')
    expect(historyDay('2025-12-31', '2026-01-02')).toBe('Quarta, 31 de dezembro de 2025')
  })

  it('says what happened, kind by kind, and zero as nothing', () => {
    expect(dayBreakdown(null)).toEqual([])
    expect(
      dayBreakdown(
        stats('2026-12-03', { focusSessions: 2, focusMinutes: 75, reviews: 1, solved: 1 }),
      ),
    ).toEqual(['2 sessões de foco, 75 min', '1 revisão', '1 problema resolvido'])
  })

  it('reads a square in words, today included', () => {
    const cells = grid({ '2026-12-03': 30 }).cells
    const today = cells[cells.length - 1]
    const before = cells[cells.length - 2]
    if (today === undefined || before === undefined) throw new Error('no cells')
    expect(cellDescription(today, '2026-12-03')).toBe(
      'hoje, quinta, 3 de dezembro: 30 pontos; 15 revisões',
    )
    expect(cellDescription(before, '2026-12-03')).toBe('quarta, 2 de dezembro: Nenhum estudo')
  })
})

describe('the grid', () => {
  it('lays days in week columns with Sunday on top, the latest weeks kept', () => {
    const columns = gridColumns(grid({}), 53)
    expect(columns).toHaveLength(3)
    expect(columns[0]?.days[0]?.date).toBe('2026-11-15')
    // Days after today in its week are not squares.
    expect(columns[2]?.days.slice(5)).toEqual([null, null])
    expect(gridColumns(grid({}), 2).map((column) => column.week)).toEqual([1, 2])
  })

  it('labels a month where it starts, never crowding the first column', () => {
    const year = gridColumns(grid({}, 120), 53)
    const labels = monthLabels(year)
    expect(labels.map((label) => label.label)).toEqual(['ago', 'set', 'out', 'nov'])
    for (const [index, label] of labels.entries()) {
      if (index > 0) expect(label.index - (labels[index - 1]?.index ?? 0)).toBeGreaterThanOrEqual(3)
    }
  })

  it('sums the year in a sentence, or says there was nothing', () => {
    expect(gridSummary(grid({}))).toBe('Nenhum dia de estudo no último ano.')
    expect(gridSummary(grid({ '2026-11-30': 10, '2026-12-01': 80, '2026-12-02': 4 }))).toBe(
      '3 dias de estudo no último ano; mais ativo em dezembro e às terças. Dia mais forte: 1 de dezembro (80 pontos).',
    )
  })
})

describe('badges', () => {
  it('puts the newest unlocks first, then the locked ones closest to unlocking', () => {
    const sorted = sortBadges([
      badge('far', [null, null, null], 1, 10),
      badge('old', ['2026-01-01T00:00:00.000Z', null, null], 12, 20),
      badge('close', [null, null, null], 9, 10),
      badge('new', ['2026-01-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z', null], 25, 30),
    ])
    expect(sorted.map((item) => item.id)).toEqual(['new', 'old', 'close', 'far'])
  })

  it('makes a monogram of the first and last names', () => {
    expect(initials('ana maria ribeiro')).toBe('AR')
    expect(initials('  Édson ')).toBe('É')
    expect(initials('')).toBe('')
  })
})

describe('celebrations', () => {
  const before = {
    level: level(4),
    badges: [badge('coruja', [null, null, null], 4, 10)],
  }
  const after = {
    level: level(5),
    badges: [badge('coruja', ['2026-12-03T02:00:00.000Z', null, null], 5, 20)],
  }

  it('takes the first reading as the baseline, with nothing to say', () => {
    expect(celebrationOf(null, after)).toBeNull()
    expect(newlyUnlocked(null, after.badges)).toEqual([])
  })

  it('says a new level and a new badge once', () => {
    const seen = seenOf(before)
    expect(celebrationOf(seen, after)).toBe('Nível 5! Conquista: coruja (bronze)')
    expect(celebrationOf(seenOf(after), after)).toBeNull()
  })

  it('lists several badges together', () => {
    const two = {
      level: level(4),
      badges: [...after.badges, { ...after.badges[0], id: 'x', name: 'Maratona' } as BadgeState],
    }
    expect(celebrationOf({ level: 4, tiers: {} }, two)).toBe(
      'Conquistas: coruja (bronze), Maratona (bronze)',
    )
  })

  it('reads back only what it wrote', () => {
    expect(readSeen({ level: 3, tiers: { a: 1, b: 'x' } })).toEqual({ level: 3, tiers: { a: 1 } })
    expect(readSeen('nope')).toBeNull()
    expect(readSeen({ tiers: {} })).toBeNull()
  })
})
