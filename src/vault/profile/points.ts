// Points (XP) and levels. Points are never stored: they are recomputed from the merged log and
// the index, so the same history always gives the same total. Changing a value below changes every
// total; a new table gets a new version, and each version stays written here.

export type PointsRule =
  'focus' | 'review' | 'attempt' | 'solved' | 'activity' | 'lesson' | 'course' | 'studied' | 'post'

/**
 * Rules v1, in plain words:
 * - focus: 1 point per whole minute of focused time in a session, at most 120 a session (a session
 *   lasts at most 4 hours; the cap keeps one forgotten timer from outweighing a week).
 * - review: 2 points for every review of a card or problem (each rating counts, "again" too).
 * - attempt: 3 points for every run of a problem's solution against its cases.
 * - solved: the first time a problem passes every case, 10 (easy), 20 (medium) or 40 (hard);
 *   10 when the problem's difficulty is unknown or the problem is gone. Once per problem id.
 * - activity: 3 points the first time a quiz or exercise is answered right. Once per activity id,
 *   so answering the same quiz again earns nothing.
 * - lesson: 15 points the first time a lesson is marked done. Once per lesson id.
 * - course: 100 points when the last lesson of a course's outline is first done. Once per course.
 * - studied: 5 points the first time a note is marked as studied. Once per note id.
 * - post: 25 points for each published post (`draft: false`) of the blog, on its date.
 * Creating a flashcard pack earns nothing in v1 (it counts for the statistics and a badge).
 */
export const POINTS_RULES_V1 = {
  version: 1,
  focus: { perMinute: 1, maxPerSession: 120 },
  review: 2,
  attempt: 3,
  solved: { easy: 10, medium: 20, hard: 40, unknown: 10 },
  activity: 3,
  lesson: 15,
  course: 100,
  studied: 5,
  post: 25,
} as const

export type PointsRules = typeof POINTS_RULES_V1

/** Points one thing earned under one rule. */
export interface Award {
  rule: PointsRule
  points: number
}

/** Points per rule, every rule present. */
export type PointsByRule = Record<PointsRule, number>

export const POINTS_RULES: readonly PointsRule[] = [
  'focus',
  'review',
  'attempt',
  'solved',
  'activity',
  'lesson',
  'course',
  'studied',
  'post',
]

export function emptyPointsByRule(): PointsByRule {
  return Object.fromEntries(POINTS_RULES.map((rule) => [rule, 0])) as PointsByRule
}

export interface Level {
  /** 1 for a new profile. */
  level: number
  points: number
  /** Points at which this level started and the next one starts. */
  floor: number
  next: number
  /** Points earned within this level, and needed for the whole level. */
  into: number
  span: number
  /** into / span, from 0 to just below 1. */
  progress: number
}

/**
 * The points needed to reach `level`: 50·L·(L−1). Level 2 at 100, 3 at 300, 4 at 600, 5 at 1,000,
 * 10 at 4,500, 20 at 19,000: each level takes 100 points more than the one before.
 */
export function levelThreshold(level: number): number {
  return 50 * level * (level - 1)
}

/** The level a total of points reaches, and the way to the next one. */
export function levelOf(points: number): Level {
  const total = Math.max(0, Math.floor(points))
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + 0.08 * total)) / 2))
  // Correct a rounding error of the square root, if any.
  while (levelThreshold(level + 1) <= total) level++
  while (level > 1 && levelThreshold(level) > total) level--
  const floor = levelThreshold(level)
  const next = levelThreshold(level + 1)
  return {
    level,
    points: total,
    floor,
    next,
    into: total - floor,
    span: next - floor,
    progress: (total - floor) / (next - floor),
  }
}
