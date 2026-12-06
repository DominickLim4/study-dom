import { describe, expect, it } from 'vitest'
import type { ReviewItem, ReviewMemory, ReviewQueue } from '@/vault'
import {
  LEARN_AHEAD_MS,
  LOOSE_EVERY,
  continuePractice,
  finish,
  nextDueDay,
  nothingToReview,
  rate,
  reveal,
  skip,
  startSession,
  summary,
  todayCounts,
  withQueue,
  type SessionState,
} from './session'

// The session over a fake queue, as the index would give it after each rating.

const NOW = Date.parse('2026-12-01T12:00:00.000Z')
const iso = (ms: number) => new Date(ms).toISOString()
const MIN = 60_000

function memory(state: ReviewMemory['state'], due: number, lastReviewAt: number): ReviewMemory {
  return {
    state,
    due: iso(due),
    lastReviewAt: iso(lastReviewAt),
    stability: 1,
    stabilityFast: 1,
    difficulty: 5,
    reps: 1,
    lapses: 0,
    scheduledDays: 0,
    learningStep: 0,
  }
}

function card(id: string, mem: ReviewMemory | null = null): ReviewItem {
  return {
    key: `card:${id}`,
    kind: 'card',
    id,
    memory: mem,
    preview: [1, 2, 3, 4].map((rating) => ({
      rating: rating as 1 | 2 | 3 | 4,
      due: iso(NOW + rating * MIN),
      interval: rating * MIN,
    })),
    card: {
      front: `frente ${id}`,
      back: `verso ${id}`,
      sources: [{ path: 'notes/a.md', title: 'a', line: 0, front: '', back: '' }],
    },
  }
}

function problem(id: string): ReviewItem {
  return {
    key: `problem:${id}`,
    kind: 'problem',
    id,
    memory: memory('review', NOW - 86_400_000, NOW - 10 * 86_400_000),
    preview: [],
    problem: { path: `problems/${id}/problem.md`, dir: `problems/${id}`, title: id, paths: [] },
  }
}

function queue(due: ReviewItem[], fresh: ReviewItem[] = [], done = 0): ReviewQueue {
  return {
    now: iso(NOW),
    today: '2026-12-01',
    due,
    fresh,
    counts: {
      due: due.length,
      fresh: fresh.length,
      unseen: fresh.length,
      startedToday: 0,
      doneToday: done,
    },
    forecast: [
      { date: '2026-12-01', due: due.length },
      { date: '2026-12-02', due: 0 },
      { date: '2026-12-03', due: 4 },
    ],
    duplicates: [],
    broken: [],
    skipped: [],
  }
}

function rated(state: SessionState, rating: 1 | 2 | 3 | 4, at: number): SessionState {
  return rate(reveal(state), rating, iso(at), at)
}

