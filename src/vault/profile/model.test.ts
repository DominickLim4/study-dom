import { ulid } from 'ulid'
import { describe, expect, it } from 'vitest'
import { studyStreak } from '@/vault/activity-summary'
import { LOG_VERSION, checkEvent, type LogEvent } from '@/vault/log/events'
import { mergeEvents } from '@/vault/log/log'
import { BADGES } from './badges'
import { buildProfileModel, NO_FACTS, type ProfileFacts } from './model'
import { POINTS_RULES_V1, levelOf, levelThreshold } from './points'
import { profileSummary } from './summary'

const DEVICE = 'mac-a1'
const MIN = 60_000

/** An event of `type` at `at`, with a fresh id unless one is given. */
function event(type: string, at: string, fields: object, id?: string, device = DEVICE): LogEvent {
  return checkEvent({
    v: LOG_VERSION,
    id: id ?? ulid(Date.parse(at)),
    at,
    device,
    type,
    ...fields,
  })
}

const focus = (at: string, minutes: number, id?: string) =>
  event(
    'focus',
    at,
    {
      startedAt: new Date(Date.parse(at) - minutes * MIN).toISOString(),
      durationMs: minutes * MIN,
    },
    id,
  )
const review = (at: string, item = 'c1', id?: string) =>
  event('review', at, { item, kind: 'card', rating: 3 }, id)
const attempt = (at: string, problem: string, passed: number, total = 2) =>
  event('attempt', at, { problem, solution: 's.py', lang: 'py', passed, total, durationMs: 5 })
const activity = (at: string, id: string, correct: boolean) =>
  event('activity', at, { activity: id, lesson: 'L1', kind: 'quiz', correct })
const lessonDone = (at: string, lesson: string) =>
  event('lesson-done', at, { lesson, course: 'C1' })
const studied = (at: string, note: string) => event('studied', at, { note })

const facts = (partial: Partial<ProfileFacts>): ProfileFacts => ({ ...NO_FACTS, ...partial })
const NOW = new Date('2026-12-10T12:00:00Z')

