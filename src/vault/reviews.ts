import { DefaultScheduler, type DefaultSchedulerCard } from 'ts-fsrs'
import type { VaultPath } from '@/platform/types'
import type { LogEvent, ReviewRating } from './log/events'
import {
  REVIEW_SETTINGS,
  addDays,
  dayOf,
  reviewKey,
  type CardSource,
  type ReviewItem,
  type ReviewKey,
  type ReviewMemory,
  type ReviewPreview,
  type ReviewQueue,
  type SkippedReview,
} from './review-format'

// Spaced repetition with FSRS. The schedule is a pure function of the log and of what the vault
// holds now (restriction 34): nothing here is stored. Loads the FSRS library: page code reaches
// this module only through code it loads on demand, or through the index worker.

type Scheduler = Awaited<ReturnType<typeof DefaultScheduler<'FSRS-7'>>>

const STATE_NAMES = { 1: 'learning', 2: 'review', 3: 'relearning' } as const
const STATE_NUMBERS = { learning: 1, review: 2, relearning: 3 } as const

function toMemory(card: DefaultSchedulerCard): ReviewMemory {
  const state = STATE_NAMES[card.state as 1 | 2 | 3]
  return {
    state,
    due: card.dueAt.toISOString(),
    lastReviewAt: (card.lastReviewAt ?? card.dueAt).toISOString(),
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
  }
}

/** FSRS's rating names, for the attempts of problems. */
export const ATTEMPT_RATING_TO_REVIEW = { hard: 2, ok: 3, easy: 4 } as const

/** Reviews with a fixed configuration: the library's scheduler behind plain JSON. */
export interface ReviewScheduler {
  readonly desiredRetention: number
  /** The memory after rating `key` at `at`; throws when the scheduler refuses (time going back). */
  review(key: ReviewKey, memory: ReviewMemory | null, rating: ReviewRating, at: Date): ReviewMemory
  /** What each of the four ratings would give at `now`, without recording anything. */
  preview(key: ReviewKey, memory: ReviewMemory | null, now: Date): ReviewPreview[]
}

class FsrsReviews implements ReviewScheduler {
  constructor(
    private readonly scheduler: Scheduler,
    readonly desiredRetention: number,
  ) {}

  private card(key: ReviewKey, memory: ReviewMemory | null, now: Date): DefaultSchedulerCard {
    if (memory === null) return this.scheduler.newCard({ now, cardId: key })
    return {
      ...this.scheduler.newCard({ now: new Date(memory.lastReviewAt), cardId: key }),
      stability: memory.stability,
      stabilityFast: memory.stabilityFast,
      difficulty: memory.difficulty,
      state: STATE_NUMBERS[memory.state],
      scheduleStatus: memory.state === 'review' ? 'review' : 'learning',
      dueAt: new Date(memory.due),
      lastReviewAt: new Date(memory.lastReviewAt),
      reps: memory.reps,
      lapses: memory.lapses,
      scheduledDays: memory.scheduledDays,
      learningStep: memory.learningStep,
    }
  }

  review(
    key: ReviewKey,
    memory: ReviewMemory | null,
    rating: ReviewRating,
    at: Date,
  ): ReviewMemory {
    const card = this.card(key, memory, at)
    return toMemory(this.scheduler.review({ card, grade: rating, now: at }).card)
  }

  /** Rates a card already in the library's form: no round trip through JSON in the reducer. */
  next(card: DefaultSchedulerCard, rating: ReviewRating, at: Date): DefaultSchedulerCard {
    return this.scheduler.review({ card, grade: rating, now: at }).card
  }

  fresh(key: ReviewKey, at: Date): DefaultSchedulerCard {
    return this.scheduler.newCard({ now: at, cardId: key })
  }

  preview(key: ReviewKey, memory: ReviewMemory | null, now: Date): ReviewPreview[] {
    // A review from a device whose clock runs ahead can be later than now: rate as of that time.
    const last = memory === null ? now.getTime() : Date.parse(memory.lastReviewAt)
    const when = new Date(Math.max(now.getTime(), last))
    const card = this.card(key, memory, when)
    const result: ReviewPreview[] = []
    for (const item of this.scheduler.preview({ card, now: when })) {
      result.push({
        rating: item.grade,
        due: item.card.dueAt.toISOString(),
        interval: item.card.dueAt.getTime() - now.getTime(),
      })
    }
    return result.sort((a, b) => a.rating - b.rating)
  }
}

/**
 * The scheduler with REVIEW_SETTINGS (the library's defaults, FSRS-7 pinned, no fuzz), or another
 * desired retention between 0 and 1 (exclusive).
 */
