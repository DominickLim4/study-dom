import type { VaultPath } from '@/platform/types'
import {
  hueFor,
  pathKey,
  progressState,
  type Hue,
  type IndexedCourse,
  type ListEntry,
  type Opened,
} from '@/vault'

// The Cursos list's own part of organising (see vault/list-view for the search, filter and
// order): when a course was last touched, where it stands, its colour and the step to go on with.

/** The next place to read in a course, in words for the list. */
export interface CourseStep {
  target: string
  title: string
  /** Its module's name; absent for a lesson before the first module. */
  module?: string
  /** Its note; null for a lesson not written yet ("a gerar"). */
  path: VaultPath | null
  /**
   * How it is said: 'first', the first lesson with nothing done ("Primeira aula"); 'next', the
   * next lesson in the outline ("Próxima aula"); 'resume', a lesson opened on this device that is
   * not the next one ("Onde parou").
   */
  kind: 'first' | 'next' | 'resume'
}

export interface CourseEntry extends ListEntry {
  course: IndexedCourse
  /** Its own colour among the theme's hues, from its folder (stable across renames of the title). */
  hue: Hue
  step: CourseStep | null
}

/** The key a course is kept under on the device: its folder, compared as the vault compares. */
export function courseKey(dir: VaultPath): string {
  return pathKey(dir)
}

/**
 * When a course was last touched: the latest lesson done, activity answered or opening on this
 * device; '' when none. The file's own date is left out: copying or syncing a vault changes it.
 */
export function courseTouchedAt(course: IndexedCourse, opened?: Opened): string {
  let latest = opened?.at ?? ''
  for (const lesson of course.lessons) {
    if (lesson.doneAt !== undefined && lesson.doneAt > latest) latest = lesson.doneAt
    for (const activity of lesson.activities) {
      if (activity.lastAt !== undefined && activity.lastAt > latest) latest = activity.lastAt
    }
  }
  return latest
}

function stepOf(course: IndexedCourse, target: string, resume: boolean): CourseStep | null {
  const at = course.lessons.findIndex((lesson) => lesson.target === target)
  const lesson = course.lessons[at]
  if (lesson === undefined) return null
  const step: CourseStep = {
    target: lesson.target,
    title: lesson.title,
    path: lesson.path,
    kind: resume ? 'resume' : at === 0 && course.done === 0 ? 'first' : 'next',
  }
  const module = lesson.moduleName ?? course.modules[lesson.module]
  if (module !== undefined) step.module = module
  return step
}

/**
 * Where to go on. The rule, in order:
 * - the lesson last opened on this device, while it is written and not done yet: "Onde parou"
 *   ('resume') when it is not the course's next lesson (someone who peeked at lesson 7 stopped
 *   there; lessons 2 to 6 are still the next ones, and the outline says so);
 * - else the course's next lesson in the outline (which may be pending): "Primeira aula" with
 *   nothing done, "Próxima aula" after;
 * - null when every lesson is done.
 */
export function courseStep(course: IndexedCourse, opened?: Opened): CourseStep | null {
  const next = course.next?.target ?? null
  const last =
    opened?.place === undefined
      ? undefined
      : course.lessons.find((lesson) => lesson.target === opened.place)
  if (last !== undefined && !last.done && last.path !== null && last.target !== next) {
    return stepOf(course, last.target, true)
  }
  return next === null ? null : stepOf(course, next, false)
}

/** A course as the list shows it; `opened` is what this device remembers of opening it. */
export function courseEntry(course: IndexedCourse, opened?: Opened): CourseEntry {
  const touchedAt = courseTouchedAt(course, opened)
  return {
    course,
    title: course.title,
    words: [course.title, ...(course.category ?? [])],
    touchedAt,
    state: progressState(course.done, course.total, touchedAt),
    share: course.total > 0 ? course.done / course.total : 0,
    hue: hueFor(courseKey(course.dir)),
    step: courseStep(course, opened),
  }
}
