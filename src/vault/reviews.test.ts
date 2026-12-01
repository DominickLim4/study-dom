import { beforeAll, describe, expect, it } from 'vitest'
import {
  InvalidEventError,
  newActivityEvent,
  newAttemptEvent,
  newReviewEvent,
  type LogEvent,
  type ReviewRating,
} from './log/events'
import { mergeEvents, parseLog } from './log/log'
import { addDays, dayOf, reviewKey, type CardSource } from './review-format'
import {
  buildReviewQueue,
  createReviewScheduler,
  reduceReviews,
  type ReviewCatalog,
  type ReviewScheduler,
  type ReviewSources,
} from './reviews'
import { seededRandom } from './testing/random'

let scheduler: ReviewScheduler
beforeAll(async () => {
  scheduler = await createReviewScheduler()
})

const T0 = Date.UTC(2026, 11, 1, 10, 0)
const at = (minutes: number) => new Date(T0 + minutes * 60_000)

function review(item: string, rating: ReviewRating, minutes: number, device = 'mac-a1') {
  return newReviewEvent({ item, kind: 'card', rating }, device, at(minutes))
}

function attempt(
  problem: string,
  passed: number,
  total: number,
  minutes: number,
  rating?: 'hard' | 'ok' | 'easy',
) {
  return newAttemptEvent(
    {
      problem,
      solution: 's.py',
      lang: 'py',
      passed,
      total,
      durationMs: 1,
      ...(rating === undefined ? {} : { rating }),
    },
    'mac-a1',
    at(minutes),
  )
}

const catalog = (cards: string[], problems: string[] = []): ReviewCatalog => ({
  cards: new Set(cards),
  problems: new Set(problems),
})

function reduce(lists: LogEvent[][], known: ReviewCatalog) {
  return reduceReviews(mergeEvents(lists).events, known, scheduler)
}

describe('newReviewEvent', () => {
  it('writes reviews the log reads back, and refuses bad ratings', () => {
    const event = review('c-1', 3, 0)
    expect(event).toMatchObject({ v: 1, type: 'review', item: 'c-1', kind: 'card', rating: 3 })
    expect(() =>
      newReviewEvent({ item: 'c-1', kind: 'card', rating: 5 as ReviewRating }, 'mac-a1'),
    ).toThrow(InvalidEventError)
    expect(() => newReviewEvent({ item: '', kind: 'card', rating: 1 }, 'mac-a1')).toThrow(
      InvalidEventError,
    )
    // A line with a rating out of range is skipped by the log reader and reported, never applied.
    const bad = { ...event, id: '01JE5Z1AXRQ2N4V6B8D0F2H4K9', rating: 0 }
    const parsed = parseLog(
      new TextEncoder().encode(`${JSON.stringify(event)}\n${JSON.stringify(bad)}\n`),
      'x.jsonl',
    )
    expect(parsed.events).toEqual([event])
    expect(parsed.skipped).toEqual([{ path: 'x.jsonl', line: 2, reason: 'shape' }])
  })
})

