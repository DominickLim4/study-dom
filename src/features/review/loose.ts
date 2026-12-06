import type { VaultPath } from '@/platform/types'
import type { IndexedCourse } from '@/vault'

// Loose practice of a mixed review session: a few quizzes of lessons already done, picked from
// what the index says of each course. They are practised outside the schedule: answering one
// records what answering it in its lesson records (an `activity` event), never a `review`.

/** Loose activities a mixed session adds. */
export const LOOSE_COUNT = 3

export interface LoosePick {
  /** 'quiz:<lesson path>#<activity id>' */
  key: string
  activity: string
  /** The lesson's note. */
  path: VaultPath
  lesson: string
  course: string
}

interface Candidate {
  pick: LoosePick
  /** 0: last answered wrong; 1: never answered; 2: answered right. */
  rank: number
  lastAt: string
  order: number
}

/**
 * Up to `count` quizzes of lessons done, one a lesson, in this order: the last answer was wrong
 * first (practice where it failed), then never answered, then answered right, the one answered
 * longest ago first; ties in the courses' order, then the lessons', then the quizzes'.
 */
export function pickLooseQuizzes(
  courses: readonly IndexedCourse[],
  count: number = LOOSE_COUNT,
): LoosePick[] {
  const candidates: Candidate[] = []
  for (const course of courses) {
    for (const lesson of course.lessons) {
      if (!lesson.done || lesson.path === null) continue
      const path = lesson.path
      const quizzes = lesson.activities
        .filter((activity) => activity.kind === 'quiz')
        .map((activity) => ({
          pick: {
            key: `quiz:${path}#${activity.id}`,
            activity: activity.id,
            path,
            lesson: lesson.title,
            course: course.title,
          },
          rank: activity.correct === false ? 0 : activity.attempts === 0 ? 1 : 2,
          lastAt: activity.lastAt ?? '',
          order: candidates.length,
        }))
      // One a lesson: its own best candidate.
      const best = quizzes.sort(byNeed)[0]
      if (best !== undefined) candidates.push({ ...best, order: candidates.length })
    }
  }
  return candidates
    .sort(byNeed)
    .slice(0, count)
    .map((candidate) => candidate.pick)
}

function byNeed(a: Candidate, b: Candidate): number {
  if (a.rank !== b.rank) return a.rank - b.rank
  if (a.rank === 2 && a.lastAt !== b.lastAt) return a.lastAt < b.lastAt ? -1 : 1
  return a.order - b.order
}