describe('points', () => {
  it('follows rules v1 for each kind of event', () => {
    const model = buildProfileModel(
      mergeEvents([
        [
          focus('2026-12-01T10:00:00.000Z', 25),
          focus('2026-12-01T16:00:00.000Z', 240),
          review('2026-12-01T11:00:00.000Z'),
          attempt('2026-12-01T12:00:00.000Z', 'P-hard', 1),
          attempt('2026-12-01T12:10:00.000Z', 'P-hard', 2),
          attempt('2026-12-01T12:20:00.000Z', 'P-hard', 2),
          attempt('2026-12-01T12:30:00.000Z', 'P-gone', 2),
          activity('2026-12-01T13:00:00.000Z', 'A1', false),
          activity('2026-12-01T13:01:00.000Z', 'A1', true),
          activity('2026-12-01T13:02:00.000Z', 'A1', true),
          studied('2026-12-01T14:00:00.000Z', 'N1'),
          studied('2026-12-02T14:00:00.000Z', 'N1'),
        ],
      ]).events,
      facts({ problems: [{ id: 'P-hard', difficulty: 'hard' }] }),
      'UTC',
    )
    const earned = model.items.map((item) => item.points)
    // In time order: focus 25, review, attempt, attempt + first solve (hard), attempt, attempt +
    // first solve of an unknown problem, wrong answer, first right answer, right again, studied
    // note, studied again, focus capped.
    expect(earned).toEqual([25, 2, 3, 3 + 40, 3, 3 + 10, 0, 3, 0, 5, 120, 0])
    expect(model.pointsByRule).toEqual({
      focus: 145,
      review: 2,
      attempt: 12,
      solved: 50,
      activity: 3,
      lesson: 0,
      course: 0,
      studied: 5,
      post: 0,
    })
    expect(model.totals.points).toBe(217)
    expect(model.totals.solvedByDifficulty).toEqual({ easy: 0, medium: 0, hard: 1, unknown: 1 })
  })

  it('awards a lesson once and a course when the last lesson of its outline is first done', () => {
    const courses = [
      { key: 'C1', lessons: ['L1', 'L2'] },
      { key: 'courses/Sem id/course.md', lessons: ['L1', null] },
      { key: 'C-vazio', lessons: [] },
    ]
    const model = buildProfileModel(
      mergeEvents([
        [
          lessonDone('2026-12-01T10:00:00.000Z', 'L1'),
          lessonDone('2026-12-01T11:00:00.000Z', 'L1'),
          lessonDone('2026-12-02T10:00:00.000Z', 'L2'),
          lessonDone('2026-12-03T10:00:00.000Z', 'L2'),
        ],
      ]).events,
      facts({ courses }),
      'UTC',
    )
    expect(model.items.map((item) => item.awards)).toEqual([
      [{ rule: 'lesson', points: POINTS_RULES_V1.lesson }],
      [],
      [
        { rule: 'lesson', points: POINTS_RULES_V1.lesson },
        { rule: 'course', points: POINTS_RULES_V1.course },
      ],
      [],
    ])
    expect(model.totals).toMatchObject({ lessonsDone: 2, coursesDone: 1 })
    const done = model.items[2]?.detail
    expect(done).toMatchObject({ kind: 'lesson-done', completed: ['C1'] })
  })

  it('counts an event once however many times it appears, in any order', () => {
    const one = review('2026-12-01T11:00:00.000Z', 'c1', '01JE5Z1AXRQ2N4V6B8D0F2H4A1')
    const copy = { ...one, device: 'win-b2' } as LogEvent
    const other = focus('2026-12-01T09:00:00.000Z', 30, '01JE5Z1AXRQ2N4V6B8D0F2H4A2')
    const solved = attempt('2026-12-01T12:00:00.000Z', 'P1', 2)
    const model = buildProfileModel([solved, one, copy, other, one, solved], NO_FACTS, 'UTC')
    expect(model.items.map((item) => item.id)).toEqual([other.id, one.id, solved.id])
    expect(model.totals).toMatchObject({ reviews: 1, problemsSolved: 1, points: 30 + 2 + 3 + 10 })
  })

  it('does not depend on the time zone', () => {
    const events = mergeEvents([
      [
        focus('2026-12-01T23:30:00.000Z', 50),
        attempt('2026-12-02T00:10:00.000Z', 'P1', 2),
        review('2026-12-02T02:00:00.000Z'),
      ],
    ]).events
    const points = ['UTC', 'America/Sao_Paulo', 'Pacific/Kiritimati'].map(
      (zone) => buildProfileModel(events, NO_FACTS, zone).totals.points,
    )
    expect(new Set(points).size).toBe(1)
  })

  it('counts reviews of pack cards, packs with a known creation time, and published posts', () => {
    const packId = ulid(Date.parse('2026-11-20T10:00:00Z'))
    const model = buildProfileModel(
      mergeEvents([
        [
          review('2026-12-01T11:00:00.000Z', 'pack-card'),
          review('2026-12-01T11:05:00.000Z', 'note-card'),
        ],
      ]).events,
      facts({
        deckCards: ['pack-card'],
        decks: [
          { dir: 'flashcards/Python', title: 'Python', id: packId },
          { dir: 'flashcards/Cópia', title: 'Cópia', id: packId },
          { dir: 'flashcards/Velho', title: 'Velho', id: 'sem-ulid' },
          { dir: 'flashcards/Nada', title: 'Nada' },
        ],
        posts: [
          {
            path: 'blog/Um.md',
            title: 'Um',
            date: '2026-11-25',
            created: '2026-11-25T21:00:00.000Z',
          },
          { path: 'blog/Dois.md', title: 'Dois', date: '2026-11-30' },
        ],
      }),
      'America/Sao_Paulo',
    )
    expect(model.totals).toMatchObject({
      reviews: 2,
      packReviews: 1,
      packsCreated: 1,
      packs: 4,
      postsPublished: 2,
    })
    expect(model.pointsByRule.post).toBe(2 * POINTS_RULES_V1.post)
    const dated = model.items.filter((item) => item.detail.kind !== 'review')
    expect(dated.map((item) => [item.id, item.at])).toEqual([
      [`deck:${packId}`, '2026-11-20T10:00:00.000Z'],
      // Created on its date (18:00 in São Paulo): that moment.
      ['post:blog/Um.md', '2026-11-25T21:00:00.000Z'],
      // No creation time: noon of its date, local.
      ['post:blog/Dois.md', '2026-11-30T15:00:00.000Z'],
    ])
    // Packs and posts are not study: they do not make a streak.
    expect(model.totals.studyDays).toBe(1)
  })
})

