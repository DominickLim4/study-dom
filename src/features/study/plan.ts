import type { VaultPath } from '@/platform/types'
import {
  pathKey,
  practiceProblem,
  type IndexedCourse,
  type IndexedLesson,
  type IndexedTrack,
  type PatternReport,
  type PracticePick,
  type ReviewItem,
} from '@/vault'

// "Estudar agora": what the session puts together from what the vault already has, in this order:
// the reviews due, one problem, the next lesson of what is in progress. Pure: the app reads the
// index and hands the facts in. A step with nothing to do stays in the plan, empty, with its reason.

export type StepKind = 'review' | 'problem' | 'lesson'

export type StudyStep =
  | {
      kind: 'review'
      /** Due items and new cards in the queue, as Revisão counts them. */
      due: number
      fresh: number
    }
  | {
      kind: 'problem'
      dir: VaultPath
      path: VaultPath
      title: string
      id?: string
      /** due: a problem the review queue has due; else why the weakest pattern's was picked. */
      reason: 'due' | PracticePick['reason']
      /** The weakest pattern it practises, once the report can compare patterns. */
      pattern?: string
    }
  | {
      kind: 'lesson'
      /** The course's folder and title. */
      dir: VaultPath
      course: string
      /** The outline's link target, and the lesson's note. */
      target: string
      path: VaultPath
      title: string
      id?: string
      /** The roadmap that led to it, when no course was in progress. */
      roadmap?: string
    }
  | {
      kind: 'empty'
      of: StepKind
      reason: 'nothing-due' | 'no-problem' | 'no-course'
    }

export type LessonStep = Extract<StudyStep, { kind: 'lesson' }>

export interface PlanInput {
  /** The review queue now: whether something is ready to review, and its counts. */
  review: { ready: boolean; due: number; fresh: number }
  /** The queue's due items, most overdue first (problems among them). */
  dueItems: readonly ReviewItem[]
  patterns: PatternReport
  courses: readonly IndexedCourse[]
  tracks: readonly IndexedTrack[]
}

export function planStudy(input: PlanInput): StudyStep[] {
  const { review } = input
  return [
    review.ready
      ? { kind: 'review', due: review.due, fresh: review.fresh }
      : { kind: 'empty', of: 'review', reason: 'nothing-due' },
    problemStep(input) ?? { kind: 'empty', of: 'problem', reason: 'no-problem' },
    lessonInProgress(input.courses, input.tracks) ?? {
      kind: 'empty',
      of: 'lesson',
      reason: 'no-course',
    },
  ]
}

/** A due problem from the queue to redo; else the problem to practise of the weakest pattern. */
function problemStep(input: PlanInput): StudyStep | null {
  const due = input.dueItems.find((item) => item.problem !== undefined)
  if (due?.problem !== undefined) {
    return {
      kind: 'problem',
      dir: due.problem.dir,
      path: due.problem.path,
      title: due.problem.title,
      id: due.id,
      reason: 'due',
    }
  }
  const pick = practiceProblem(input.patterns)
  if (pick === null) return null
  const pattern = input.patterns.patterns.find((stats) => stats.practice === pick)?.label
  return {
    kind: 'problem',
    dir: pick.dir,
    path: pick.path,
    title: pick.title,
    reason: pick.reason,
    ...(input.patterns.ready && pattern !== undefined ? { pattern } : {}),
  }
}

/** The first lesson of the outline not done yet that is written (a pending one cannot be read). */
function nextWritten(course: IndexedCourse): (IndexedLesson & { path: VaultPath }) | null {
  const found = course.lessons.find((lesson) => !lesson.done && lesson.path !== null)
  return found === undefined || found.path === null ? null : { ...found, path: found.path }
}

function lessonStep(course: IndexedCourse, roadmap?: string): LessonStep | null {
  const lesson = nextWritten(course)
  if (lesson === null) return null
  return {
    kind: 'lesson',
    dir: course.dir,
    course: course.title,
    target: lesson.target,
    path: lesson.path,
    title: lesson.title,
    ...(lesson.id === undefined ? {} : { id: lesson.id }),
    ...(roadmap === undefined ? {} : { roadmap }),
  }
}

/** The latest time a lesson of `course` was marked done; '' when none was. */
function lastDone(course: IndexedCourse): string {
  return course.lessons.reduce(
    (latest, lesson) =>
      lesson.done && (lesson.doneAt ?? '') > latest ? (lesson.doneAt ?? '') : latest,
    '',
  )
}

/**
 * The lesson to read next, by this rule:
 * 1. a course is in progress when the log has one of its lessons done and its outline still has
 *    a written lesson not done; of those, the one with the most recent lesson done, and in it the
 *    first such lesson of the outline;
 * 2. else, in the roadmaps (by path), the first block marked "Estudando" whose items name a course
 *    or a lesson with a written lesson not done: that lesson (for a course, its next one).
 * null when neither has one.
 */
export function lessonInProgress(
  courses: readonly IndexedCourse[],
  tracks: readonly IndexedTrack[],
): LessonStep | null {
  const started = courses
    .map((course) => ({ course, at: lastDone(course) }))
    .filter(({ course, at }) => at !== '' && nextWritten(course) !== null)
    .sort((a, b) => (a.at === b.at ? 0 : a.at > b.at ? -1 : 1))
  const first = started[0]
  if (first !== undefined) return lessonStep(first.course)

  const byCourse = new Map(courses.map((course) => [pathKey(course.path), course]))
  const byLesson = new Map(
    courses.flatMap((course) =>
      course.lessons.flatMap((lesson) =>
        lesson.path === null ? [] : [[pathKey(lesson.path), { course, lesson }] as const],
      ),
    ),
  )
  for (const track of [...tracks].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    for (const node of track.nodes) {
      if (node.status !== 'doing') continue
      for (const position of node.items) {
        const item = track.items[position]
        if (item?.path == null || item.status === 'done') continue
        if (item.kind === 'course') {
          const course = byCourse.get(pathKey(item.path))
          const step = course === undefined ? null : lessonStep(course, track.title)
          if (step !== null) return step
        }
        if (item.kind === 'lesson') {
          const found = byLesson.get(pathKey(item.path))
          if (found !== undefined && !found.lesson.done && found.lesson.path !== null) {
            return {
              kind: 'lesson',
              dir: found.course.dir,
              course: found.course.title,
              target: found.lesson.target,
              path: found.lesson.path,
              title: found.lesson.title,
              ...(found.lesson.id === undefined ? {} : { id: found.lesson.id }),
              roadmap: track.title,
            }
          }
        }
      }
    }
  }
  return null
}