describe('reduceReviews (R1)', () => {
  it('gives the same states for the same events in any order and with duplicates', () => {
    const random = seededRandom(7)
    const events: LogEvent[] = []
    for (let index = 0; index < 60; index++) {
      const item = `c-${String(Math.floor(random() * 5))}`
      const device = random() < 0.5 ? 'mac-a1' : 'win-b2'
      events.push(
        review(
          item,
          (1 + Math.floor(random() * 4)) as ReviewRating,
          Math.floor(random() * 20_000),
          device,
        ),
      )
    }
    events.push(attempt('P1', 2, 2, 50), attempt('P1', 0, 2, 3000, 'easy'))
    const known = catalog(['c-0', 'c-1', 'c-2', 'c-3', 'c-4'], ['P1'])
    const expected = reduce([events], known)
    for (let round = 0; round < 10; round++) {
      const shuffled = [...events].sort(() => random() - 0.5)
      const half = Math.floor(shuffled.length / 2)
      const copies = [shuffled.slice(0, half), shuffled.slice(half), shuffled.slice(0, 10)]
      expect(reduce(copies, known)).toEqual(expected)
    }
    expect(expected.memory.size).toBe(6)
    expect(expected.applied).toHaveLength(62)
  })

  it('orders reviews at the same instant by event id', () => {
    const a = { ...review('c-1', 1, 5), id: '01JE5Z1AXRQ2N4V6B8D0F2H4KA' }
    const b = { ...review('c-1', 4, 5), id: '01JE5Z1AXRQ2N4V6B8D0F2H4KB' }
    const known = catalog(['c-1'])
    const one = reduce([[b, a]], known)
    expect(reduce([[a], [b]], known)).toEqual(one)
    // Again then Easy, by id: the state of easy applied to a card in learning.
    const manual = scheduler.review(
      'card:c-1',
      scheduler.review('card:c-1', null, 1, at(5)),
      4,
      at(5),
    )
    expect(one.memory.get('card:c-1')).toEqual(manual)
  })

  it('skips the events of items not in the vault and restores their history when they return', () => {
    const events = [
      review('c-1', 3, 0),
      review('gone', 3, 1),
      review('c-1', 3, 10_000),
      review('gone', 1, 20_000),
    ]
    const without = reduce([events], catalog(['c-1']))
    expect(without.memory.has('card:gone')).toBe(false)
    expect(without.skipped.map((skip) => [skip.key, skip.reason])).toEqual([
      ['card:gone', 'unknown'],
      ['card:gone', 'unknown'],
    ])
    expect(without.firstCardReview.get('gone')).toBe(at(1).toISOString())
    const back = reduce([events], catalog(['c-1', 'gone']))
    expect(back.memory.get('card:gone')).toMatchObject({ reps: 2, lapses: 1 })
    expect(back.skipped).toEqual([])
  })

  it('schedules a problem from its first solved attempt, with attempts and reviews', () => {
    const events = [
      attempt('P1', 0, 3, 0),
      newReviewEvent({ item: 'P1', kind: 'problem', rating: 3 }, 'mac-a1', at(1)),
      attempt('P1', 3, 3, 10, 'easy'),
      attempt('P1', 1, 3, 30_000),
      newReviewEvent({ item: 'P1', kind: 'problem', rating: 3 }, 'mac-a1', at(40_000)),
      attempt('P2', 0, 0, 5),
      attempt('NONE', 1, 1, 6),
      newActivityEvent({ activity: 'q-1', kind: 'quiz', correct: true }, 'mac-a1', at(7)),
    ]
    const ledger = reduce([events], catalog([], ['P1', 'P2']))
    expect(ledger.skipped.map((skip) => [skip.key, skip.reason])).toEqual([
      ['problem:P1', 'not-scheduled'],
      ['problem:NONE', 'unknown'],
    ])
    expect(ledger.memory.has('problem:P2')).toBe(false)
    const easy = scheduler.review('problem:P1', null, 4, at(10))
    const failed = scheduler.review('problem:P1', easy, 1, at(30_000))
    expect(ledger.memory.get('problem:P1')).toEqual(
      scheduler.review('problem:P1', failed, 3, at(40_000)),
    )
    expect(ledger.applied.map((entry) => entry.at)).toEqual(
      [at(10), at(30_000), at(40_000)].map((d) => d.toISOString()),
    )
    const plain = reduce(
      [[attempt('P1', 2, 2, 0), attempt('P1', 2, 2, 9000, 'hard')]],
      catalog([], ['P1']),
    )
    expect(plain.memory.get('problem:P1')).toEqual(
      scheduler.review('problem:P1', scheduler.review('problem:P1', null, 3, at(0)), 2, at(9000)),
    )
  })

  it('reports reviews the scheduler refuses (out of order input)', () => {
    const ledger = reduceReviews(
      [review('c-1', 3, 100), review('c-1', 3, 0)],
      catalog(['c-1']),
      scheduler,
    )
    expect(ledger.skipped.map((skip) => skip.reason)).toEqual(['rejected'])
    expect(() => reduceReviews([], catalog([]), { ...scheduler })).toThrow(TypeError)
  })
})