describe('levels', () => {
  it('follow 50·L·(L−1) points', () => {
    expect([1, 2, 3, 4, 5, 10, 20].map(levelThreshold)).toEqual([
      0, 100, 300, 600, 1000, 4500, 19000,
    ])
    expect(levelOf(0)).toMatchObject({ level: 1, floor: 0, next: 100, progress: 0 })
    expect(levelOf(99).level).toBe(1)
    expect(levelOf(100)).toMatchObject({ level: 2, into: 0, span: 200 })
    expect(levelOf(450)).toMatchObject({ level: 3, into: 150, span: 300, progress: 0.5 })
    expect(levelOf(-5).level).toBe(1)
    for (let level = 1; level < 300; level++) {
      expect(levelOf(levelThreshold(level)).level).toBe(level)
      expect(levelOf(levelThreshold(level + 1) - 1).level).toBe(level)
    }
  })

  it('says when the current level was reached', () => {
    const events = mergeEvents([
      [focus('2026-12-01T10:00:00.000Z', 60), focus('2026-12-01T12:00:00.000Z', 60)],
    ]).events
    const model = buildProfileModel(events, NO_FACTS, 'UTC')
    expect(levelOf(model.totals.points).level).toBe(2)
    expect(model.levelReachedAt).toBe('2026-12-01T12:00:00.000Z')
    expect(buildProfileModel([], NO_FACTS, 'UTC').levelReachedAt).toBeNull()
  })
})

describe('badges', () => {
  const badge = (model: ReturnType<typeof buildProfileModel>, id: string) =>
    profileSummary(model, NOW).badges.find((state) => state.id === id)

  it('is a catalog of 12 to 20 badges with distinct ids and ascending tiers', () => {
    expect(BADGES.length).toBeGreaterThanOrEqual(12)
    expect(BADGES.length).toBeLessThanOrEqual(20)
    expect(new Set(BADGES.map((item) => item.id)).size).toBe(BADGES.length)
    for (const item of BADGES) {
      const thresholds = item.tiers.map((tier) => tier.threshold)
      expect([...thresholds].sort((a, b) => a - b)).toEqual(thresholds)
    }
  })

  it('unlocks a tier at the event that reached its threshold, and shows progress when locked', () => {
    const reviews = Array.from({ length: 137 }, (_, index) =>
      review(new Date(Date.parse('2026-12-01T00:00:00Z') + index * MIN).toISOString()),
    )
    const model = buildProfileModel(mergeEvents([reviews]).events, NO_FACTS, 'UTC')
    const state = badge(model, 'revisoes')
    expect(state?.tier).toBe('bronze')
    expect(state?.unlockedAt).toBe(reviews[99]?.at)
    expect(state?.tiers.map((tier) => tier.unlockedAt)).toEqual([reviews[99]?.at, null, null])
    expect(state?.progress).toEqual({ value: 137, target: 1000 })
    const first = badge(model, 'primeiros-passos')
    expect(first).toMatchObject({ tier: 'unico', unlockedAt: reviews[0]?.at })
    expect(badge(model, 'problemas')).toMatchObject({
      tier: null,
      unlockedAt: null,
      progress: { value: 0, target: 10 },
    })
  })

  it('keeps the last threshold as the target once every tier is unlocked', () => {
    const packs = Array.from({ length: 16 }, (_, index) => ({
      dir: `flashcards/P${String(index)}`,
      title: `P${String(index)}`,
      id: ulid(Date.parse('2026-11-01T00:00:00Z') + index * 3_600_000),
    }))
    const state = badge(buildProfileModel([], facts({ decks: packs }), 'UTC'), 'pacotes')
    expect(state?.tier).toBe('ouro')
    expect(state?.progress).toEqual({ value: 16, target: 15 })
    expect(state?.tiers[2]?.unlockedAt).toBe(
      new Date(Date.parse('2026-11-01T14:00:00Z')).toISOString(),
    )
  })

  it('counts hard problems, streaks and focus hours', () => {
    const days = Array.from({ length: 8 }, (_, index) =>
      focus(`2026-11-0${String(index + 1)}T10:00:00.000Z`, 90),
    )
    const model = buildProfileModel(
      mergeEvents([[...days, attempt('2026-11-08T11:00:00.000Z', 'H', 2)]]).events,
      facts({ problems: [{ id: 'H', difficulty: 'hard' }] }),
      'UTC',
    )
    expect(badge(model, 'sequencia')).toMatchObject({
      tier: 'bronze',
      unlockedAt: '2026-11-07T10:00:00.000Z',
    })
    expect(badge(model, 'problemas-dificeis')?.tier).toBe('bronze')
    expect(badge(model, 'horas-de-foco')?.progress).toEqual({ value: 12, target: 50 })
    expect(badge(model, 'maratona')?.tier).toBe('bronze')
  })

  it('reads the hour of each event in the time zone for the morning and night badges', () => {
    // 09:30 UTC is 06:30 in São Paulo (morning) and 09:30 in UTC (neither).
    const mornings = Array.from({ length: 5 }, (_, index) =>
      review(`2026-11-1${String(index)}T09:30:00.000Z`),
    )
    // 02:30 UTC is 23:30 of the day before in São Paulo (night).
    const nights = Array.from({ length: 5 }, (_, index) =>
      review(`2026-11-2${String(index)}T02:30:00.000Z`),
    )
    const events = mergeEvents([[...mornings, ...nights]]).events
    const local = buildProfileModel(events, NO_FACTS, 'America/Sao_Paulo')
    expect(badge(local, 'madrugador')?.tier).toBe('bronze')
    expect(badge(local, 'coruja')?.tier).toBe('bronze')
    expect(badge(local, 'coruja')?.unlockedAt).toBe(nights[4]?.at)
    const utc = buildProfileModel(events, NO_FACTS, 'UTC')
    expect(badge(utc, 'madrugador')?.progress.value).toBe(0)
    // 02:30 is night in UTC too.
    expect(badge(utc, 'coruja')?.progress.value).toBe(5)
  })
})

