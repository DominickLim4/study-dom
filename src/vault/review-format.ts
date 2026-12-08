import type { VaultPath } from '@/platform/types'
import { localDate } from './dates'
import type { DeckMedia } from './deck-format'
import type { ReviewKind, ReviewRating } from './log/events'

// Spaced repetition: the names, settings and shapes shared by the scheduler (reviews.ts, which
// loads the FSRS library), the index and the screens. No FSRS and no YAML here: page code may
// import this module.

/**
 * The scheduler's settings. Everything else is the FSRS library's default: model FSRS-7 with its
 * preset weights, learning steps 1 and 10 minutes, relearning step 10 minutes, at most 36500
 * days between reviews. `desiredRetention` is the one a settings screen may later change.
 */
export const REVIEW_SETTINGS = {
  /** Pinned, so a library update cannot change the model under an existing log. */
  version: 'FSRS-7',
  desiredRetention: 0.9,
  /** No random spread of intervals: the schedule is a pure function of the log (restriction 34). */
  enableFuzz: false,
  /** New cards a day, counted across sessions and devices from the log. */
  newPerDay: 20,
  /** Days of the forecast, today included. */
  forecastDays: 30,
} as const

export const RATING_NAMES: Record<ReviewRating, 'again' | 'hard' | 'good' | 'easy'> = {
  1: 'again',
  2: 'hard',
  3: 'good',
  4: 'easy',
}

/** What is reviewed, by kind and id: 'card:c-01J…', 'problem:01J…'. */
export type ReviewKey = `${ReviewKind}:${string}`

export function reviewKey(kind: ReviewKind, id: string): ReviewKey {
  return `${kind}:${id}`
}

/** The FSRS memory of an item after its reviews, in plain JSON. */
export interface ReviewMemory {
  /** learning and relearning: inside the short steps of a day; review: spaced out. */
  state: 'learning' | 'review' | 'relearning'
  /** When it is due, ISO UTC. */
  due: string
  lastReviewAt: string
  stability: number
  stabilityFast: number
  difficulty: number
  /** Reviews applied, and how many were "again" after the item was learned. */
  reps: number
  lapses: number
  scheduledDays: number
  learningStep: number
}

/** What one rating would do now: shown on its button. */
export interface ReviewPreview {
  rating: ReviewRating
  due: string
  /** Milliseconds from now to `due`. */
  interval: number
}

/** A note a card is written in. */
export interface CardSource {
  path: VaultPath
  /** The note's title: its file name without '.md'; for a pack's deck.md, the pack's title. */
  title: string
  /** 0-based line of the block's opening fence in the note's body. */
  line: number
  /** '' for a side that is only an image. */
  front: string
  back: string
  /**
   * The side's image: a path relative to the note's folder, inside its media/ folder (for a
   * pack, the pack's), checked against the vault's files.
   */
  frontImage?: DeckMedia
  backImage?: DeckMedia
}

/** One item to review now: due, or new. */
export interface ReviewItem {
  key: ReviewKey
  kind: ReviewKind
  id: string
  /** null: never reviewed (a new card). */
  memory: ReviewMemory | null
  /** The four ratings, as of the queue's `now`. */
  preview: ReviewPreview[]
  /** For a card: the text of its first source, and every note that has it (by path). */
  card?: {
    front: string
    back: string
    frontImage?: DeckMedia
    backImage?: DeckMedia
    sources: CardSource[]
  }
  /** For a problem: its problem.md, and every problem folder with the same id. */
  problem?: { path: VaultPath; dir: VaultPath; title: string; paths: VaultPath[] }
}

/** An event the scheduler did not apply, and why. */
export interface SkippedReview {
  /** The event's id. */
  event: string
  key: ReviewKey
  /**
   * unknown: no card or problem with this id is in the vault now (its history comes back with it);
   * not-scheduled: a problem review before the problem's first solved attempt; rejected: the
   * scheduler refused it.
   */
  reason: 'unknown' | 'not-scheduled' | 'rejected'
}

export interface ReviewQueue {
  now: string
  /** The local calendar day of `now`, 'AAAA-MM-DD'. */
  today: string
  /** Due by the end of today, most overdue first. */
  due: ReviewItem[]
  /** New cards for today, after the ones already started today, in note order. */
  fresh: ReviewItem[]
  counts: {
    /** Items due by the end of today. */
    due: number
    /** New cards still allowed today (at most the cards not reviewed yet). */
    fresh: number
    /** Cards never reviewed, in all. */
    unseen: number
    /** Cards first reviewed today, on any device. */
    startedToday: number
    /** Reviews applied today: card reviews and the attempts or reviews of scheduled problems. */
    doneToday: number
  }
  /** For each of the next `forecastDays` days from today: items falling due that day (overdue on today). */
  forecast: { date: string; due: number }[]
  /** Card ids written in more than one note: one card, several sources. */
  duplicates: { id: string; sources: { path: VaultPath; title: string; line: number }[] }[]
  /** Card blocks that cannot be scheduled. */
  broken: { path: VaultPath; title: string; line: number; message: string }[]
  skipped: SkippedReview[]
}

const dayFormats = new Map<string, Intl.DateTimeFormat>()

/**
 * The calendar day of `time` as 'AAAA-MM-DD': in the local time zone, or in `timeZone` (an IANA
 * name such as 'America/Sao_Paulo'; throws RangeError for an unknown one).
 */
export function dayOf(time: number | Date, timeZone?: string): string {
  const date = typeof time === 'number' ? new Date(time) : time
  if (timeZone === undefined) return localDate(date)
  let format = dayFormats.get(timeZone)
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    dayFormats.set(timeZone, format)
  }
  const parts = Object.fromEntries(
    format.formatToParts(date).map((part) => [part.type, part.value]),
  )
  return `${String(parts['year']).padStart(4, '0')}-${String(parts['month'])}-${String(parts['day'])}`
}

/** The calendar day `days` after `date` ('AAAA-MM-DD'), by the calendar, not by hours. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number)
  const shifted = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + days))
  const pad = (value: number, length = 2) => String(value).padStart(length, '0')
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`
}