describe('the scheduler', () => {
  it('previews the four ratings, later for better ones, and reads its memory back exactly', () => {
    const memory = scheduler.review('card:c-1', null, 3, at(0))
    const preview = scheduler.preview('card:c-1', memory, new Date(memory.due))
    expect(preview.map((item) => item.rating)).toEqual([1, 2, 3, 4])
    const intervals = preview.map((item) => item.interval)
    expect([...intervals].sort((a, b) => a - b)).toEqual(intervals)
    expect(intervals[0]).toBeGreaterThan(0)
    const fresh = scheduler.preview('card:c-2', null, at(0))
    expect(fresh[0]).toMatchObject({ rating: 1, interval: 60_000 })
    expect(JSON.parse(JSON.stringify(memory))).toEqual(memory)
  })

  it('previews a card reviewed on a device whose clock runs ahead without failing', () => {
    const memory = scheduler.review('card:c-1', null, 3, at(60))
    const preview = scheduler.preview('card:c-1', memory, at(0))
    expect(preview.map((item) => item.rating)).toEqual([1, 2, 3, 4])
    expect(preview[0]?.interval).toBeGreaterThan(60 * 60_000)
  })

  it('takes a desired retention: a lower one spaces reviews further', async () => {
    const relaxed = await createReviewScheduler({ desiredRetention: 0.8 })
    expect(relaxed.desiredRetention).toBe(0.8)
    expect(scheduler.desiredRetention).toBe(0.9)
    const strict = scheduler.preview('card:x', null, at(0))[2]?.interval ?? 0
    expect(relaxed.preview('card:x', null, at(0))[2]?.interval ?? 0).toBeGreaterThan(strict)
  })
})