describe('a review session', () => {
  it('shows due items first, then new cards, front before back', () => {
    const due = card('d', memory('review', NOW - 1000, NOW - 86_400_000))
    let state = startSession(queue([due], [card('n1'), card('n2')]), NOW)
    expect(state.phase).toBe('front')
    expect(state.current?.id).toBe('d')
    // Ratings mean nothing before the back is shown.
    expect(rate(state, 3, iso(NOW), NOW)).toBe(state)
    state = reveal(state)
    expect(state.phase).toBe('back')
    state = rate(state, 3, iso(NOW), NOW)
    expect(state.current?.id).toBe('n1')
    expect(state.reviewed).toBe(1)
    expect(state.byRating[3]).toBe(1)
  })

  it('brings a card rated "de novo" back once the queue shows it, before one due later', () => {
    const t1 = NOW + 1000
    const t2 = NOW + 2000
    let state = startSession(queue([], [card('a'), card('b')]), NOW)
    state = rated(state, 3, t1) // a: bom → learning, 10 min
    expect(state.current?.id).toBe('b')
    state = rated(state, 1, t2) // b: de novo → learning, 1 min
    expect(state.phase).toBe('loading')
    expect(state.current).toBeNull()

    // The index has the first rating only: wait, do not guess the order.
    const half = queue([card('a', memory('learning', t1 + 10 * MIN, t1))], [card('b')])
    state = withQueue(state, half, t2 + 100)
    expect(state.phase).toBe('loading')

    // Both ratings show: "de novo" comes back first, ahead of its one-minute step.
    const both = queue([
      card('a', memory('learning', t1 + 10 * MIN, t1)),
      card('b', memory('learning', t2 + MIN, t2)),
    ])
    state = withQueue(state, both, t2 + 200)
    expect(state.phase).toBe('front')
    expect(state.current?.id).toBe('b')
    expect(state.reviewed).toBe(2)
    expect(state.byRating).toEqual({ 1: 1, 2: 0, 3: 1, 4: 0 })
  })

  it('ends when only learning steps further away than the look-ahead remain', () => {
    const t1 = NOW + 1000
    let state = startSession(queue([], [card('a')]), NOW)
    state = rated(state, 3, t1)
    const later = queue([card('a', memory('learning', t1 + LEARN_AHEAD_MS + MIN, t1))])
    state = withQueue(state, later, t1 + 100)
    expect(state.phase).toBe('done')
    const done = summary(state, t1 + 5000)
    expect(done).toMatchObject({ reviewed: 1, remaining: 1, problemsDone: 0 })
    expect(done.durationMs).toBe(t1 + 100 - NOW)
  })

  it('gives up waiting when told the queue will not catch up', () => {
    let state = startSession(queue([], [card('a')]), NOW)
    state = rated(state, 4, NOW + 10)
    const stale = queue([], [card('a')])
    expect(withQueue(state, stale, NOW + 20).phase).toBe('loading')
    expect(withQueue(state, stale, NOW + 20, { final: true }).phase).toBe('done')
  })

  it('keeps showing a card reviewed in another tab, marked as gone', () => {
    let state = startSession(queue([], [card('a'), card('b')]), NOW)
    state = reveal(state)
    state = withQueue(state, queue([], [card('b')]), NOW + 10)
    expect(state.phase).toBe('back')
    expect(state.current?.id).toBe('a')
    expect(state.currentGone).toBe(true)
    // Rated anyway, the next one comes from the queue as it is now.
    state = rate(state, 3, iso(NOW + 20), NOW + 20)
    expect(state.current?.id).toBe('b')
    expect(state.currentGone).toBe(false)
  })

  it('does not bring back an item another tab reviewed', () => {
    let state = startSession(queue([], [card('a'), card('b'), card('c')]), NOW)
    // Another tab took b and c: the next reading has neither.
    state = withQueue(state, queue([], [card('a')]), NOW + 10)
    state = rated(state, 4, NOW + 20)
    expect(state.phase).toBe('loading')
    state = withQueue(state, queue([]), NOW + 30)
    expect(state.phase).toBe('done')
  })

  it('shows a problem to redo, leaves it when its attempt is concluded, and can put it aside', () => {
    let state = startSession(queue([problem('p'), problem('q')], [card('a')]), NOW)
    expect(state.phase).toBe('problem')
    expect(state.current?.id).toBe('p')
    // Space does not turn a problem over; ratings do nothing.
    expect(reveal(state)).toBe(state)
    // The attempt was concluded in the workspace: the queue no longer has it.
    state = withQueue(state, queue([problem('q')], [card('a')]), NOW + 60_000)
    expect(state.current?.id).toBe('q')
    expect(state.problemsDone).toBe(1)
    state = skip(state, NOW + 61_000)
    expect(state.current?.id).toBe('a')
    expect(state.skipped).toEqual(['problem:q'])
    // A reading that still has q does not bring it back in this session.
    state = withQueue(state, queue([problem('q')], [card('a')]), NOW + 62_000)
    expect(state.current?.id).toBe('a')
    state = rated(state, 3, NOW + 63_000)
    state = withQueue(state, queue([problem('q')]), NOW + 64_000)
    expect(state.phase).toBe('done')
    expect(summary(state, NOW + 70_000)).toMatchObject({
      reviewed: 1,
      problemsDone: 1,
      remaining: 1,
    })
    expect(skip(state, NOW)).toBe(state)
  })

  it('finishes on request, and a finished session ignores readings and keys', () => {
    let state = startSession(queue([], [card('a')]), NOW)
    state = finish(state, NOW + 500)
    expect(state.phase).toBe('done')
    expect(finish(state, NOW + 900)).toBe(state)
    expect(withQueue(state, queue([], [card('b')]), NOW + 1000).phase).toBe('done')
    expect(summary(state, NOW + 2000).durationMs).toBe(500)
  })

  it('starts done when there is nothing to review', () => {
    const empty = queue([])
    expect(startSession(empty, NOW).phase).toBe('done')
    expect(nothingToReview(empty, NOW)).toBe(true)
    expect(nothingToReview(queue([], [card('a')]), NOW)).toBe(false)
  })

  it('counts what there is today and finds the next day with something due', () => {
    const q = queue([card('d', memory('review', NOW, NOW - 1))], [card('a')], 5)
    expect(todayCounts(q)).toEqual({ due: 1, fresh: 1, done: 5 })
    expect(nextDueDay(q)).toEqual({ date: '2026-12-03', due: 4 })
    expect(nextDueDay({ ...q, forecast: [] })).toBeNull()
  })
})

