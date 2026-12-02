import type { VaultPath } from '@/platform/types'
import type { DeckDetail, IndexedDeckCard } from './indexer/types'
import type { ReviewInput, ReviewRating } from './log/events'

// A study session over one flashcard pack, as plain data the screens hold while it runs. Nothing
// here is stored: every answer is a `review` event of the card (by its id), so a pack's cards are
// reviewed the same way whether they are studied in their pack or in the review queue.

/**
 * study ("Estudar"): every card of the pack, in the chosen order, due or not.
 * review ("Revisar"): only the pack's cards due by the end of today, in the review queue's order
 * (most overdue first).
 */
export type DeckStudyMode = 'study' | 'review'

/** file: as written in deck.md; shuffle: a random order. */
export type DeckStudyOrder = 'file' | 'shuffle'

/** right: "Acertei"; wrong: "Errei". */
export type DeckAnswer = 'right' | 'wrong'

/** The FSRS rating each answer records: right is "good" (3), wrong is "again" (1). */
export const DECK_ANSWER_RATING = { right: 3, wrong: 1 } as const satisfies Record<
  DeckAnswer,
  ReviewRating
>

export interface DeckStudyResult {
  id: string
  answer: DeckAnswer
  /** When the answer was given (ISO). */
  at: string
}

export interface DeckStudySession {
  mode: DeckStudyMode
  order: DeckStudyOrder
  /** The pack's folder. */
  deck: VaultPath
  /** The cards to go through, in order. */
  cards: IndexedDeckCard[]
  /** Index in `cards` of the card shown now; `cards.length` once every card is answered. */
  position: number
  results: DeckStudyResult[]
}

/** A shuffled copy of `items` (Fisher–Yates) drawing from `random`, a function like Math.random. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let index = out.length - 1; index > 0; index--) {
    const other = Math.min(index, Math.floor(random() * (index + 1)))
    const swap = out[index] as T
    out[index] = out[other] as T
    out[other] = swap
  }
  return out
}

/**
 * A new session over `deck` (as the index gives it). In study mode every valid card, in file
 * order or shuffled (`random` defaults to Math.random); in review mode only the due cards, most
 * overdue first, then by id (the order is the queue's, so `order` does not apply). Broken card
 * blocks never enter; a card whose image has a problem does (it shows the problem in its place).
 */
export function startDeckSession(
  deck: DeckDetail,
  options: { mode: DeckStudyMode; order?: DeckStudyOrder; random?: () => number },
): DeckStudySession {
  const order = options.mode === 'review' ? 'file' : (options.order ?? 'file')
  let cards: IndexedDeckCard[]
  if (options.mode === 'review') {
    cards = deck.cardList
      .filter((card) => card.due && card.memory !== null)
      .sort((a, b) => {
        const [da, db] = [a.memory?.due ?? '', b.memory?.due ?? '']
        if (da !== db) return da < db ? -1 : 1
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
      })
  } else {
    const inFile = [...deck.cardList].sort((a, b) => a.line - b.line)
    cards = order === 'shuffle' ? shuffled(inFile, options.random ?? Math.random) : inFile
  }
  return { mode: options.mode, order, deck: deck.dir, cards, position: 0, results: [] }
}

/** The card shown now, or null when the session is over. */
export function currentDeckCard(session: DeckStudySession): IndexedDeckCard | null {
  return session.cards[session.position] ?? null
}

/**
 * Answers the card shown now: the session moves to the next card, and `review` is what to record
 * as the card's `review` event (newReviewEvent, then recordEvent). Null when the session is over.
 */
export function answerDeckCard(
  session: DeckStudySession,
  answer: DeckAnswer,
  at: Date,
): { session: DeckStudySession; review: ReviewInput } | null {
  const card = currentDeckCard(session)
  if (card === null) return null
  return {
    session: {
      ...session,
      position: session.position + 1,
      results: [...session.results, { id: card.id, answer, at: at.toISOString() }],
    },
    review: deckReview(card.id, answer),
  }
}

/** The `review` event input for answering the card `id` (see DECK_ANSWER_RATING). */
export function deckReview(id: string, answer: DeckAnswer): ReviewInput {
  return { item: id, kind: 'card', rating: DECK_ANSWER_RATING[answer] }
}

export interface DeckSessionSummary {
  total: number
  answered: number
  right: number
  wrong: number
  /** The ids answered wrong, in the order they were answered. */
  missed: string[]
  done: boolean
}

export function summarizeDeckSession(session: DeckStudySession): DeckSessionSummary {
  const right = session.results.filter((result) => result.answer === 'right').length
  return {
    total: session.cards.length,
    answered: session.results.length,
    right,
    wrong: session.results.length - right,
    missed: session.results
      .filter((result) => result.answer === 'wrong')
      .map((result) => result.id),
    done: session.position >= session.cards.length,
  }
}
