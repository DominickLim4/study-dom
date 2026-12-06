import type { ReviewItem, ReviewKey, ReviewQueue, ReviewRating } from '@/vault'

// A review session as a pure state machine over the queue the index gives. The screen only shows
// a state and turns keys into the functions below; the host records ratings and feeds every new
// reading of the queue in. Nothing here schedules: each item already carries its four previews.

/**
 * When nothing else is left, a card in its short learning steps (rated "de novo" a moment ago)
 * is shown again up to this long before it falls due, as flashcard apps do, so a session does not
 * stall on a one-minute wait.
 */
export const LEARN_AHEAD_MS = 20 * 60_000

/** In a mixed session, one loose activity comes after this many items of the queue. */
export const LOOSE_EVERY = 3

/**
 * A loose activity of a mixed session: a quiz of a lesson already done, practised outside the
 * schedule (it is never rated, so it never reaches the scheduler). The screen draws it by `key`.
 */
export interface LooseItem {
  key: string
  /** The lesson's title and its course's, to say where it comes from. */
  lesson: string
  course: string
}

export type RatingCounts = Record<ReviewRating, number>

export interface SessionState {
  phase:
    /** A card's front. */
    | 'front'
    /** A card's back, with the four ratings. */
    | 'back'
    /** A problem to redo: its attempt, in its workspace, is its review. */
    | 'problem'
    /** A loose activity of a mixed session (`loose`); never rated. */
    | 'practice'
    /** Waiting for the queue to show the last rating before choosing what comes next. */
    | 'loading'
    | 'done'
  current: ReviewItem | null
  /** The current item is no longer in the queue: it was reviewed elsewhere (another tab). */
  currentGone: boolean
  queue: ReviewQueue
  startedAt: number
  endedAt: number | null
  /** Ratings given in this session. */
  reviewed: number
  byRating: RatingCounts
  /** Problems that left the queue while shown here (their attempt was concluded). */
  problemsDone: number
  /**
   * When each item was rated here: a reading of the queue taken before the rating reached the
   * index still shows the item as it was, and must not bring it back.
   */
  rated: Partial<Record<ReviewKey, string>>
  /** Problems put aside for this session. */
  skipped: ReviewKey[]
  /** The item that left the screen last (rated, put aside, redone): what a mix starts away from. */
  last: ReviewItem | null
  /** Loose activities still to show, in order; empty unless the session is mixed. */
  practice: LooseItem[]
  /** The loose activity shown, in the 'practice' phase. */
  loose: LooseItem | null
  /** Loose activities shown and gone past. */
  practiced: number
  /** Items of the queue shown since the last loose activity. */
  sinceLoose: number
}

const NO_RATINGS: RatingCounts = { 1: 0, 2: 0, 3: 0, 4: 0 }

function inQueue(queue: ReviewQueue): ReviewItem[] {
  return [...queue.due, ...queue.fresh]
}

/** Whether the queue already shows the rating given here (or the item was never rated here). */
function settled(state: Pick<SessionState, 'rated'>, item: ReviewItem): boolean {
  const at = state.rated[item.key]
  if (at === undefined) return true
  return item.memory !== null && item.memory.lastReviewAt >= at
}

/** Ratings given here that the queue does not show yet. */
export function unsettled(state: Pick<SessionState, 'rated'>, queue: ReviewQueue): boolean {
  return inQueue(queue).some((item) => !settled(state, item))
}

/** A card in its short steps of the day, due later than `now`. */
function learningLater(item: ReviewItem, now: number): boolean {
  return item.memory !== null && item.memory.state !== 'review' && Date.parse(item.memory.due) > now
}

/**
 * What to show next: due items in the queue's order (most overdue first), then new cards, then,
 * when nothing else is left, a learning card due within LEARN_AHEAD_MS, the soonest first.
 * Items rated here that the queue does not show yet, and problems put aside, are left out.
 */
export function nextItem(
  queue: ReviewQueue,
  state: Pick<SessionState, 'rated' | 'skipped'>,
  now: number,
  exclude: ReviewKey | null = null,
): ReviewItem | null {
  const open = inQueue(queue).filter(
    (item) => item.key !== exclude && !state.skipped.includes(item.key) && settled(state, item),
  )
  const ready = open.find((item) => !learningLater(item, now))
  if (ready !== undefined) return ready
  const ahead = open
    .filter(
      (item) =>
        learningLater(item, now) && Date.parse(item.memory?.due ?? '') <= now + LEARN_AHEAD_MS,
    )
    .sort((a, b) => Date.parse(a.memory?.due ?? '') - Date.parse(b.memory?.due ?? ''))
  return ahead[0] ?? null
}

function show(state: SessionState, item: ReviewItem | null, now: number): SessionState {
  if (item === null)
    return { ...state, phase: 'done', current: null, currentGone: false, endedAt: now }
  return {
    ...state,
    phase: item.kind === 'problem' ? 'problem' : 'front',
    current: item,
    currentGone: false,
  }
}

/**
 * Shows what comes next: a loose activity when one is left and LOOSE_EVERY items of the queue were
 * shown since the last (or the queue has nothing ready), else `item` (null: the end).
 */