describe('loose practice in a mixed session', () => {
  const loose = (id: string) => ({ key: `quiz:${id}`, lesson: `Aula ${id}`, course: 'Curso' })

  it('shows one activity after every few items, never rated, and counts it', () => {
    const cards = ['a', 'b', 'c', 'd'].map((id) => card(id))
    let state = startSession(queue([], cards), NOW, [loose('q1'), loose('q2')])
    expect(state.current?.id).toBe('a')
    for (let shown = 1; shown < LOOSE_EVERY; shown++) state = rated(state, 3, NOW + shown)
    expect(state.phase).toBe('front')
    state = rated(state, 3, NOW + LOOSE_EVERY)
    expect(state.phase).toBe('practice')
    expect(state.current).toBeNull()
    expect(state.loose?.key).toBe('quiz:q1')
    // An activity is never rated: the rating keys do nothing.
    expect(rate(reveal(state), 3, iso(NOW + 10), NOW + 10)).toBe(state)
    state = continuePractice(state, NOW + 20)
    expect(state.practiced).toBe(1)
    expect(state.loose).toBeNull()
    expect(state.current?.id).toBe('d')
    expect(state.reviewed).toBe(LOOSE_EVERY)
  })

  it('shows the activities left once the queue has nothing ready, then ends', () => {
    let state = startSession(queue([], [card('a')]), NOW, [loose('q1'), loose('q2')])
    state = rated(state, 3, NOW + 1)
    // The rating is not in the queue yet: the session waits for it, as before.
    expect(state.phase).toBe('loading')
    const after = queue([card('a', memory('review', NOW + 3 * 86_400_000, NOW + 1))])
    state = withQueue(state, { ...after, due: [] }, NOW + 2, { final: true })
    expect(state.phase).toBe('practice')
    expect(state.loose?.key).toBe('quiz:q1')
    state = continuePractice(state, NOW + 3)
    expect(state.loose?.key).toBe('quiz:q2')
    state = continuePractice(state, NOW + 4)
    expect(state.phase).toBe('done')
    expect(summary(state, NOW + 5).practiced).toBe(2)
  })

  it('can start with activities alone when nothing is due', () => {
    const state = startSession(queue([]), NOW, [loose('q1')])
    expect(state.phase).toBe('practice')
    expect(finish(state, NOW + 1).phase).toBe('done')
  })

  it('remembers the item that left last, for the next mix', () => {
    let state = startSession(queue([], [card('a'), card('b')]), NOW)
    expect(state.last).toBeNull()
    state = rated(state, 3, NOW + 1)
    expect(state.last?.id).toBe('a')
    expect(state.current?.id).toBe('b')
  })

  it('leaves a session without activities as it was', () => {
    const state = startSession(queue([], [card('a')]), NOW)
    expect(state.practice).toEqual([])
    expect(continuePractice(state, NOW)).toBe(state)
  })
})