describe('streak', () => {
  it('agrees with the one streak rule for days added in any order', () => {
    let seed = 7
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed / 2_147_483_648
    }
    for (let round = 0; round < 20; round++) {
      const events: LogEvent[] = []
      for (let day = 0; day < 120; day++) {
        if (random() < 0.7) {
          const at = new Date(Date.parse('2026-08-01T12:00:00Z') + day * 86_400_000)
          events.push(review(at.toISOString()))
        }
      }
      const model = buildProfileModel(mergeEvents([events]).events, NO_FACTS, 'UTC')
      const today = '2026-11-28'
      expect(profileSummary(model, new Date(`${today}T12:00:00Z`)).streak).toEqual(
        studyStreak(model.studiedDates, today),
      )
      expect(model.measures.longestStreak).toBe(studyStreak(model.studiedDates, today).longest)
    }
  })

  it('does not break at midnight: an event at 23:59 and one at 00:01 are two days in a row', () => {
    // In São Paulo (UTC−3).
    const events = mergeEvents([
      [review('2026-12-02T02:59:00.000Z'), review('2026-12-02T03:01:00.000Z')],
    ]).events
    const model = buildProfileModel(events, NO_FACTS, 'America/Sao_Paulo')
    const summary = profileSummary(model, new Date('2026-12-02T12:00:00Z'))
    expect(summary.today).toBe('2026-12-02')
    expect(summary.streak).toEqual({ current: 2, longest: 2 })
  })
})

describe('problems of a day', () => {
  it('counts each problem tried and each solved that day once, solved again included', () => {
    const model = buildProfileModel(
      mergeEvents([
        [
          attempt('2026-12-01T10:00:00.000Z', 'P1', 2),
          attempt('2026-12-02T10:00:00.000Z', 'P1', 1),
          attempt('2026-12-02T10:05:00.000Z', 'P1', 2),
          attempt('2026-12-02T10:10:00.000Z', 'P1', 2),
          attempt('2026-12-02T11:00:00.000Z', 'P2', 0),
          attempt('2026-12-02T11:05:00.000Z', 'P2', 1),
        ],
      ]).events,
      NO_FACTS,
      'UTC',
    )
    const day = [...model.days.values()].find((stats) => stats.date === '2026-12-02')
    expect(day).toMatchObject({ attempts: 5, problemsTried: 2, problemsPassed: 1, solved: 0 })
    const first = [...model.days.values()].find((stats) => stats.date === '2026-12-01')
    expect(first).toMatchObject({ attempts: 1, problemsTried: 1, problemsPassed: 1, solved: 1 })
  })
})