function proceed(state: SessionState, item: ReviewItem | null, now: number): SessionState {
  const [loose, ...rest] = state.practice
  if (loose !== undefined && (item === null || state.sinceLoose >= LOOSE_EVERY)) {
    return {
      ...state,
      phase: 'practice',
      current: null,
      currentGone: false,
      loose,
      practice: rest,
      sinceLoose: 0,
    }
  }
  const next = show({ ...state, loose: null }, item, now)
  return item === null ? next : { ...next, sinceLoose: state.sinceLoose + 1 }
}

/**
 * A session over `queue`; `practice` adds loose activities to it (a mixed session), shown between
 * its items and after them.
 */
export function startSession(
  queue: ReviewQueue,
  now: number,
  practice: readonly LooseItem[] = [],
): SessionState {
  const state: SessionState = {
    phase: 'loading',
    current: null,
    currentGone: false,
    queue,
    startedAt: now,
    endedAt: null,
    reviewed: 0,
    byRating: { ...NO_RATINGS },
    problemsDone: 0,
    rated: {},
    skipped: [],
    last: null,
    practice: [...practice],
    loose: null,
    practiced: 0,
    sinceLoose: 0,
  }
  return proceed(state, nextItem(queue, state, now), now)
}

/** "Continuar" past a loose activity: the next item, or the next activity. */
export function continuePractice(state: SessionState, now: number): SessionState {
  if (state.phase !== 'practice') return state
  const next = { ...state, loose: null, practiced: state.practiced + 1 }
  return proceed(next, nextItem(state.queue, next, now), now)
}

/** Space or Enter on a card's front. */
export function reveal(state: SessionState): SessionState {
  return state.phase === 'front' ? { ...state, phase: 'back' } : state
}

/**
 * A rating of the card shown (recorded by the caller at `at`, ISO). The next item comes from the
 * queue in hand when one is ready; otherwise the session waits for the queue to show the rating.
 */
export function rate(
  state: SessionState,
  rating: ReviewRating,
  at: string,
  now: number,
): SessionState {
  const item = state.current
  if (state.phase !== 'back' || item === null) return state
  const rated = { ...state.rated, [item.key]: at }
  const next: SessionState = {
    ...state,
    rated,
    reviewed: state.reviewed + 1,
    byRating: { ...state.byRating, [rating]: state.byRating[rating] + 1 },
    current: null,
    currentGone: false,
    phase: 'loading',
    last: item,
  }
  const candidate = nextItem(state.queue, next, now, item.key)
  return candidate === null ? next : proceed(next, candidate, now)
}

/** "Pular": a problem is left for later; it stays due, outside this session. */
export function skip(state: SessionState, now: number): SessionState {
  const item = state.current
  if (state.phase !== 'problem' || item === null) return state
  const next = { ...state, skipped: [...state.skipped, item.key], last: item }
  return proceed(next, nextItem(state.queue, next, now), now)
}

/** Escape, or the last item: the summary. */
export function finish(state: SessionState, now: number): SessionState {
  if (state.phase === 'done') return state
  return {
    ...state,
    phase: 'done',
    current: null,
    currentGone: false,
    loose: null,
    endedAt: now,
  }
}

/**
 * A new reading of the queue. What is shown stays shown: a card someone reviewed elsewhere is
 * marked as gone, not replaced, while a problem whose attempt was concluded leaves (that attempt
 * was its review). Waiting for a rating to show, the next item is chosen once the queue has it,
 * or with `final` from the queue as it is (it did not catch up in time).
 */
export function withQueue(
  state: SessionState,
  queue: ReviewQueue,
  now: number,
  options: { final?: boolean } = {},
): SessionState {
  const next = { ...state, queue }
  if (state.phase === 'done') return next
  const current = state.current
  if (current !== null) {
    const still = inQueue(queue).find((item) => item.key === current.key)
    if (current.kind === 'problem' && still === undefined) {
      const done = { ...next, problemsDone: state.problemsDone + 1, last: current }
      return proceed(done, nextItem(queue, done, now), now)
    }
    return { ...next, currentGone: still === undefined }
  }
  if (state.phase === 'loading') {
    // Until every rating given here shows, the order of what comes back is not known yet.
    if (unsettled(next, queue) && options.final !== true) return next
    return proceed(next, nextItem(queue, next, now), now)
  }
  return next
}

export interface SessionSummary {
  reviewed: number
  byRating: RatingCounts
  problemsDone: number
  /** Loose activities gone past (a mixed session). */
  practiced: number
  durationMs: number
  /** Items still due today, outside this session (later learning steps, problems put aside). */
  remaining: number
}

export function summary(state: SessionState, now: number): SessionSummary {
  return {
    reviewed: state.reviewed,
    byRating: state.byRating,
    problemsDone: state.problemsDone,
    practiced: state.practiced,
    durationMs: (state.endedAt ?? now) - state.startedAt,
    remaining: inQueue(state.queue).length,
  }
}

/** What there is today, for the screen before a session. */
export function todayCounts(queue: ReviewQueue): { due: number; fresh: number; done: number } {
  return { due: queue.counts.due, fresh: queue.fresh.length, done: queue.counts.doneToday }
}

/** True when nothing is to be reviewed now (not even ahead of a learning step). */
export function nothingToReview(queue: ReviewQueue, now: number): boolean {
  return nextItem(queue, { rated: {}, skipped: [] }, now) === null
}

/** The first day after today with something falling due, from the forecast. */
export function nextDueDay(queue: ReviewQueue): { date: string; due: number } | null {
  return queue.forecast.find((day) => day.date > queue.today && day.due > 0) ?? null
}