export async function createReviewScheduler(
  options: { desiredRetention?: number } = {},
): Promise<ReviewScheduler> {
  const desiredRetention = options.desiredRetention ?? REVIEW_SETTINGS.desiredRetention
  const scheduler = await DefaultScheduler({
    version: REVIEW_SETTINGS.version,
    desiredRetention,
    enableFuzz: REVIEW_SETTINGS.enableFuzz,
  })
  return new FsrsReviews(scheduler, desiredRetention)
}

/** What can be reviewed now: the ids of the cards and problems in the vault. */
export interface ReviewCatalog {
  cards: ReadonlySet<string>
  problems: ReadonlySet<string>
}

/** The state of every item after the whole log. */
export interface ReviewLedger {
  memory: Map<ReviewKey, ReviewMemory>
  /** Every review applied, in log order. */
  applied: { key: ReviewKey; at: string }[]
  /** The first review of every card id in the log, applied or not (a deleted card still counts). */
  firstCardReview: Map<string, string>
  skipped: SkippedReview[]
}

/** The review an event stands for: a review event, or an attempt at a problem. */
function asReview(
  event: LogEvent,
): { key: ReviewKey; rating: ReviewRating; solved: boolean; explicit: boolean } | null {
  if (event.type === 'review') {
    return {
      key: reviewKey(event.kind, event.item),
      rating: event.rating,
      solved: false,
      explicit: true,
    }
  }
  if (event.type === 'attempt') {
    const solved = event.total > 0 && event.passed === event.total
    const rating: ReviewRating = solved
      ? event.rating === undefined
        ? 3
        : ATTEMPT_RATING_TO_REVIEW[event.rating]
      : 1
    return { key: reviewKey('problem', event.problem), rating, solved, explicit: false }
  }
  return null
}

/**
 * Folds the log into the FSRS state of each item (R1). `events` must be the merged log (see
 * mergeEvents): de-duplicated by id and ordered by (at, id), so the same events give the same
 * states whatever order they arrived in, and two reviews at the same instant go by id.
 *
 * A card's history is its id's: editing or moving the block keeps it; a deleted card's events are
 * skipped ('unknown') and its history returns with it. A problem enters the schedule with its
 * first solved attempt; after that a failed attempt is "again", a solved one is its rating (hard,
 * ok → good, easy; none → good), and review events of kind 'problem' count too. Quizzes and
 * exercises are not scheduled.
 */
export function reduceReviews(
  events: readonly LogEvent[],
  catalog: ReviewCatalog,
  scheduler: ReviewScheduler,
): ReviewLedger {
  if (!(scheduler instanceof FsrsReviews)) throw new TypeError('use createReviewScheduler')
  const cards = new Map<ReviewKey, DefaultSchedulerCard>()
  const ledger: ReviewLedger = {
    memory: new Map(),
    applied: [],
    firstCardReview: new Map(),
    skipped: [],
  }
  for (const event of events) {
    const review = asReview(event)
    if (review === null) continue
    const { key } = review
    if (
      event.type === 'review' &&
      event.kind === 'card' &&
      !ledger.firstCardReview.has(event.item)
    ) {
      ledger.firstCardReview.set(event.item, event.at)
    }
    const id = key.slice(key.indexOf(':') + 1)
    const known = key.startsWith('card:') ? catalog.cards.has(id) : catalog.problems.has(id)
    if (!known) {
      if (review.explicit || review.solved || cards.has(key)) {
        ledger.skipped.push({ event: event.id, key, reason: 'unknown' })
      }
      continue
    }
    const before = cards.get(key)
    if (before === undefined && key.startsWith('problem:') && !review.solved) {
      // Attempts before the first solved one are practice, not reviews.
      if (review.explicit) ledger.skipped.push({ event: event.id, key, reason: 'not-scheduled' })
      continue
    }
    const at = new Date(event.at)
    try {
      cards.set(key, scheduler.next(before ?? scheduler.fresh(key, at), review.rating, at))
      ledger.applied.push({ key, at: event.at })
    } catch {
      ledger.skipped.push({ event: event.id, key, reason: 'rejected' })
    }
  }
  for (const [key, card] of cards) ledger.memory.set(key, toMemory(card))
  return ledger
}

/** The cards and problems of the vault, as the queue shows them. */
export interface ReviewSources {
  /** Card id → the notes it is written in, by path then line. */
  cards: ReadonlyMap<string, readonly CardSource[]>
  /** Problem id → its problem.md (the first by path) and every folder with that id. */
  problems: ReadonlyMap<
    string,
    { path: VaultPath; dir: VaultPath; title: string; paths: VaultPath[] }
  >
  broken: ReviewQueue['broken']
}

