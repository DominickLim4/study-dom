import { z } from 'zod'
import { isQuestionTopicPath, normalizePath } from '@/vault'
import type { PlannedQuestion, PracticeCheck } from './plan'

// A practice session as plain data: which questions, in which order, what was answered and where
// the person is. Kept on the device while it runs (leaving and coming back resumes it); the
// questions' text is read from the vault again on resume, so an edit made meanwhile shows.

export interface SessionAnswer {
  /** Option indexes chosen. */
  chosen: number[]
  right: boolean
}

export interface PracticeState {
  v: 1
  check: PracticeCheck
  items: PlannedQuestion[]
  /** One per item; null until answered. */
  answers: (SessionAnswer | null)[]
  /** The question shown; `items.length` once the session is over. */
  at: number
  /** Whether the answer of the question at `at` is being shown (correction right away). */
  shown: boolean
  startedAt: string
}

export function startPractice(
  items: readonly PlannedQuestion[],
  check: PracticeCheck,
  now: Date,
): PracticeState {
  return {
    v: 1,
    check,
    items: [...items],
    answers: items.map(() => null),
    at: 0,
    shown: false,
    startedAt: now.toISOString(),
  }
}

export function currentQuestion(state: PracticeState): PlannedQuestion | null {
  return state.items[state.at] ?? null
}

export function isFinished(state: PracticeState): boolean {
  return state.at >= state.items.length
}

/**
 * Records the answer to the question shown. Correcting right away, the answer is then shown until
 * nextQuestion; correcting at the end, the next question comes at once.
 */
export function answerCurrent(
  state: PracticeState,
  chosen: readonly number[],
  right: boolean,
): PracticeState {
  if (isFinished(state) || state.answers[state.at] !== null) return state
  const answers = [...state.answers]
  answers[state.at] = { chosen: [...new Set(chosen)].sort((a, b) => a - b), right }
  return state.check === 'now'
    ? { ...state, answers, shown: true }
    : { ...state, answers, at: state.at + 1, shown: false }
}

export function nextQuestion(state: PracticeState): PracticeState {
  if (isFinished(state)) return state
  return { ...state, at: state.at + 1, shown: false }
}

export interface TopicResult {
  path: string
  title: string
  right: number
  total: number
}

export interface PracticeResult {
  right: number
  total: number
  /** In the order each topic first came up. */
  topics: TopicResult[]
  /** The questions answered wrong, with what was chosen (one left unanswered is not here). */
  wrong: { question: PlannedQuestion; chosen: number[] }[]
}

export function practiceResult(state: PracticeState): PracticeResult {
  const topics = new Map<string, TopicResult>()
  const wrong: PracticeResult['wrong'] = []
  let right = 0
  state.items.forEach((question, index) => {
    const answer = state.answers[index] ?? null
    const topic = topics.get(question.path) ?? {
      path: question.path,
      title: question.title,
      right: 0,
      total: 0,
    }
    topic.total++
    if (answer?.right === true) {
      topic.right++
      right++
    } else if (answer !== null) {
      wrong.push({ question, chosen: answer.chosen })
    }
    topics.set(question.path, topic)
  })
  return { right, total: state.items.length, topics: [...topics.values()], wrong }
}

/** A new session with only the questions answered wrong, corrected the same way. */
export function retryWrong(state: PracticeState, now: Date): PracticeState {
  return startPractice(
    practiceResult(state).wrong.map((entry) => entry.question),
    state.check,
    now,
  )
}

/**
 * The session without the questions whose id is not in `present` (deleted or changed meanwhile).
 * The question shown stays the first unanswered one that is left.
 */
export function keepQuestions(state: PracticeState, present: ReadonlySet<string>): PracticeState {
  const keep = state.items.map((item) => present.has(item.id))
  if (keep.every(Boolean)) return state
  const items = state.items.filter((_, index) => keep[index])
  const answers = state.answers.filter((_, index) => keep[index])
  const before = keep.slice(0, state.at).filter(Boolean).length
  const shownKept = state.shown && keep[state.at] === true
  return { ...state, items, answers, at: before, shown: shownKept }
}

function isVaultPath(value: string): boolean {
  try {
    return value !== '' && normalizePath(value) === value
  } catch {
    return false
  }
}

const plannedSchema = z
  .object({
    id: z.string().min(1).max(200),
    path: z.string().max(4096).refine(isVaultPath),
    source: z.enum(['own', 'course']),
    title: z.string().max(400),
    lesson: z.string().min(1).max(200).optional(),
  })
  // A question of the bank is always in a topic under questions/ (its answers are logged by it).
  .refine((item) => item.source !== 'own' || isQuestionTopicPath(item.path))

const savedSchema = z
  .object({
    v: z.literal(1),
    check: z.enum(['now', 'end']),
    items: z.array(plannedSchema).min(1).max(5000),
    answers: z.array(
      z
        .object({
          chosen: z.array(z.number().int().nonnegative().max(20)).max(20),
          right: z.boolean(),
        })
        .nullable(),
    ),
    at: z.number().int().nonnegative(),
    shown: z.boolean(),
    startedAt: z.string().max(40),
  })
  .refine((saved) => saved.answers.length === saved.items.length && saved.at <= saved.items.length)

/** A session saved on the device, or null when it is not one this version wrote. */
export function parseSavedPractice(value: unknown): PracticeState | null {
  const parsed = savedSchema.safeParse(value)
  if (!parsed.success) return null
  const saved = parsed.data
  return {
    ...saved,
    items: saved.items.map((item) => ({
      id: item.id,
      path: item.path,
      source: item.source,
      title: item.title,
      ...(item.lesson === undefined ? {} : { lesson: item.lesson }),
    })),
  }
}
