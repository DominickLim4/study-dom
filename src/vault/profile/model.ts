import { decodeTime, isValid as isUlid } from 'ulid'
import { isStudyEvent } from '@/vault/activity-summary'
import type { FocusSubject, LogEvent, ReviewKind, ReviewRating } from '@/vault/log/events'
import type { Difficulty } from '@/vault/problems'
import {
  BadgeTracker,
  MORNING_HOURS,
  NIGHT_HOURS,
  emptyMeasures,
  type BadgeMeasures,
} from './badges'
import { dateOfDay, dayNumber, localCalendar, type LocalCalendar } from './calendar'
import {
  POINTS_RULES_V1,
  emptyPointsByRule,
  levelOf,
  type Award,
  type PointsByRule,
  type PointsRules,
} from './points'

// The whole history as one fold: every event of the merged log and the dated facts of the index
// (published posts, flashcard packs), in time order, each with what it earned. Statistics, points,
// badges, the activity grid and the history page are all read from this model. Pure: the same
// events and facts in the same time zone always give the same model.

/** What the index knows that the profile needs; everything else comes from the log. */
export interface ProfileFacts {
  /** Every problem with an id, and its difficulty when written. */
  problems: readonly { id: string; difficulty?: Difficulty }[]
  /**
   * Every course: a key (its id, else its path) and its outline as lesson ids, null for an entry
   * that cannot be marked done (unresolved, or a lesson without id).
   */
  courses: readonly { key: string; lessons: readonly (string | null)[] }[]
  /** Card ids written in a flashcard pack's deck.md. */
  deckCards: readonly string[]
  /** Every pack (deck.md under flashcards/), by folder. */
  decks: readonly { dir: string; title: string; id?: string }[]
  /** Published posts (`draft: false`) of the blog. */
  posts: readonly { path: string; title: string; date: string; created?: string }[]
}

export const NO_FACTS: ProfileFacts = {
  problems: [],
  courses: [],
  deckCards: [],
  decks: [],
  posts: [],
}

export type ItemKind =
  'focus' | 'review' | 'attempt' | 'activity' | 'lesson-done' | 'studied' | 'post' | 'deck'

/** What an item of the history is about, as the log or the index names it. */
export type ItemDetail =
  | { kind: 'focus'; minutes: number; subject?: FocusSubject }
  | { kind: 'review'; item: string; reviewKind: ReviewKind; rating: ReviewRating; pack: boolean }
  | {
      kind: 'attempt'
      problem: string
      passed: number
      total: number
      /** The first time this problem passed every case. */
      firstSolve: boolean
      difficulty?: Difficulty
    }
  | {
      kind: 'activity'
      activity: string
      lesson?: string
      activityKind: 'quiz' | 'exercise'
      correct: boolean
      /** The first right answer of this activity. */
      firstCorrect: boolean
    }
  | {
      kind: 'lesson-done'
      lesson: string
      course: string
      /** The first time this lesson was marked done. */
      first: boolean
      /** Keys of the courses this event completed. */
      completed: string[]
    }
  | { kind: 'studied'; note: string; first: boolean }
  | { kind: 'post'; path: string; title: string }
  | { kind: 'deck'; dir: string; title: string; id: string }

export interface ProfileItem {
  /** The event id; 'post:<path>' or 'deck:<id>' for facts of the index. */
  id: string
  at: string
  /** Local calendar day (days since 1970-01-01) and hour. */
  day: number
  hour: number
  detail: ItemDetail
  awards: Award[]
  points: number
  /** A study event of the log: counts for study days and streaks. */
  study: boolean
}

/** What happened on one local day. */
export interface DayStats {
  /** 'AAAA-MM-DD' */
  date: string
  focusSessions: number
  /** Focused minutes of the sessions that ended that day, rounded. */
  focusMinutes: number
  reviews: number
  packReviews: number
  attempts: number
  /** Problems with at least one attempt that day, each counted once. */
  problemsTried: number
  /** Problems that passed every case that day (not only the first time), each counted once. */
  problemsPassed: number
  /** Problems solved for the first time. */
  solved: number
  /** Quiz answers and exercise runs. */
  activities: number
  lessons: number
  courses: number
  notes: number
  posts: number
  packs: number
  points: number
  /**
   * The day's activity for the grid: each log event counts its points, at least 1; a published
   * post its points; a pack created 1.
   */
  value: number
  /** A day with study (see STUDY_EVENT_TYPES): counts for the streak. */
  studied: boolean
}