export interface QueueOptions {
  /** An IANA time zone for the calendar day; the local one when absent. */
  timeZone?: string
  newPerDay?: number
  forecastDays?: number
}

/**
 * The review queue at `now` (R3: days are local calendar days). Due: every scheduled item whose
 * due time falls on today or before, most overdue first. New: cards never reviewed, in note order,
 * up to `newPerDay` minus the cards first reviewed today on any device. Forecast: per day from
 * today, the items falling due that day (the overdue ones on today).
 */
export function buildReviewQueue(
  ledger: ReviewLedger,
  sources: ReviewSources,
  now: Date,
  scheduler: ReviewScheduler,
  options: QueueOptions = {},
): ReviewQueue {
  const zone = options.timeZone
  const today = dayOf(now, zone)
  const newPerDay = options.newPerDay ?? REVIEW_SETTINGS.newPerDay
  const forecastDays = options.forecastDays ?? REVIEW_SETTINGS.forecastDays

  const describe = (key: ReviewKey, memory: ReviewMemory | null): ReviewItem => {
    const kind = key.startsWith('card:') ? 'card' : 'problem'
    const id = key.slice(kind.length + 1)
    const item: ReviewItem = { key, kind, id, memory, preview: scheduler.preview(key, memory, now) }
    const card = sources.cards.get(id)
    const problem = sources.problems.get(id)
    if (kind === 'card' && card?.[0] !== undefined) {
      const first = card[0]
      item.card = {
        front: first.front,
        back: first.back,
        sources: card.map((source) => ({ ...source })),
      }
      if (first.frontImage !== undefined) item.card.frontImage = { ...first.frontImage }
      if (first.backImage !== undefined) item.card.backImage = { ...first.backImage }
    }
    if (kind === 'problem' && problem !== undefined) {
      item.problem = { ...problem, paths: [...problem.paths] }
    }
    return item
  }

  const last = addDays(today, forecastDays - 1)
  const forecast = new Map<string, number>()
  for (let day = 0; day < forecastDays; day++) forecast.set(addDays(today, day), 0)
  const due: [ReviewKey, ReviewMemory][] = []
  for (const [key, memory] of ledger.memory) {
    const day = dayOf(new Date(memory.due), zone)
    if (day <= today) {
      due.push([key, memory])
      forecast.set(today, (forecast.get(today) ?? 0) + 1)
    } else if (day <= last) {
      forecast.set(day, (forecast.get(day) ?? 0) + 1)
    }
  }
  due.sort(([ka, a], [kb, b]) =>
    a.due < b.due ? -1 : a.due > b.due ? 1 : ka < kb ? -1 : ka > kb ? 1 : 0,
  )

  let startedToday = 0
  for (const at of ledger.firstCardReview.values())
    if (dayOf(new Date(at), zone) === today) startedToday++
  const unseen = [...sources.cards]
    .filter(([id]) => !ledger.memory.has(reviewKey('card', id)))
    .sort(([ia, a], [ib, b]) => {
      const [sa, sb] = [a[0], b[0]]
      if (sa?.path !== sb?.path) return (sa?.path ?? '') < (sb?.path ?? '') ? -1 : 1
      return (sa?.line ?? 0) - (sb?.line ?? 0) || (ia < ib ? -1 : ia > ib ? 1 : 0)
    })
  const allowed = Math.max(0, newPerDay - startedToday)
  const fresh = unseen.slice(0, allowed).map(([id]) => describe(reviewKey('card', id), null))

  const duplicates: ReviewQueue['duplicates'] = []
  for (const [id, list] of sources.cards) {
    if (list.length > 1) {
      duplicates.push({
        id,
        sources: list.map(({ path, title, line }) => ({ path, title, line })),
      })
    }
  }
  duplicates.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  return {
    now: now.toISOString(),
    today,
    due: due.map(([key, memory]) => describe(key, memory)),
    fresh,
    counts: {
      due: due.length,
      fresh: fresh.length,
      unseen: unseen.length,
      startedToday,
      doneToday: ledger.applied.filter((review) => dayOf(new Date(review.at), zone) === today)
        .length,
    },
    forecast: [...forecast].map(([date, count]) => ({ date, due: count })),
    duplicates,
    broken: sources.broken.map((entry) => ({ ...entry })),
    skipped: ledger.skipped.map((entry) => ({ ...entry })),
  }
}
