import type { IndexedCourse } from '@/vault'
import { sameTarget } from '@/features/courses/reader/outline'

// The course's structure as the write mode edits it: where a lesson is, where a move (by the
// keyboard, a drop or a menu) takes it, and what removing a module does. Pure: the screen asks
// here and hands the answer to the vault's operations, whose `position` counts the lessons of the
// module without the one that moves (the item is cut, then placed).

/** A place in the outline: a module (-1: before the first module) and a position among its lessons. */
export interface LessonSlot {
  module: number
  position: number
}

/** Where `target` is, with how many lessons its module has; null when it is not in the outline. */
export function lessonSlot(
  course: IndexedCourse,
  target: string,
): (LessonSlot & { count: number }) | null {
  const lesson = course.lessons.find((item) => sameTarget(item.target, target))
  if (lesson === undefined) return null
  const siblings = course.lessons.filter((item) => item.module === lesson.module)
  return { module: lesson.module, position: siblings.indexOf(lesson), count: siblings.length }
}

/** The lessons of `module`, in order, without `moving` (the lesson being moved, if any). */
function lessonsOf(course: IndexedCourse, module: number, moving?: string): string[] {
  return course.lessons
    .filter((item) => item.module === module)
    .filter((item) => moving === undefined || !sameTarget(item.target, moving))
    .map((item) => item.target)
}

/** The position after the last lesson of `module`, the lesson `moving` not counted. */
export function endOf(course: IndexedCourse, module: number, moving?: string): number {
  return lessonsOf(course, module, moving).length
}

/** The positions a lesson can take in its own module, numbered from 1. */
export function positionChoices(course: IndexedCourse, target: string): number[] {
  const slot = lessonSlot(course, target)
  if (slot === null) return []
  return Array.from({ length: slot.count }, (_, index) => index + 1)
}

function moduleExists(course: IndexedCourse, module: number): boolean {
  return (
    module === -1 || (Number.isInteger(module) && module >= 0 && module < course.modules.length)
  )
}

/**
 * One place up (-1) or down (1) in the whole outline: within the module, else across into the
 * neighbouring module (at its end going up, at its start going down; empty modules count, and
 * above the first module are the loose lessons). Null at either end.
 */
export function stepLesson(
  course: IndexedCourse,
  target: string,
  delta: -1 | 1,
): LessonSlot | null {
  const slot = lessonSlot(course, target)
  if (slot === null) return null
  const { module, position, count } = slot
  if (delta === -1) {
    if (position > 0) return { module, position: position - 1 }
    if (module === -1) return null
    const previous = module - 1
    return { module: previous, position: endOf(course, previous, target) }
  }
  if (position < count - 1) return { module, position: position + 1 }
  const next = module + 1
  if (next >= course.modules.length) return null
  return { module: next, position: 0 }
}

/** Where a lesson is dropped: in `module`, before the lesson `before` (null: at its end). */
export interface DropPlace {
  module: number
  before: string | null
}

/** The slot a drop gives `target`; null when it lands where it is, or the place is not there. */
export function dropSlot(
  course: IndexedCourse,
  target: string,
  place: DropPlace,
): LessonSlot | null {
  const slot = lessonSlot(course, target)
  if (slot === null || !moduleExists(course, place.module)) return null
  const others = lessonsOf(course, place.module, target)
  let position: number
  if (place.before === null) {
    position = others.length
  } else if (sameTarget(place.before, target)) {
    return null
  } else {
    const before = place.before
    position = others.findIndex((item) => sameTarget(item, before))
    if (position === -1) return null
  }
  if (place.module === slot.module && position === slot.position) return null
  return { module: place.module, position }
}

/** A module one place up or down; null past either end. */
export function stepModule(
  course: IndexedCourse,
  index: number,
  delta: -1 | 1,
): { from: number; to: number } | null {
  const to = index + delta
  if (!moduleExists(course, index) || index < 0 || to < 0 || to >= course.modules.length) {
    return null
  }
  return { from: index, to }
}

/**
 * What removing module `index` does to its lessons (the vault keeps every lesson: they join the
 * module before, or the lessons before the first module): how many move, and the module that
 * takes them (null: before the first module). Null for a module that is not there.
 */
export function moduleRemoval(
  course: IndexedCourse,
  index: number,
): { lessons: number; into: string | null } | null {
  if (index < 0 || index >= course.modules.length) return null
  return {
    lessons: lessonsOf(course, index).length,
    into: index === 0 ? null : (course.modules[index - 1] ?? null),
  }
}
