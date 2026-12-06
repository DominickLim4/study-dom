import type { StudyStep } from './plan'

// The "Estudar agora" session as a pure state machine. The app keeps it on this device (it is
// never written to the vault) so a reload finds it where it was; every step is done in the screen
// that already exists for it, and the log those screens write is what tells a step was done.

/** The reviews step ends after this long, or when the queue has nothing ready. */
export const REVIEW_BUDGET_MS = 10 * 60_000

export type StepStatus =
  /** Not begun. */
  | 'pending'
  | 'active'
  | 'done'
  | 'skipped'
  /** Nothing to do in it: passed by, with its reason. */
  | 'empty'
  /** The session was ended while in it. */
  | 'left'

export interface StepState {
  step: StudyStep
  status: StepStatus
  startedAt?: number
  endedAt?: number
  /** For the reviews: how many were done while it was the current step. */
  reviews?: number
}

export interface StudyState {
  v: 1
  startedAt: number
  /** null while the session goes on. */
  endedAt: number | null
  steps: StepState[]
  /** Reviews already done today when the session began (the queue's count). */
  reviewsBefore: number
  /**
   * The id of the focus session this session started, which it stops at its end if that one is
   * still running; null when it started none (one was already running, or starting failed).
   */
  focusId: string | null
}

export interface StepDetail {
  reviews?: number
}

/** Begins at the first step with something to do; with none, the session is over at once. */
export function startStudy(
  steps: readonly StudyStep[],
  now: number,
  options: { reviewsBefore: number; focusId: string | null },
): StudyState {
  const state: StudyState = {
    v: 1,
    startedAt: now,
    endedAt: null,
    steps: steps.map((step) => ({ step, status: step.kind === 'empty' ? 'empty' : 'pending' })),
    reviewsBefore: options.reviewsBefore,
    focusId: options.focusId,
  }
  return activateNext(state, now)
}

function activateNext(state: StudyState, now: number): StudyState {
  const next = state.steps.findIndex((step) => step.status === 'pending')
  if (next === -1) return { ...state, endedAt: now }
  return {
    ...state,
    steps: state.steps.map((step, index) =>
      index === next ? { ...step, status: 'active', startedAt: now } : step,
    ),
  }
}

/** The current step and its place in `steps`; null once the session is over. */
export function activeStep(state: StudyState): (StepState & { index: number }) | null {
  if (state.endedAt !== null) return null
  const index = state.steps.findIndex((step) => step.status === 'active')
  const found = state.steps[index]
  return found === undefined ? null : { ...found, index }
}

/** "Etapa 2 de 3": the current step among the steps with something to do. */
export function progressOf(state: StudyState): { position: number; total: number } {
  const real = state.steps.filter((step) => step.status !== 'empty')
  const position = real.findIndex((step) => step.status === 'active')
  return { position: position === -1 ? real.length : position + 1, total: real.length }
}

function closeActive(
  state: StudyState,
  now: number,
  status: StepStatus,
  detail: StepDetail,
): StudyState {
  return {
    ...state,
    steps: state.steps.map((step) =>
      step.status === 'active'
        ? {
            ...step,
            status,
            endedAt: now,
            ...(detail.reviews === undefined ? {} : { reviews: detail.reviews }),
          }
        : step,
    ),
  }
}

/** The current step is over (done, or skipped), and the next one begins; after the last, the end. */
export function advance(
  state: StudyState,
  now: number,
  outcome: 'done' | 'skipped',
  detail: StepDetail = {},
): StudyState {
  if (activeStep(state) === null) return state
  return activateNext(closeActive(state, now, outcome, detail), now)
}

/** "Encerrar": the current step is left where it was, and the later ones are not begun. */
export function endStudy(state: StudyState, now: number, detail: StepDetail = {}): StudyState {
  if (state.endedAt !== null) return state
  return { ...closeActive(state, now, 'left', detail), endedAt: now }
}

/**
 * Whether the focus session running now (its id, or null for none) is the one this session started:
 * the only one its end stops. One the person started after stopping it goes on.
 */
export function ownsFocus(state: StudyState, running: string | null): boolean {
  return state.focusId !== null && state.focusId === running
}

export interface StudyFacts {
  /** The review queue has something ready now. */
  reviewReady: boolean
  /** The last attempt at the current step's problem (ISO), if any. */
  attemptAt: string | null
  /** When the current step's lesson was marked done (ISO), if it was. */
  lessonDoneAt: string | null
}