export interface ProfileTotals {
  focusSessions: number
  focusMinutes: number
  longestFocusMinutes: number
  /** Review events, cards and problems. */
  reviews: number
  cardReviews: number
  problemReviews: number
  /** Reviews of cards written in a flashcard pack (as the packs are now). */
  packReviews: number
  attempts: number
  /** Problems that passed every case at least once. */
  problemsSolved: number
  solvedByDifficulty: Record<Difficulty | 'unknown', number>
  /** Quiz answers and exercise runs. */
  activityAnswers: number
  /** Activities answered right at least once. */
  activitiesCorrect: number
  lessonsDone: number
  coursesDone: number
  notesStudied: number
  postsPublished: number
  /** Packs whose creation time is known (their id is a ULID, which carries it). */
  packsCreated: number
  /** Packs there are now, with or without a known creation time. */
  packs: number
  studyDays: number
  points: number
}

export interface ProfileModel {
  timeZone: string | undefined
  rules: PointsRules
  /** Oldest first, by (at, id). */
  items: ProfileItem[]
  /** By local day number. */
  days: Map<number, DayStats>
  totals: ProfileTotals
  pointsByRule: PointsByRule
  measures: BadgeMeasures
  badges: BadgeTracker
  /** The study days, 'AAAA-MM-DD', for the streak rule. */
  studiedDates: Set<string>
  /** When the current level was reached; null at level 1. */
  levelReachedAt: string | null
}

function compareItems(a: { at: string; id: string }, b: { at: string; id: string }): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * The events the profile counts: a block of a roadmap marked by hand earns nothing, and neither
 * does a highlighter mark on a lesson.
 */
type ProfileEvent = Exclude<LogEvent, { type: 'roadmap-node' | 'mark' | 'mark-change' }>

function counts(event: LogEvent): event is ProfileEvent {
  return event.type !== 'roadmap-node' && event.type !== 'mark' && event.type !== 'mark-change'
}

/**
 * The events by (at, id), each id once (the first kept), as mergeEvents gives them; only those the
 * profile counts.
 */
function distinctSorted(events: readonly LogEvent[]): readonly ProfileEvent[] {
  let sorted = true
  let previous: LogEvent | undefined
  for (const event of events) {
    if (previous !== undefined && compareItems(previous, event) > 0) {
      sorted = false
      break
    }
    previous = event
  }
  const list = sorted ? events : [...events].sort(compareItems)
  const seen = new Set<string>()
  const result: ProfileEvent[] = []
  for (const event of list) {
    if (seen.has(event.id)) continue
    seen.add(event.id)
    if (counts(event)) result.push(event)
  }
  return result
}

interface Dated {
  at: string
  id: string
  /** A post belongs to its written date, whatever the hour of `at`. */
  day?: number
  detail: ItemDetail
}

/** Published posts and packs as dated items, by (at, id). */
function datedFacts(facts: ProfileFacts, calendar: LocalCalendar): Dated[] {
  const dated: Dated[] = []
  const seenPosts = new Set<string>()
  for (const post of facts.posts) {
    if (seenPosts.has(post.path)) continue
    seenPosts.add(post.path)
    const day = dayNumber(post.date)
    const created = post.created === undefined ? NaN : Date.parse(post.created)
    // The post's moment: when it was created, if that was on its date; else noon of its date.
    const ms =
      Number.isFinite(created) && calendar.at(created).day === day
        ? created
        : calendar.instantOf(day, 12)
    dated.push({
      at: new Date(ms).toISOString(),
      id: `post:${post.path}`,
      day,
      detail: { kind: 'post', path: post.path, title: post.title },
    })
  }
  const seenDecks = new Set<string>()
  for (const deck of facts.decks) {
    // A pack's id is a ULID made when it was created: its first characters are that moment.
    if (deck.id === undefined || !isUlid(deck.id) || seenDecks.has(deck.id)) continue
    seenDecks.add(deck.id)
    dated.push({
      at: new Date(decodeTime(deck.id)).toISOString(),
      id: `deck:${deck.id}`,
      detail: { kind: 'deck', dir: deck.dir, title: deck.title, id: deck.id },
    })
  }
  return dated.sort(compareItems)
}

