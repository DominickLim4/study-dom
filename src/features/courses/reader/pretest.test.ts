import { describe, expect, it } from 'vitest'
import type { IndexedLesson } from '@/vault'
import { extractActivities } from '@/vault/lazy'
import {
  PRETEST_MAX_QUIZZES,
  PRETEST_REMEMBERED,
  parsePretestEnabled,
  parsePretestSeen,
  pretestDecision,
  pretestKey,
  pretestQuizzes,
  withPretestSeen,
} from './pretest'

const lesson = (patch: Partial<IndexedLesson> = {}): IndexedLesson => ({
  target: '01-intro',
  path: 'courses/grafos/01-intro.md',
  title: 'Introdução',
  module: -1,
  id: 'L1',
  done: false,
  activities: [
    { id: 'q1', kind: 'quiz', attempts: 0, correct: null, everCorrect: false },
    { id: 'c1', kind: 'card', attempts: 0, correct: null, everCorrect: false },
  ],
  brokenActivities: 0,
  issues: [],
  ...patch,
})

const on = { enabled: true, seen: [] }

/** The lesson without an id (only its file names it). */
const withoutId = (patch: Partial<IndexedLesson> = {}): IndexedLesson => {
  const { id, ...rest } = lesson(patch)
  expect(id).toBeDefined()
  return rest
}

describe('pretestDecision', () => {
  it('offers the step for a lesson not done that has a quiz', () => {
    expect(pretestDecision(lesson(), on)).toBe('offer')
  })

  it('waits while the device has not answered', () => {
    expect(pretestDecision(lesson(), null)).toBe('wait')
  })

  it('shows the text at once otherwise', () => {
    expect(pretestDecision(lesson({ done: true }), on)).toBe('text')
    expect(pretestDecision(lesson({ path: null }), on)).toBe('text')
    expect(
      pretestDecision(
        lesson({
          activities: [{ id: 'c1', kind: 'card', attempts: 0, correct: null, everCorrect: false }],
        }),
        on,
      ),
    ).toBe('text')
    expect(pretestDecision(lesson(), { enabled: false, seen: [] })).toBe('text')
    expect(pretestDecision(lesson(), { enabled: true, seen: ['id:L1'] })).toBe('text')
    // Answered or skipped before, as a lesson without id (by its file).
    expect(
      pretestDecision(withoutId(), {
        enabled: true,
        seen: ['path:courses/grafos/01-intro.md'],
      }),
    ).toBe('text')
  })
})

describe('pretestKey', () => {
  it('is the lesson’s id, or its file compared as the vault compares names', () => {
    expect(pretestKey(lesson())).toBe('id:L1')
    expect(pretestKey(withoutId({ path: 'Courses/Grafos/01-Intro.md' }))).toBe(
      'path:courses/grafos/01-intro.md',
    )
    expect(pretestKey(withoutId({ path: null }))).toBeNull()
  })
})

describe('pretestQuizzes', () => {
  const quiz = (id: string) =>
    ['```quiz', `id: ${id}`, `question: ${id}?`, 'options: [a, b]', 'answer: 0', '```', ''].join(
      '\n',
    )
  it('takes the lesson’s first valid quizzes, in order, at most PRETEST_MAX_QUIZZES', () => {
    const body = [
      'Texto.',
      '',
      '```card\nid: c1\nfront: a\nback: b\n```',
      '',
      quiz('q1'),
      '```quiz\nid: quebrado\n```',
      '',
      quiz('q2'),
      quiz('q3'),
      quiz('q4'),
    ].join('\n')
    const found = pretestQuizzes(extractActivities(body))
    expect(found.map((one) => one.id)).toEqual(['q1', 'q2', 'q3'])
    expect(PRETEST_MAX_QUIZZES).toBe(3)
  })

  it('is empty for a lesson without a valid quiz', () => {
    expect(pretestQuizzes(extractActivities('Só texto.\n'))).toEqual([])
  })
})

describe('what the device keeps', () => {
  it('is on unless it was turned off', () => {
    expect(parsePretestEnabled(undefined)).toBe(true)
    expect(parsePretestEnabled({ v: 1, enabled: false })).toBe(false)
    expect(parsePretestEnabled({ v: 1, enabled: true })).toBe(true)
    expect(parsePretestEnabled('lixo')).toBe(true)
  })

  it('remembers the lessons seen, newest last, at most PRETEST_REMEMBERED', () => {
    expect(parsePretestSeen({ v: 1, lessons: ['id:a', 2, 'id:b'] })).toEqual(['id:a', 'id:b'])
    expect(parsePretestSeen(undefined)).toEqual([])
    expect(parsePretestSeen({ v: 9, lessons: ['id:a'] })).toEqual([])
    let seen: readonly string[] = []
    for (let n = 0; n < PRETEST_REMEMBERED + 3; n++) seen = withPretestSeen(seen, `id:${String(n)}`)
    expect(seen).toHaveLength(PRETEST_REMEMBERED)
    expect(seen[0]).toBe('id:3')
    seen = withPretestSeen(seen, 'id:3')
    expect(seen.at(-1)).toBe('id:3')
    expect(seen.filter((key) => key === 'id:3')).toHaveLength(1)
    const same = withPretestSeen(seen, 'id:3')
    expect(same).toBe(seen)
  })
})
