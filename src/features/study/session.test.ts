import { describe, expect, it } from 'vitest'
import type { StudyStep } from './plan'
import {
  REVIEW_BUDGET_MS,
  activeStep,
  advance,
  endStudy,
  ownsFocus,
  parseStudyState,
  progressOf,
  startStudy,
  stepComplete,
  studySummary,
  type StudyState,
} from './session'

// The "Estudar agora" session as a pure state machine: steps in order, the empty ones passed by
// with their reason, the current one done or skipped, the end and a short summary.

const NOW = Date.parse('2026-12-06T18:00:00.000Z')
const MIN = 60_000

const review: StudyStep = { kind: 'review', due: 4, fresh: 2 }
const problem: StudyStep = {
  kind: 'problem',
  dir: 'problems/ilhas',
  path: 'problems/ilhas/problem.md',
  title: 'Ilhas',
  id: 'p-ilhas',
  reason: 'due',
}
const lesson: StudyStep = {
  kind: 'lesson',
  dir: 'courses/py',
  course: 'Python',
  target: 'funcoes',
  path: 'courses/py/funcoes.md',
  title: 'Funções',
  id: 'l-funcoes',
}
const noCourse: StudyStep = { kind: 'empty', of: 'lesson', reason: 'no-course' }
const nothingDue: StudyStep = { kind: 'empty', of: 'review', reason: 'nothing-due' }

const FOCUS_ID = '01JE3333333333333333333333'
const start = (steps: StudyStep[]) =>
  startStudy(steps, NOW, { reviewsBefore: 3, focusId: FOCUS_ID })

describe('a study session', () => {
  it('starts at the first step with something to do, passing the empty ones by', () => {
    const state = start([nothingDue, problem, noCourse])
    expect(state.steps.map((step) => step.status)).toEqual(['empty', 'active', 'empty'])
    expect(activeStep(state)?.step).toEqual(problem)
    expect(state.steps[1]?.startedAt).toBe(NOW)
    expect(progressOf(state)).toEqual({ position: 1, total: 1 })
    expect(state.endedAt).toBeNull()
  })

  it('goes from step to step, done or skipped, and ends after the last', () => {
    let state = start([review, problem, lesson])
    expect(progressOf(state)).toEqual({ position: 1, total: 3 })
    state = advance(state, NOW + 8 * MIN, 'done', { reviews: 6 })
    expect(state.steps[0]).toMatchObject({ status: 'done', endedAt: NOW + 8 * MIN, reviews: 6 })
    expect(activeStep(state)?.step).toEqual(problem)
    expect(state.steps[1]?.startedAt).toBe(NOW + 8 * MIN)
    expect(progressOf(state)).toEqual({ position: 2, total: 3 })
    state = advance(state, NOW + 9 * MIN, 'skipped')
    expect(state.steps[1]?.status).toBe('skipped')
    state = advance(state, NOW + 30 * MIN, 'done')
    expect(activeStep(state)).toBeNull()
    expect(state.endedAt).toBe(NOW + 30 * MIN)
    expect(advance(state, NOW + 31 * MIN, 'done')).toBe(state)
  })

  it('ends early: the current step is left, the later ones not begun', () => {
    let state = start([review, problem, lesson])
    state = endStudy(state, NOW + 2 * MIN, { reviews: 1 })
    expect(state.steps.map((step) => step.status)).toEqual(['left', 'pending', 'pending'])
    expect(state.steps[0]?.reviews).toBe(1)
    expect(state.endedAt).toBe(NOW + 2 * MIN)
    expect(endStudy(state, NOW + 3 * MIN)).toBe(state)
  })

  it('is over from the start when every step is empty', () => {
    const state = start([
      nothingDue,
      { kind: 'empty', of: 'problem', reason: 'no-problem' },
      noCourse,
    ])
    expect(activeStep(state)).toBeNull()
    expect(state.endedAt).toBe(NOW)
  })

  it('sums up what was done', () => {
    let state = start([review, problem, noCourse])
    state = advance(state, NOW + 10 * MIN, 'done', { reviews: 9 })
    state = advance(state, NOW + 35 * MIN, 'done')
    expect(studySummary(state)).toEqual({
      durationMs: 35 * MIN,
      done: 2,
      skipped: 0,
      reviews: 9,
      steps: [
        { step: review, status: 'done', reviews: 9 },
        { step: problem, status: 'done' },
        { step: noCourse, status: 'empty' },
      ],
    })
  })
})