/** A day with nothing in it. */
export function emptyDayStats(date: string): DayStats {
  return {
    date,
    focusSessions: 0,
    focusMinutes: 0,
    reviews: 0,
    packReviews: 0,
    attempts: 0,
    problemsTried: 0,
    problemsPassed: 0,
    solved: 0,
    activities: 0,
    lessons: 0,
    courses: 0,
    notes: 0,
    posts: 0,
    packs: 0,
    points: 0,
    value: 0,
    studied: false,
  }
}

function emptyTotals(): ProfileTotals {
  return {
    focusSessions: 0,
    focusMinutes: 0,
    longestFocusMinutes: 0,
    reviews: 0,
    cardReviews: 0,
    problemReviews: 0,
    packReviews: 0,
    attempts: 0,
    problemsSolved: 0,
    solvedByDifficulty: { easy: 0, medium: 0, hard: 0, unknown: 0 },
    activityAnswers: 0,
    activitiesCorrect: 0,
    lessonsDone: 0,
    coursesDone: 0,
    notesStudied: 0,
    postsPublished: 0,
    packsCreated: 0,
    packs: 0,
    studyDays: 0,
    points: 0,
  }
}

/** The longest run of consecutive days so far, kept as days are added in any order. */
class RunTracker {
  private readonly days = new Set<number>()
  private readonly endOf = new Map<number, number>()
  private readonly startOf = new Map<number, number>()
  longest = 0

  /** Adds `day`; true when it is new. */
  add(day: number): boolean {
    if (this.days.has(day)) return false
    this.days.add(day)
    const start = this.days.has(day - 1) ? (this.startOf.get(day - 1) ?? day) : day
    const end = this.days.has(day + 1) ? (this.endOf.get(day + 1) ?? day) : day
    this.startOf.delete(day - 1)
    this.endOf.delete(day + 1)
    this.endOf.set(start, end)
    this.startOf.set(end, start)
    this.longest = Math.max(this.longest, end - start + 1)
    return true
  }
}

/**
 * The profile model of the merged log `events` (see mergeEvents; duplicates by id are dropped here
 * too) and the index `facts`, in the calendar of `timeZone` (the device's when absent).
 */
