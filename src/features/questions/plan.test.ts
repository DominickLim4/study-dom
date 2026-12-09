import { describe, expect, it } from 'vitest'
import type { IndexedQuestionTopic, QuestionState } from '@/vault'
import { availableCount, pickQuestions, type PracticeChoice } from './plan'

function topic(
  path: string,
  states: readonly QuestionState[],
  extra: Partial<IndexedQuestionTopic> = {},
): IndexedQuestionTopic {
  const questions = states.map((state, index) => ({
    id: `${path}#${String(index + 1)}`,
    state,
    attempts: state === 'new' ? 0 : 1,
  }))
  return {
    path,
    source: 'own',
    title: path,
    groups: [],
    questions,
    broken: [],
    total: questions.length,
    answered: questions.filter((question) => question.state !== 'new').length,
    right: questions.filter((question) => question.state === 'right').length,
    wrong: questions.filter((question) => question.state === 'wrong').length,
    ...extra,
  }
}

const A = topic('questions/A.md', ['new', 'right', 'wrong', 'new'])
const B = topic('questions/B.md', ['wrong', 'new', 'right'])
const C = topic('courses/X/aula.md', ['new'], {
  source: 'course',
  course: { dir: 'courses/X', title: 'X', lesson: 'L1', target: 'aula' },
})
const BANK = [A, B, C]

const choice = (over: Partial<PracticeChoice>): PracticeChoice => ({
  topics: [A.path, B.path],
  mix: false,
  amount: 'all',
  which: 'all',
  ...over,
})

/** A fixed sequence of numbers in [0, 1), for a shuffle that is the same every run. */
function sequence(values: number[]): () => number {
  let at = 0
  return () => values[at++ % values.length] ?? 0
}

const ids = (picked: { id: string }[]) => picked.map((item) => item.id)

describe('pickQuestions', () => {
  it('takes one topic after the other, each in file order, when the topics are not mixed', () => {
    expect(ids(pickQuestions(BANK, choice({}), Math.random))).toEqual([
      'questions/A.md#1',
      'questions/A.md#2',
      'questions/A.md#3',
      'questions/A.md#4',
      'questions/B.md#1',
      'questions/B.md#2',
      'questions/B.md#3',
    ])
  })

  it('follows the order of the bank, not the order the topics were chosen in', () => {
    const picked = pickQuestions(
      BANK,
      choice({ topics: [B.path, A.path], amount: 10 }),
      Math.random,
    )
    expect(picked[0]?.id).toBe('questions/A.md#1')
  })

  it('keeps only the questions never answered, or those whose last answer was wrong', () => {
    expect(ids(pickQuestions(BANK, choice({ which: 'new' }), Math.random))).toEqual([
      'questions/A.md#1',
      'questions/A.md#4',
      'questions/B.md#2',
    ])
    expect(ids(pickQuestions(BANK, choice({ which: 'wrong' }), Math.random))).toEqual([
      'questions/A.md#3',
      'questions/B.md#1',
    ])
  })

  it('stops at the amount asked for', () => {
    expect(pickQuestions(BANK, choice({ amount: 10 }), Math.random)).toHaveLength(7)
    expect(
      ids(pickQuestions(BANK, choice({ amount: 10, which: 'new' }), Math.random)),
    ).toHaveLength(3)
    const many = topic(
      'questions/M.md',
      Array.from({ length: 30 }, () => 'new' as const),
    )
    expect(
      pickQuestions([many], choice({ topics: [many.path], amount: 20 }), Math.random),
    ).toHaveLength(20)
  })

  it('mixes the topics together when asked, the same way for the same numbers', () => {
    const random = () => sequence([0.9, 0.1, 0.5, 0.3, 0.7, 0.2, 0.8])
    const mixed = ids(pickQuestions(BANK, choice({ mix: true }), random()))
    expect(mixed).toEqual(ids(pickQuestions(BANK, choice({ mix: true }), random())))
    expect([...mixed].sort()).toEqual(ids(pickQuestions(BANK, choice({}), Math.random)).sort())
    expect(mixed).not.toEqual(ids(pickQuestions(BANK, choice({}), Math.random)))
    // Mixed before the amount is taken: the first ten can come from every topic.
    const tenOfMany = pickQuestions(
      [
        topic(
          'questions/P.md',
          Array.from({ length: 20 }, () => 'new' as const),
        ),
        topic(
          'questions/Q.md',
          Array.from({ length: 20 }, () => 'new' as const),
        ),
      ],
      choice({ topics: ['questions/P.md', 'questions/Q.md'], mix: true, amount: 10 }),
      sequence([0.99, 0.01, 0.6, 0.4, 0.2, 0.8]),
    )
    expect(new Set(tenOfMany.map((item) => item.path)).size).toBe(2)
  })

  it('says where each question comes from, a lesson by its id', () => {
    const [own] = pickQuestions(BANK, choice({ topics: [A.path], amount: 10 }), Math.random)
    expect(own).toEqual({ id: 'questions/A.md#1', path: A.path, source: 'own', title: A.path })
    const [lesson] = pickQuestions(BANK, choice({ topics: [C.path] }), Math.random)
    expect(lesson).toEqual({
      id: 'courses/X/aula.md#1',
      path: C.path,
      source: 'course',
      title: C.path,
      lesson: 'L1',
    })
  })

  it('takes a question copied into two topics once', () => {
    const copy = topic('questions/Copia.md', ['new'])
    copy.questions = [{ ...A.questions[0], id: 'questions/A.md#1', state: 'new', attempts: 0 }]
    const picked = pickQuestions([A, copy], choice({ topics: [A.path, copy.path] }), Math.random)
    expect(ids(picked).filter((id) => id === 'questions/A.md#1')).toHaveLength(1)
  })
})

describe('availableCount', () => {
  it('counts what a session would hold before the amount is applied', () => {
    expect(availableCount(BANK, [A.path, B.path], 'all')).toBe(7)
    expect(availableCount(BANK, [A.path, C.path], 'new')).toBe(3)
    expect(availableCount(BANK, [], 'all')).toBe(0)
  })
})