// The session stops at its end only the focus session it started itself: one the person started
// later, after stopping that one, goes on.
describe('ownsFocus', () => {
  it('is the focus session the study session started, while it runs', () => {
    const state = start([review])
    expect(state.focusId).toBe(FOCUS_ID)
    expect(ownsFocus(state, FOCUS_ID)).toBe(true)
  })

  it('is not another focus session, nor none', () => {
    const state = start([review])
    expect(ownsFocus(state, '01JE4444444444444444444444')).toBe(false)
    expect(ownsFocus(state, null)).toBe(false)
  })

  it('is nothing when the session started no focus', () => {
    const state = startStudy([review], NOW, { reviewsBefore: 0, focusId: null })
    expect(ownsFocus(state, FOCUS_ID)).toBe(false)
    expect(ownsFocus(state, null)).toBe(false)
  })
})

describe('stepComplete', () => {
  const facts = { reviewReady: true, attemptAt: null, lessonDoneAt: null }

  it('ends the reviews at the time budget or when the queue has nothing ready', () => {
    const state = start([review, problem])
    expect(stepComplete(state, facts, NOW + REVIEW_BUDGET_MS - 1)).toBe(false)
    expect(stepComplete(state, facts, NOW + REVIEW_BUDGET_MS)).toBe(true)
    expect(stepComplete(state, { ...facts, reviewReady: false }, NOW + MIN)).toBe(true)
  })

  it('takes an attempt or a lesson done since the session began', () => {
    const atProblem = start([problem])
    const before = new Date(NOW - MIN).toISOString()
    const after = new Date(NOW + MIN).toISOString()
    expect(stepComplete(atProblem, { ...facts, attemptAt: before }, NOW + 2 * MIN)).toBe(false)
    expect(stepComplete(atProblem, { ...facts, attemptAt: after }, NOW + 2 * MIN)).toBe(true)
    const atLesson = start([lesson])
    expect(stepComplete(atLesson, { ...facts, lessonDoneAt: after }, NOW + 2 * MIN)).toBe(true)
    expect(stepComplete(atLesson, facts, NOW + 2 * MIN)).toBe(false)
  })
})

describe('parseStudyState', () => {
  it('reads back what was stored', () => {
    const state = advance(start([review, problem, lesson]), NOW + MIN, 'done', { reviews: 2 })
    const stored: unknown = JSON.parse(JSON.stringify(state))
    expect(parseStudyState(stored)).toEqual(state)
  })

  it('refuses anything else', () => {
    const state: StudyState = start([review])
    expect(parseStudyState(null)).toBeNull()
    expect(parseStudyState({ ...state, v: 2 })).toBeNull()
    expect(
      parseStudyState({ ...state, steps: [{ status: 'active', step: { kind: 'x' } }] }),
    ).toBeNull()
    expect(parseStudyState({ ...state, startedAt: 'ontem' })).toBeNull()
    expect(parseStudyState({ ...state, steps: [{ status: 'mystery', step: review }] })).toBeNull()
    expect(parseStudyState({ ...state, focusId: 7 })).toBeNull()
    expect(parseStudyState({ ...state, focusId: '' })).toBeNull()
  })

  it('reads a session stored before it kept the focus id, owning no focus', () => {
    const state = start([review, problem])
    const old = JSON.parse(JSON.stringify(state)) as Record<string, unknown>
    delete old['focusId']
    for (const focus of [true, false]) {
      const parsed = parseStudyState({ ...old, focus })
      expect(parsed).toEqual({ ...state, focusId: null })
      expect(parsed !== null && ownsFocus(parsed, FOCUS_ID)).toBe(false)
    }
    expect(parseStudyState({ ...old, focus: 'sim' })).toBeNull()
    expect(parseStudyState(old)).toBeNull()
  })
})
