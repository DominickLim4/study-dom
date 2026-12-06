import { describe, expect, it } from 'vitest'
import { newAttemptEvent, type AttemptEvent } from './log/events'
import {
  PATTERN_REPORT_MIN_TRIED,
  patternReport,
  practiceProblem,
  type PatternProblem,
} from './patterns'

const NOW = new Date('2026-12-06T15:00:00.000Z')
const DEVICE = 'web-test'

let clock = Date.UTC(2026, 10, 1, 12, 0)

function problem(
  slug: string,
  patterns: string[],
  extra: Partial<PatternProblem> = {},
): PatternProblem {
  return {
    path: `problems/${slug}/problem.md`,
    dir: `problems/${slug}`,
    title: slug,
    id: `P-${slug}`,
    patterns,
    ...extra,
  }
}

function withoutId(item: PatternProblem): PatternProblem {
  const rest = { ...item }
  delete rest.id
  return rest
}

/** An attempt at `at` (ISO), or a minute after the last one. */
function attempt(
  slug: string,
  passed: number,
  total: number,
  minutes: number,
  at?: string,
): AttemptEvent {
  clock = at === undefined ? clock + 60_000 : Date.parse(at)
  return newAttemptEvent(
    {
      problem: `P-${slug}`,
      solution: 'a.py',
      lang: 'py',
      passed,
      total,
      durationMs: minutes * 60_000,
    },
    DEVICE,
    new Date(clock),
  )
}

const byPattern = (report: ReturnType<typeof patternReport>, label: string) => {
  const found = report.patterns.find((item) => item.label === label)
  if (found === undefined) throw new Error(`no pattern ${label}`)
  return found
}

