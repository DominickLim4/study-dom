import { describe, expect, it } from 'vitest'
import {
  DECK_ANSWER_RATING,
  answerDeckCard,
  currentDeckCard,
  deckReview,
  startDeckSession,
  summarizeDeckSession,
} from './deck-study'
import type { DeckDetail, IndexedDeckCard } from './indexer/types'
import { newReviewEvent } from './log/events'
import type { ReviewMemory } from './review-format'

function memory(due: string): ReviewMemory {
  return {
    state: 'review',
    due,
    lastReviewAt: '2026-11-20T12:00:00.000Z',
    stability: 3,
    stabilityFast: 3,
    difficulty: 5,
    reps: 2,
    lapses: 0,
    scheduledDays: 3,
    learningStep: 0,
  }
}

function card(id: string, line: number, due: string | null, isDue = false): IndexedDeckCard {
  return {
    id,
    line,
    front: `frente ${id}`,
    back: `verso ${id}`,
    memory: due === null ? null : memory(due),
    due: isDue,
    mastered: false,
    duplicate: false,
  }
}

const DECK: DeckDetail = {
  path: 'flashcards/A/Pacote/deck.md',
  dir: 'flashcards/A/Pacote',
  folder: 'Pacote',
  categories: ['A'],
  title: 'Pacote',
  cards: 5,
  broken: 1,
  due: 3,
  fresh: 1,
  mastered: 0,
  mastery: 0,
  mediaBytes: 0,
  size: 100,
  mtime: 1,
  issues: [],
  // Out of file order on purpose: the session sorts.
  cardList: [
    card('c-b', 10, '2026-12-01T09:00:00.000Z', true),
    card('c-a', 0, '2026-12-02T09:00:00.000Z', true),
    card('c-novo', 20, null),
    card('c-c', 30, '2026-11-28T09:00:00.000Z', true),
    card('c-depois', 40, '2026-12-20T09:00:00.000Z'),
  ],
  brokenCards: [{ line: 50, message: 'front: front is required' }],
}

const ids = (cards: readonly IndexedDeckCard[]) => cards.map((item) => item.id)

describe('startDeckSession', () => {
  it('studies every card in file order', () => {
    const session = startDeckSession(DECK, { mode: 'study' })
    expect(ids(session.cards)).toEqual(['c-a', 'c-b', 'c-novo', 'c-c', 'c-depois'])
    expect(session).toMatchObject({ mode: 'study', order: 'file', deck: 'flashcards/A/Pacote' })
    expect(currentDeckCard(session)?.id).toBe('c-a')
  })

  it('studies every card shuffled, from the random source given', () => {
    const sequence = [0.9, 0.1, 0.5, 0.3]
    let next = 0
    const random = () => sequence[next++ % sequence.length] ?? 0
    const session = startDeckSession(DECK, { mode: 'study', order: 'shuffle', random })
    expect([...ids(session.cards)].sort()).toEqual(['c-a', 'c-b', 'c-c', 'c-depois', 'c-novo'])
    expect(ids(session.cards)).not.toEqual(['c-a', 'c-b', 'c-novo', 'c-c', 'c-depois'])
    next = 0
    expect(ids(startDeckSession(DECK, { mode: 'study', order: 'shuffle', random }).cards)).toEqual(
      ids(session.cards),
    )
    // A random source that returns 1 (out of contract) still gives every card once.
    expect(
      [
        ...ids(startDeckSession(DECK, { mode: 'study', order: 'shuffle', random: () => 1 }).cards),
      ].sort(),
    ).toEqual(['c-a', 'c-b', 'c-c', 'c-depois', 'c-novo'])
  })

  it('reviews only the due cards, most overdue first', () => {
    const session = startDeckSession(DECK, { mode: 'review', order: 'shuffle' })
    expect(ids(session.cards)).toEqual(['c-c', 'c-b', 'c-a'])
    expect(session.order).toBe('file')
  })

  it('has nothing to review when nothing is due', () => {
    const session = startDeckSession(
      { ...DECK, cardList: [card('c-x', 0, null)] },
      { mode: 'review' },
    )
    expect(session.cards).toEqual([])
    expect(currentDeckCard(session)).toBeNull()
    expect(answerDeckCard(session, 'right', new Date())).toBeNull()
    expect(summarizeDeckSession(session)).toMatchObject({ total: 0, done: true })
  })
})

describe('answering', () => {
  it('maps "Acertei" to good (3) and "Errei" to again (1), as review events of the card', () => {
    expect(DECK_ANSWER_RATING).toEqual({ right: 3, wrong: 1 })
    expect(deckReview('c-a', 'right')).toEqual({ item: 'c-a', kind: 'card', rating: 3 })
    expect(deckReview('c-a', 'wrong')).toEqual({ item: 'c-a', kind: 'card', rating: 1 })
    const event = newReviewEvent(
      deckReview('c-a', 'wrong'),
      'mac-a1',
      new Date(Date.UTC(2026, 11, 2)),
    )
    expect(event).toMatchObject({ type: 'review', item: 'c-a', kind: 'card', rating: 1 })
  })

  it('moves through the cards and sums up the session', () => {
    let session = startDeckSession(DECK, { mode: 'review' })
    const answers = ['right', 'wrong', 'right'] as const
    const reviews = []
    for (const [index, answer] of answers.entries()) {
      const step = answerDeckCard(session, answer, new Date(Date.UTC(2026, 11, 2, 12, index)))
      if (step === null) throw new Error('the session ended early')
      reviews.push(step.review)
      session = step.session
    }
    expect(reviews).toEqual([
      { item: 'c-c', kind: 'card', rating: 3 },
      { item: 'c-b', kind: 'card', rating: 1 },
      { item: 'c-a', kind: 'card', rating: 3 },
    ])
    expect(session.results[1]).toEqual({
      id: 'c-b',
      answer: 'wrong',
      at: '2026-12-02T12:01:00.000Z',
    })
    // The card missed comes back once at the end.
    expect(summarizeDeckSession(session).done).toBe(false)
    expect(currentDeckCard(session)?.id).toBe('c-b')
    const last = answerDeckCard(session, 'right', new Date(Date.UTC(2026, 11, 2, 12, 5)))
    if (last === null) throw new Error('the card missed did not come back')
    expect(last.review).toEqual({ item: 'c-b', kind: 'card', rating: 3 })
    session = last.session
    expect(summarizeDeckSession(session)).toEqual({
      total: 3,
      answered: 4,
      right: 2,
      wrong: 1,
      missed: ['c-b'],
      done: true,
    })
    expect(answerDeckCard(session, 'right', new Date())).toBeNull()
  })

  it('puts a card missed back once only', () => {
    let session = startDeckSession({ ...DECK, cardList: [card('c-x', 0, null)] }, { mode: 'study' })
    for (let turn = 0; turn < 2; turn++) {
      const step = answerDeckCard(session, 'wrong', new Date())
      if (step === null) throw new Error('the session ended early')
      session = step.session
    }
    expect(session.requeued).toEqual(['c-x'])
    expect(currentDeckCard(session)).toBeNull()
    expect(summarizeDeckSession(session)).toMatchObject({
      total: 1,
      right: 0,
      wrong: 1,
      done: true,
    })
  })

  it('studies only the cards asked for', () => {
    const session = startDeckSession(DECK, { mode: 'study', only: ['c-b'] })
    expect(session.cards.map((each) => each.id)).toEqual(['c-b'])
  })
})