export function buildProfileModel(
  events: readonly LogEvent[],
  facts: ProfileFacts,
  timeZone?: string,
): ProfileModel {
  const rules = POINTS_RULES_V1
  const calendar = localCalendar(timeZone)
  const log = distinctSorted(events)
  const extra = datedFacts(facts, calendar)

  const difficulty = new Map<string, Difficulty | undefined>()
  for (const problem of facts.problems) {
    if (!difficulty.has(problem.id) || difficulty.get(problem.id) === undefined) {
      difficulty.set(problem.id, problem.difficulty)
    }
  }
  const deckCards = new Set(facts.deckCards)
  // Each course: how many distinct lessons are still open; never complete with an unusable entry.
  const remaining = new Map<string, number>()
  const coursesOfLesson = new Map<string, string[]>()
  for (const course of facts.courses) {
    if (remaining.has(course.key)) continue
    const lessons = new Set<string>()
    let usable = course.lessons.length > 0
    for (const lesson of course.lessons) {
      if (lesson === null) usable = false
      else lessons.add(lesson)
    }
    remaining.set(course.key, usable ? lessons.size : Infinity)
    for (const lesson of lessons) {
      const list = coursesOfLesson.get(lesson) ?? []
      list.push(course.key)
      coursesOfLesson.set(lesson, list)
    }
  }

  const solved = new Set<string>()
  const correct = new Set<string>()
  const lessonsDone = new Set<string>()
  const notes = new Set<string>()
  const morning = new Set<number>()
  const night = new Set<number>()
  const runs = new RunTracker()
  const studiedDays = new Set<number>()
  const focusMsByDay = new Map<number, number>()
  // The problems tried and passed on each day, to count each once a day.
  const triedByDay = new Map<number, Set<string>>()
  const passedByDay = new Map<number, Set<string>>()
  const addTo = (map: Map<number, Set<string>>, day: number, problem: string): number => {
    let set = map.get(day)
    if (set === undefined) {
      set = new Set()
      map.set(day, set)
    }
    set.add(problem)
    return set.size
  }
  let focusMs = 0

  const items: ProfileItem[] = []
  const days = new Map<number, DayStats>()
  const totals = emptyTotals()
  const pointsByRule = emptyPointsByRule()
  const measures = emptyMeasures()
  const badges = new BadgeTracker()
  let level = 1
  let levelReachedAt: string | null = null

  const dayStats = (day: number): DayStats => {
    let stats = days.get(day)
    if (stats === undefined) {
      stats = emptyDayStats(dateOfDay(day))
      days.set(day, stats)
    }
    return stats
  }

  const take = (dated: Dated | ProfileEvent) => {
    const event = 'type' in dated ? dated : undefined
    const ms = Date.parse(dated.at)
    const local = calendar.at(ms)
    const day = ('type' in dated ? undefined : dated.day) ?? local.day
    const stats = dayStats(day)
    const awards: Award[] = []
    const award = (rule: Award['rule'], points: number) => {
      if (points > 0) awards.push({ rule, points })
    }
    let detail: ItemDetail
    let value = 0

    if (event === undefined) {
      detail = (dated as Dated).detail
      if (detail.kind === 'post') {
        award('post', rules.post)
        stats.posts++
        totals.postsPublished++
        measures.postsPublished++
      } else {
        stats.packs++
        totals.packsCreated++
        measures.packsCreated++
        value = 1
      }
    } else {
      switch (event.type) {
        case 'focus': {
          const minutes = Math.floor(event.durationMs / 60_000)
          award('focus', Math.min(rules.focus.maxPerSession, minutes * rules.focus.perMinute))
          focusMs += event.durationMs
          focusMsByDay.set(day, (focusMsByDay.get(day) ?? 0) + event.durationMs)
          stats.focusSessions++
          stats.focusMinutes = Math.round((focusMsByDay.get(day) ?? 0) / 60_000)
          totals.focusSessions++
          totals.longestFocusMinutes = Math.max(totals.longestFocusMinutes, minutes)
          measures.focusMinutes = Math.floor(focusMs / 60_000)
          measures.longestSession = totals.longestFocusMinutes
          detail = { kind: 'focus', minutes }
          if (event.subject !== undefined) detail.subject = event.subject
          break
        }
        case 'review': {
          const pack = event.kind === 'card' && deckCards.has(event.item)
          award('review', rules.review)
          stats.reviews++
          totals.reviews++
          measures.reviews++
          if (event.kind === 'card') totals.cardReviews++
          else totals.problemReviews++
          if (pack) {
            stats.packReviews++
            totals.packReviews++
            measures.packReviews++
          }
          detail = {
            kind: 'review',
            item: event.item,
            reviewKind: event.kind,
            rating: event.rating,
            pack,
          }
          break
        }
        case 'attempt': {
          award('attempt', rules.attempt)
          stats.attempts++
          totals.attempts++
          const passedAll = event.total > 0 && event.passed === event.total
          stats.problemsTried = addTo(triedByDay, day, event.problem)
          if (passedAll) stats.problemsPassed = addTo(passedByDay, day, event.problem)
          const firstSolve = passedAll && !solved.has(event.problem)
          const level_ = difficulty.get(event.problem)
          if (firstSolve) {
            solved.add(event.problem)
            award('solved', rules.solved[level_ ?? 'unknown'])
            stats.solved++
            totals.problemsSolved++
            totals.solvedByDifficulty[level_ ?? 'unknown']++
            measures.problemsSolved++
            if (level_ === 'hard') measures.hardSolved++
          }
          detail = {
            kind: 'attempt',
            problem: event.problem,
            passed: event.passed,
            total: event.total,
            firstSolve,
          }
          if (level_ !== undefined) detail.difficulty = level_
          break
        }
        case 'activity': {
          stats.activities++
          totals.activityAnswers++
          const firstCorrect = event.correct && !correct.has(event.activity)
          if (firstCorrect) {
            correct.add(event.activity)
            award('activity', rules.activity)
            totals.activitiesCorrect++
            measures.activitiesCorrect++
          }
          detail = {
            kind: 'activity',
            activity: event.activity,
            activityKind: event.kind,
            correct: event.correct,
            firstCorrect,
          }
          if (event.lesson !== undefined) detail.lesson = event.lesson
          break
        }
        case 'lesson-done': {
          const first = !lessonsDone.has(event.lesson)
          const completed: string[] = []
          if (first) {
            lessonsDone.add(event.lesson)
            award('lesson', rules.lesson)
            stats.lessons++
            totals.lessonsDone++
            measures.lessonsDone++
            for (const course of coursesOfLesson.get(event.lesson) ?? []) {
              const left = (remaining.get(course) ?? Infinity) - 1
              remaining.set(course, left)
              if (left === 0) completed.push(course)
            }
            completed.forEach(() => {
              award('course', rules.course)
            })
            stats.courses += completed.length
            totals.coursesDone += completed.length
            measures.coursesDone += completed.length
          }
          detail = {
            kind: 'lesson-done',
            lesson: event.lesson,
            course: event.course,
            first,
            completed,
          }
          break
        }
        case 'studied': {
          const first = !notes.has(event.note)
          if (first) {
            notes.add(event.note)
            award('studied', rules.studied)
            stats.notes++
            totals.notesStudied++
            measures.notesStudied++
          }
          detail = { kind: 'studied', note: event.note, first }
          break
        }
      }
    }

    const points = awards.reduce((sum, item) => sum + item.points, 0)
    for (const item of awards) pointsByRule[item.rule] += item.points
    totals.points += points
    stats.points += points
    const study = event !== undefined && isStudyEvent(event)
    stats.value += event === undefined ? Math.max(value, points) : Math.max(1, points)
    if (study) {
      stats.studied = true
      measures.studyEvents++
      studiedDays.add(day)
      measures.studyDays = studiedDays.size
      runs.add(day)
      measures.longestStreak = runs.longest
      if (local.hour >= MORNING_HOURS.from && local.hour < MORNING_HOURS.to) {
        morning.add(day)
        measures.morningDays = morning.size
      }
      if (local.hour >= NIGHT_HOURS.from || local.hour < NIGHT_HOURS.to) {
        night.add(day)
        measures.nightDays = night.size
      }
    }
    badges.observe(measures, dated.at)
    if (points > 0) {
      const reached = levelOf(totals.points).level
      if (reached > level) {
        level = reached
        levelReachedAt = dated.at
      }
    }
    items.push({ id: dated.id, at: dated.at, day, hour: local.hour, detail, awards, points, study })
  }

  // Merge the log and the dated facts, both already in (at, id) order.
  let factIndex = 0
  for (const event of log) {
    for (let fact = extra[factIndex]; fact !== undefined && compareItems(fact, event) < 0;) {
      take(fact)
      fact = extra[++factIndex]
    }
    take(event)
  }
  for (const fact of extra.slice(factIndex)) take(fact)

  totals.focusMinutes = Math.round(focusMs / 60_000)
  totals.studyDays = studiedDays.size
  totals.packs = facts.decks.length
  const studiedDates = new Set<string>()
  for (const day of studiedDays) studiedDates.add(dayStats(day).date)

  return {
    timeZone,
    rules,
    items,
    days,
    totals,
    pointsByRule,
    measures,
    badges,
    studiedDates,
    levelReachedAt,
  }
}