describe('patternReport', () => {
  it('counts the problems of each pattern, labels compared without case', () => {
    const report = patternReport(
      [
        problem('a', ['Two pointers']),
        problem('b', ['two pointers', 'Hash map']),
        problem('c', []),
      ],
      [],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(report.patterns.map((item) => [item.label, item.problems])).toEqual([
      ['Hash map', 1],
      ['Two pointers', 2],
    ])
  })

  it('says how many were solved, and how many of the tried ones on the first attempt', () => {
    const report = patternReport(
      [problem('a', ['dp']), problem('b', ['dp']), problem('c', ['dp']), problem('d', ['dp'])],
      [
        attempt('a', 3, 3, 10),
        attempt('b', 1, 3, 10),
        attempt('b', 3, 3, 5),
        attempt('c', 0, 3, 20),
      ],
      NOW,
      { timeZone: 'UTC' },
    )
    const dp = byPattern(report, 'dp')
    expect(dp).toMatchObject({ problems: 4, tried: 3, solved: 2 })
    expect(dp.firstTry).toEqual({ solved: 1, tried: 3 })
  })

  it('takes the median time to solve: every attempt until the first solved one', () => {
    const report = patternReport(
      [problem('a', ['dp']), problem('b', ['dp']), problem('c', ['dp'])],
      [
        attempt('a', 3, 3, 10),
        attempt('b', 1, 3, 10),
        attempt('b', 3, 3, 5),
        // After the first solved attempt, more practice does not change the time to solve.
        attempt('b', 3, 3, 1),
        attempt('c', 2, 2, 40),
      ],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(byPattern(report, 'dp').medianSolveMs).toBe(15 * 60_000)
  })

  it('takes the mean of the two middle times when the count is even', () => {
    const report = patternReport(
      [problem('a', ['dp']), problem('b', ['dp'])],
      [attempt('a', 1, 1, 10), attempt('b', 1, 1, 20)],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(byPattern(report, 'dp').medianSolveMs).toBe(15 * 60_000)
  })

  it('counts calendar days since the last attempt of any problem of the pattern', () => {
    const report = patternReport(
      [problem('a', ['dp']), problem('b', ['dp']), problem('c', ['grafos'])],
      [
        attempt('a', 1, 1, 5, '2026-11-20T10:00:00.000Z'),
        attempt('b', 0, 1, 5, '2026-12-04T23:30:00.000Z'),
      ],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(byPattern(report, 'dp')).toMatchObject({
      lastPracticeAt: '2026-12-04T23:30:00.000Z',
      daysSincePractice: 2,
    })
    expect(byPattern(report, 'grafos')).toMatchObject({
      tried: 0,
      solved: 0,
      firstTry: { solved: 0, tried: 0 },
      medianSolveMs: null,
      lastPracticeAt: null,
      daysSincePractice: null,
    })
  })

  it('counts days in the given time zone', () => {
    const events = [attempt('a', 1, 1, 5, '2026-12-06T01:00:00.000Z')]
    const problems = [problem('a', ['dp'])]
    expect(
      byPattern(patternReport(problems, events, NOW, { timeZone: 'UTC' }), 'dp').daysSincePractice,
    ).toBe(0)
    expect(
      byPattern(patternReport(problems, events, NOW, { timeZone: 'America/Sao_Paulo' }), 'dp')
        .daysSincePractice,
    ).toBe(1)
  })

  it('ignores attempts of problems not in the list, and other events', () => {
    const report = patternReport(
      [problem('a', ['dp'])],
      [attempt('zzz', 1, 1, 5), attempt('a', 0, 1, 5)],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(byPattern(report, 'dp')).toMatchObject({ tried: 1, solved: 0 })
  })

  it('puts the weakest pattern first: less solved, then fewer first tries, then longer away', () => {
    const report = patternReport(
      [
        problem('s1', ['forte']),
        problem('m1', ['meio']),
        problem('m2', ['meio']),
        problem('f1', ['fraco']),
        problem('f2', ['fraco']),
        problem('l1', ['lento']),
        problem('n1', ['novo']),
      ],
      [
        attempt('s1', 1, 1, 5, '2026-12-05T10:00:00.000Z'),
        attempt('m1', 1, 1, 5, '2026-12-05T10:01:00.000Z'),
        attempt('m2', 0, 1, 5, '2026-12-05T10:02:00.000Z'),
        attempt('m2', 1, 1, 5, '2026-12-05T10:03:00.000Z'),
        attempt('f1', 0, 1, 5, '2026-12-05T10:04:00.000Z'),
        attempt('f2', 1, 1, 5, '2026-12-05T10:05:00.000Z'),
        // Solved on the first try, like 'forte', but practiced longer ago.
        attempt('l1', 1, 1, 5, '2026-11-01T10:00:00.000Z'),
      ],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(report.patterns.map((item) => item.label)).toEqual([
      'fraco', // 1 of 2 solved
      'meio', // 2 of 2 solved, 1 of 2 on the first try
      'lento', // all on the first try, 35 days away
      'forte', // all on the first try, 1 day away
      'novo', // never tried: no evidence yet, so last
    ])
  })

  it('is not ready before enough problems with a pattern were tried', () => {
    const problems = [problem('a', ['dp']), problem('b', ['dp']), problem('c', ['grafos'])]
    const tries = [attempt('a', 1, 1, 5), attempt('b', 0, 1, 5), attempt('c', 0, 1, 5)]
    expect(PATTERN_REPORT_MIN_TRIED).toBe(3)
    const few = patternReport(problems, tries.slice(0, 2), NOW, { timeZone: 'UTC' })
    expect(few).toMatchObject({ ready: false, tried: 2 })
    const enough = patternReport(problems, tries, NOW, { timeZone: 'UTC' })
    expect(enough).toMatchObject({ ready: true, tried: 3 })
  })
})

describe('the problem to practice for a pattern', () => {
  it('is first a problem tried and not solved, the one waiting longest', () => {
    const report = patternReport(
      [problem('novo', ['dp']), problem('falhou-antes', ['dp']), problem('falhou-agora', ['dp'])],
      [
        attempt('falhou-antes', 0, 1, 5, '2026-11-01T10:00:00.000Z'),
        attempt('falhou-agora', 0, 1, 5, '2026-12-05T10:00:00.000Z'),
      ],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(byPattern(report, 'dp').practice).toEqual({
      path: 'problems/falhou-antes/problem.md',
      dir: 'problems/falhou-antes',
      title: 'falhou-antes',
      reason: 'unsolved',
    })
  })

  it('is then a problem never tried, the easiest first', () => {
    const report = patternReport(
      [
        problem('dificil', ['dp'], { difficulty: 'hard' }),
        problem('sem', ['dp']),
        problem('facil', ['dp'], { difficulty: 'easy' }),
        problem('feito', ['dp']),
      ],
      [attempt('feito', 1, 1, 5)],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(byPattern(report, 'dp').practice).toMatchObject({ title: 'facil', reason: 'untried' })
  })

  it('is then a solved problem, the ones that took more than one attempt first, oldest first', () => {
    const report = patternReport(
      [problem('primeira', ['dp']), problem('suado-novo', ['dp']), problem('suado-velho', ['dp'])],
      [
        attempt('primeira', 1, 1, 5, '2026-10-01T10:00:00.000Z'),
        attempt('suado-velho', 0, 1, 5, '2026-11-01T10:00:00.000Z'),
        attempt('suado-velho', 1, 1, 5, '2026-11-01T11:00:00.000Z'),
        attempt('suado-novo', 0, 1, 5, '2026-12-01T10:00:00.000Z'),
        attempt('suado-novo', 1, 1, 5, '2026-12-01T11:00:00.000Z'),
      ],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(byPattern(report, 'dp').practice).toMatchObject({
      title: 'suado-velho',
      reason: 'review',
    })
  })

  it('never picks a problem without an id (its attempts cannot be recorded)', () => {
    const report = patternReport([withoutId(problem('sem-id', ['dp']))], [], NOW, {
      timeZone: 'UTC',
    })
    expect(byPattern(report, 'dp').practice).toBeNull()
  })

  it('practiceProblem gives the pick of a pattern, or of the weakest pattern with one', () => {
    const report = patternReport(
      [problem('a', ['forte']), problem('b', ['fraco']), withoutId(problem('c', ['fraco']))],
      [attempt('a', 1, 1, 5), attempt('b', 0, 1, 5)],
      NOW,
      { timeZone: 'UTC' },
    )
    expect(practiceProblem(report)?.title).toBe('b')
    expect(practiceProblem(report, 'FORTE')?.title).toBe('a')
    expect(practiceProblem(report, 'nenhum')).toBeNull()
  })
})
