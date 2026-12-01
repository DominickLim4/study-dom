import { describe, expect, it } from 'vitest'
import type { RunResult } from '@/runner'
import type { ExerciseActivity, QuizActivity } from '@/vault'
import {
  callText,
  exerciseCases,
  exerciseCodeKey,
  exerciseEvent,
  isRightAnswer,
  passedAll,
  quizEvent,
  readBlock,
  starterCode,
  toggleOption,
} from './logic'

const TOP = { topLevel: true, earlier: [] }

const QUIZ = `id: q-1
question: Qual a complexidade da busca binária?
options: ["O(n)", "O(log n)", "O(1)"]
answer: 1
explanation: A cada passo o intervalo cai pela metade.
`

const MULTI = `id: q-2
question: Quais são estruturas lineares?
options: [lista, árvore, fila]
answer: [0, 2]
`

const EXERCISE = `id: e-1
prompt: Some a lista.
lang: js
entry: soma
cases: [{ args: [[1, 2, 3]], expected: 6 }, { name: vazia, args: [[]], expected: 0 }]
`

function quiz(source: string): QuizActivity {
  const block = readBlock('quiz', source, TOP)
  if (block === null || !('activity' in block) || block.activity.kind !== 'quiz') {
    throw new Error('not a quiz')
  }
  return block.activity
}

function exercise(source: string): ExerciseActivity {
  const block = readBlock('exercise', source, TOP)
  if (block === null || !('activity' in block) || block.activity.kind !== 'exercise') {
    throw new Error('not an exercise')
  }
  return block.activity
}

function result(
  passed: number,
  total: number,
  outcome: RunResult['outcome'] = 'completed',
): RunResult {
  return { outcome, cases: [], passed, total, durationMs: 1 }
}

describe('reading a block as the vault does', () => {
  it('reads an activity, and ignores languages that are not one', () => {
    expect(quiz(QUIZ)).toMatchObject({ id: 'q-1', answer: [1], multiple: false })
    expect(readBlock('py', 'print(1)', TOP)).toBeNull()
    expect(readBlock('quiz extra', QUIZ, TOP)).not.toBeNull()
  })

  it('says why a block is broken, and keeps its id when it has one', () => {
    const yaml = readBlock('quiz', 'question: [unclosed', TOP)
    expect(yaml).toMatchObject({ kind: 'quiz', problems: [{ code: 'yaml' }] })
    const shape = readBlock('quiz', 'id: q-9\nquestion: Sem opções\nanswer: 0\n', TOP)
    expect(shape).toMatchObject({ kind: 'quiz', id: 'q-9' })
    expect(
      shape !== null && 'problems' in shape && shape.problems.some((p) => p.where === 'options'),
    ).toBe(true)
  })

  it('refuses a block inside a list or a quote, as the vault does', () => {
    expect(
      readBlock('card', 'id: c-1\nfront: a\nback: b\n', { topLevel: false, earlier: [] }),
    ).toMatchObject({
      problems: [{ code: 'nested' }],
    })
  })

  it('counts only the first block with an id', () => {
    const earlier = [
      { language: 'py', source: 'id: q-1' },
      { language: 'quiz', source: QUIZ },
    ]
    expect(readBlock('quiz', QUIZ, { topLevel: true, earlier })).toMatchObject({
      id: 'q-1',
      problems: [{ code: 'duplicate-id' }],
    })
    expect(readBlock('quiz', MULTI, { topLevel: true, earlier })).toMatchObject({
      activity: { id: 'q-2' },
    })
  })
})

describe('a quiz', () => {
  it('is right only with exactly the right options', () => {
    const single = quiz(QUIZ)
    expect(isRightAnswer(single, [1])).toBe(true)
    expect(isRightAnswer(single, [0])).toBe(false)
    const multiple = quiz(MULTI)
    expect(isRightAnswer(multiple, [2, 0])).toBe(true)
    expect(isRightAnswer(multiple, [0])).toBe(false)
    expect(isRightAnswer(multiple, [0, 1, 2])).toBe(false)
  })

  it('selects one option, or toggles options when more than one may be right', () => {
    const single = quiz(QUIZ)
    expect(toggleOption(single, [0], 2)).toEqual([2])
    const multiple = quiz(MULTI)
    expect(toggleOption(multiple, [2], 0)).toEqual([0, 2])
    expect(toggleOption(multiple, [0, 2], 2)).toEqual([0])
  })

  it('records every check, with the lesson when there is one', () => {
    const single = quiz(QUIZ)
    expect(quizEvent(single, false, undefined)).toEqual({
      activity: 'q-1',
      kind: 'quiz',
      correct: false,
    })
    expect(quizEvent(single, true, 'aula-1')).toEqual({
      activity: 'q-1',
      lesson: 'aula-1',
      kind: 'quiz',
      correct: true,
    })
  })
})

describe('an exercise', () => {
  it('runs its cases with ids by position', () => {
    expect(exerciseCases(exercise(EXERCISE))).toEqual([
      { id: 'case-1', args: [[1, 2, 3]], expected: 6 },
      { id: 'case-2', args: [[]], expected: 0 },
    ])
  })

  it('starts from its starter, or from a function that returns nothing', () => {
    expect(starterCode(exercise(EXERCISE))).toContain('function soma(')
    expect(starterCode(exercise(`${EXERCISE}starter: "const soma = (xs) => 0\\n"\n`))).toBe(
      'const soma = (xs) => 0\n',
    )
  })

  it('is recorded only when every case passes', () => {
    const item = exercise(EXERCISE)
    expect(passedAll(result(2, 2))).toBe(true)
    expect(exerciseEvent(item, result(2, 2), 'aula-1')).toEqual({
      activity: 'e-1',
      lesson: 'aula-1',
      kind: 'exercise',
      correct: true,
      passed: 2,
      total: 2,
    })
    expect(exerciseEvent(item, result(1, 2), undefined)).toBeNull()
    expect(exerciseEvent(item, result(0, 0), undefined)).toBeNull()
    expect(exerciseEvent(item, result(2, 2, 'timeout'), undefined)).toBeNull()
  })

  it('keeps its code under a device key, and shows a call as written', () => {
    expect(exerciseCodeKey('v1', 'e-1')).toBe('exercise-code:v1:e-1')
    expect(callText('soma', [[1, 2], 'a'])).toBe('soma([1,2], "a")')
  })
})