/**
 * Whether the current step's work is over, from what the log says: the reviews once their time
 * budget is spent or the queue has nothing ready; a problem once an attempt was concluded since the
 * session began (in this step, or in the reviews before it); a lesson once it was marked done
 * since then.
 */
export function stepComplete(state: StudyState, facts: StudyFacts, now: number): boolean {
  const current = activeStep(state)
  if (current === null) return false
  const since = (at: string | null) => at !== null && Date.parse(at) >= state.startedAt
  switch (current.step.kind) {
    case 'review':
      return !facts.reviewReady || now - (current.startedAt ?? now) >= REVIEW_BUDGET_MS
    case 'problem':
      return since(facts.attemptAt)
    case 'lesson':
      return since(facts.lessonDoneAt)
    case 'empty':
      return true
  }
}

export interface StudySummary {
  durationMs: number
  done: number
  skipped: number
  reviews: number
  steps: { step: StudyStep; status: StepStatus; reviews?: number }[]
}

export function studySummary(state: StudyState): StudySummary {
  return {
    durationMs: (state.endedAt ?? state.startedAt) - state.startedAt,
    done: state.steps.filter((step) => step.status === 'done').length,
    skipped: state.steps.filter((step) => step.status === 'skipped').length,
    reviews: state.steps.reduce((sum, step) => sum + (step.reviews ?? 0), 0),
    steps: state.steps.map(({ step, status, reviews }) => ({
      step,
      status,
      ...(reviews === undefined ? {} : { reviews }),
    })),
  }
}

// ---- reading back what this device stored ---------------------------------------------------

const STATUSES: readonly StepStatus[] = ['pending', 'active', 'done', 'skipped', 'empty', 'left']

type Bag = Record<string, unknown>

const isBag = (value: unknown): value is Bag =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
const optional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value)

function isStep(value: unknown): value is StudyStep {
  if (!isBag(value)) return false
  switch (value['kind']) {
    case 'review':
      return isTime(value['due']) && isTime(value['fresh'])
    case 'problem':
      return (
        isText(value['dir']) &&
        isText(value['path']) &&
        typeof value['title'] === 'string' &&
        ['due', 'unsolved', 'untried', 'review'].includes(value['reason'] as string) &&
        optional(value['id'], isText) &&
        optional(value['pattern'], isText)
      )
    case 'lesson':
      return (
        isText(value['dir']) &&
        typeof value['course'] === 'string' &&
        isText(value['target']) &&
        isText(value['path']) &&
        typeof value['title'] === 'string' &&
        optional(value['id'], isText) &&
        optional(value['roadmap'], (roadmap) => typeof roadmap === 'string')
      )
    case 'empty':
      return (
        ['review', 'problem', 'lesson'].includes(value['of'] as string) &&
        ['nothing-due', 'no-problem', 'no-course'].includes(value['reason'] as string)
      )
    default:
      return false
  }
}

function isStepState(value: unknown): value is StepState {
  return (
    isBag(value) &&
    isStep(value['step']) &&
    STATUSES.includes(value['status'] as StepStatus) &&
    optional(value['startedAt'], isTime) &&
    optional(value['endedAt'], isTime) &&
    optional(value['reviews'], isTime)
  )
}

/**
 * A stored session, checked; null for anything that is not one (another version, damage). A session
 * stored before the focus id was kept (`focus: boolean`) is read as owning no focus: which one it
 * started is not known, so its end stops none.
 */
export function parseStudyState(value: unknown): StudyState | null {
  if (!isBag(value) || value['v'] !== 1) return null
  const steps = value['steps']
  if (
    !isTime(value['startedAt']) ||
    !(value['endedAt'] === null || isTime(value['endedAt'])) ||
    !Array.isArray(steps) ||
    steps.length > 10 ||
    !steps.every(isStepState) ||
    !isTime(value['reviewsBefore'])
  ) {
    return null
  }
  const focusId = value['focusId']
  if (focusId === null || isText(focusId)) return value as unknown as StudyState
  if (focusId !== undefined || typeof value['focus'] !== 'boolean') return null
  const read: Bag = { ...value, focusId: null }
  delete read['focus']
  return read as unknown as StudyState
}
