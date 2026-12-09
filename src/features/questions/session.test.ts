import { describe, expect, it } from 'vitest'
import type { PlannedQuestion } from './plan'
import {
  answerCurrent,
  currentQuestion,
  isFinished,
  keepQuestions,
  nextQuestion,
  parseSavedPractice,
  practiceResult,
  retryWrong,
  startPractice,
  type PracticeState,
} from './session'

const q = (id: string, path = 'questions/Redes.md', title = 'Redes'): PlannedQuestion => ({
  id,
  path,
  source: 'own',
  title,
})

const ITEMS = [q('a'), q('b'), q('c', 'questions/SO.md', 'SO')]
const NOW = new Date('2026-12-09T10:00:00Z')

function play(state: PracticeState, answers: boolean[]): PracticeState {
  let next = state
  for (const right of answers) {
    next = answerCurrent(next, [right ? 0 : 1], right)
    if (next.shown) next = nextQuestion(next)
  }
  return next
}

describe('a practice session', () => {
  it('shows the answer after each question when correcting right away', () => {
    let state = startPractice(ITEMS, 'now', NOW)
    expect(currentQuestion(state)).toEqual(ITEMS[0])
    state = answerCurrent(state, [1], false)
    expect(state.shown).toBe(true)
    expect(state.at).toBe(0)
    expect(state.answers[0]).toEqual({ chosen: [1], right: false })
    state = nextQuestion(state)
    expect(state.shown).toBe(false)
    expect(currentQuestion(state)).toEqual(ITEMS[1])
  })

  it('goes on at once when correcting at the end', () => {
    let state = startPractice(ITEMS, 'end', NOW)
    state = answerCurrent(state, [0], true)
    expect(state.shown).toBe(false)
    expect(currentQuestion(state)).toEqual(ITEMS[1])
  })

  it('ignores a second answer to a question already answered', () => {
    const state = answerCurrent(startPractice(ITEMS, 'now', NOW), [0], true)
    expect(answerCurrent(state, [1], false)).toBe(state)
  })

  it('ends after the last question, and adds up the hits by topic', () => {
    const state = play(startPractice(ITEMS, 'now', NOW), [true, false, true])
    expect(isFinished(state)).toBe(true)
    expect(currentQuestion(state)).toBeNull()
    const result = practiceResult(state)
    expect(result).toMatchObject({ right: 2, total: 3 })
    expect(result.topics).toEqual([
      { path: 'questions/Redes.md', title: 'Redes', right: 1, total: 2 },
      { path: 'questions/SO.md', title: 'SO', right: 1, total: 1 },
    ])
    expect(result.wrong).toEqual([{ question: ITEMS[1], chosen: [1] }])
  })

  it('counts a question left unanswered as not right', () => {
    const state = nextQuestion(startPractice([q('a')], 'now', NOW))
    expect(isFinished(state)).toBe(true)
    expect(practiceResult(state)).toMatchObject({ right: 0, total: 1, wrong: [] })
  })

  it('starts again with only the questions answered wrong', () => {
    const done = play(startPractice(ITEMS, 'end', NOW), [false, true, false])
    const again = retryWrong(done, NOW)
    expect(again.items.map((item) => item.id)).toEqual(['a', 'c'])
    expect(again.check).toBe('end')
    expect(again.at).toBe(0)
    expect(again.answers).toEqual([null, null])
  })

  it('drops the questions that are gone, keeping the answers of the others', () => {
    let state = play(startPractice(ITEMS, 'now', NOW), [true, false])
    state = keepQuestions(state, new Set(['b', 'c']))
    expect(state.items.map((item) => item.id)).toEqual(['b', 'c'])
    expect(state.answers).toEqual([{ chosen: [1], right: false }, null])
    expect(state.at).toBe(1)
    expect(state.shown).toBe(false)
  })
})

describe('parseSavedPractice', () => {
  it('reads back what was saved', () => {
    const state = answerCurrent(startPractice(ITEMS, 'now', NOW), [0], true)
    expect(parseSavedPractice(JSON.parse(JSON.stringify(state)))).toEqual(state)
  })

  it('refuses anything that is not a session this version wrote', () => {
    const good = startPractice(ITEMS, 'now', NOW)
    expect(parseSavedPractice(undefined)).toBeNull()
    expect(parseSavedPractice({ ...good, v: 2 })).toBeNull()
    expect(parseSavedPractice({ ...good, answers: [] })).toBeNull()
    expect(parseSavedPractice({ ...good, at: 9 })).toBeNull()
    expect(parseSavedPractice({ ...good, items: [] })).toBeNull()
    expect(parseSavedPractice({ ...good, check: 'later' })).toBeNull()
    expect(
      parseSavedPractice({
        ...good,
        items: [{ ...ITEMS[0], path: '../x.md' }, ITEMS[1], ITEMS[2]],
      }),
    ).toBeNull()
    // A question of the bank is always in a topic under questions/.
    expect(
      parseSavedPractice({
        ...good,
        items: [{ ...ITEMS[0], path: 'notes/x.md' }, ITEMS[1], ITEMS[2]],
      }),
    ).toBeNull()
    const lesson = { ...q('l-1', 'courses/Redes/01.md', 'Aula'), source: 'course', lesson: 'L1' }
    expect(parseSavedPractice({ ...good, items: [lesson, ITEMS[1], ITEMS[2]] })?.items[0]).toEqual(
      lesson,
    )
  })
})