describe('buildReviewQueue', () => {
  const source = (path: string, line: number, front = 'F'): CardSource => ({
    path,
    title: path.replace(/^.*\//u, '').replace(/\.md$/u, ''),
    line,
    front,
    back: 'B',
  })

  function sources(ids: string[], extra: Partial<ReviewSources> = {}): ReviewSources {
    return {
      cards: new Map(
        ids.map((id, index) => [id, [source(`notes/n${String(index % 3)}.md`, index)]]),
      ),
      problems: new Map(),
      broken: [],
      ...extra,
    }
  }

  it('lists due items most overdue first, new cards up to the day limit, and a forecast', () => {
    const ids = Array.from({ length: 30 }, (_, index) => `c-${String(index).padStart(2, '0')}`)
    const events = [
      review('c-00', 3, 0),
      review('c-01', 1, 10),
      review('c-02', 3, -3 * 24 * 60),
      review('c-03', 4, 0, 'win-b2'),
    ]
    const ledger = reduce([events], catalog(ids))
    const now = at(60)
    const queue = buildReviewQueue(ledger, sources(ids), now, scheduler, {
      timeZone: 'UTC',
      newPerDay: 5,
    })
    expect(queue.today).toBe('2026-12-01')
    expect(queue.due.map((item) => item.id)).toEqual(['c-01'])
    expect(queue.due[0]?.memory?.state).toBe('learning')
    expect(queue.due[0]?.preview).toHaveLength(4)
    // Three cards were started today (one on another device), one of them before today.
    expect(queue.counts).toEqual({ due: 1, fresh: 2, unseen: 26, startedToday: 3, doneToday: 3 })
    expect(queue.fresh.map((item) => item.id)).toEqual(['c-06', 'c-09'])
    expect(queue.fresh[0]).toMatchObject({ memory: null, card: { front: 'F', back: 'B' } })
    expect(queue.forecast).toHaveLength(30)
    expect(queue.forecast[0]).toEqual({ date: '2026-12-01', due: 1 })
    expect(queue.forecast.at(-1)?.date).toBe('2026-12-30')
    const total = queue.forecast.reduce((sum, day) => sum + day.due, 0)
    const later = [...ledger.memory.values()].filter(
      (memory) => dayOf(new Date(memory.due), 'UTC') <= '2026-12-30',
    )
    expect(total).toBe(later.length)
    expect(
      buildReviewQueue(ledger, sources(ids), now, scheduler, { timeZone: 'UTC', newPerDay: 2 })
        .fresh,
    ).toEqual([])
  })

  it('counts days in the local calendar of the given time zone, around midnight (R3)', () => {
    // Rated "again" at 02:29 UTC: due at 02:30 UTC on 2 December.
    const ledger = reduce([[review('c-1', 1, 16 * 60 + 29)]], catalog(['c-1']))
    expect(ledger.memory.get('card:c-1')?.due).toBe('2026-12-02T02:30:00.000Z')
    const dueOn = (now: Date, timeZone: string) =>
      buildReviewQueue(ledger, sources(['c-1']), now, scheduler, { timeZone }).due.length
    // São Paulo (UTC-3): due 23:30 on 1 December, so due on the 1st from the morning on.
    expect(dueOn(new Date('2026-12-01T12:00:00Z'), 'America/Sao_Paulo')).toBe(1)
    expect(dueOn(new Date('2026-12-01T02:59:59Z'), 'America/Sao_Paulo')).toBe(0)
    // Tokyo (UTC+9): due 11:30 on 2 December; not on the 1st, due one second after midnight.
    expect(dueOn(new Date('2026-12-01T14:59:59Z'), 'Asia/Tokyo')).toBe(0)
    expect(dueOn(new Date('2026-12-01T15:00:00Z'), 'Asia/Tokyo')).toBe(1)
    // Lisbon (UTC+0 in winter) and Kolkata (UTC+5:30).
    expect(dueOn(new Date('2026-12-01T23:59:59Z'), 'Europe/Lisbon')).toBe(0)
    expect(dueOn(new Date('2026-12-02T00:00:00Z'), 'Europe/Lisbon')).toBe(1)
    expect(dueOn(new Date('2026-12-01T18:29:59Z'), 'Asia/Kolkata')).toBe(0)
    expect(dueOn(new Date('2026-12-01T18:30:00Z'), 'Asia/Kolkata')).toBe(1)
    // The day a card was started is the local one too.
    const started = reduce([[review('c-2', 3, 13 * 60 + 30)]], catalog(['c-2'])) // 23:30 UTC on the 1st
    const count = (now: string, timeZone: string) =>
      buildReviewQueue(started, sources(['c-2']), new Date(now), scheduler, { timeZone }).counts
        .startedToday
    expect(count('2026-12-01T23:45:00Z', 'Europe/Lisbon')).toBe(1)
    expect(count('2026-12-02T00:15:00Z', 'Europe/Lisbon')).toBe(0)
    expect(count('2026-12-02T00:15:00Z', 'America/Sao_Paulo')).toBe(1)
  })

  it('names the sources of a card in several notes, broken blocks and problems', () => {
    const cards = new Map([
      ['c-1', [source('a.md', 3, 'primeira'), source('b/c.md', 0, 'cópia')]],
      ['c-2', [source('a.md', 9)]],
    ])
    const problems = new Map([
      [
        'P1',
        {
          path: 'problems/x/problem.md',
          dir: 'problems/x',
          title: 'X',
          paths: ['problems/x/problem.md'],
        },
      ],
    ])
    const broken = [{ path: 'a.md', title: 'a', line: 12, message: 'front is required' }]
    const ledger = reduce(
      [[review('c-1', 3, -9000), attempt('P1', 1, 1, -9000)]],
      catalog(['c-1', 'c-2'], ['P1']),
    )
    const queue = buildReviewQueue(ledger, { cards, problems, broken }, at(0), scheduler, {
      timeZone: 'UTC',
    })
    expect(queue.duplicates).toEqual([
      {
        id: 'c-1',
        sources: [
          { path: 'a.md', title: 'a', line: 3 },
          { path: 'b/c.md', title: 'c', line: 0 },
        ],
      },
    ])
    expect(queue.broken).toEqual(broken)
    expect(queue.due.map((item) => item.key)).toEqual(['card:c-1', 'problem:P1'])
    expect(queue.due[0]?.card).toMatchObject({
      front: 'primeira',
      sources: [{ path: 'a.md' }, { path: 'b/c.md' }],
    })
    expect(queue.due[1]?.problem).toMatchObject({ title: 'X' })
    expect(queue.fresh.map((item) => item.key)).toEqual(['card:c-2'])
    expect(reviewKey('problem', 'P1')).toBe('problem:P1')
  })

  it('uses the local zone when none is given', () => {
    const queue = buildReviewQueue(reduce([[]], catalog([])), sources([]), at(0), scheduler)
    expect(queue.today).toBe(dayOf(at(0)))
    expect(queue.forecast.map((day) => day.date)).toEqual(
      Array.from({ length: 30 }, (_, index) => addDays(queue.today, index)),
    )
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
  })
})
