import type { IndexedCourse, IndexedLesson } from '@/vault'
import { moduleKey } from './prefs'

// The topics beside a course as plain data: the lessons before the first module, then each module
// with its lessons, numbered in outline order, with the current one, what is done, what is still
// to write, which modules are open, and what a filter leaves. The sidebar only draws this.

export interface OutlineLesson {
  lesson: IndexedLesson
  /** Its place in the whole outline, from 1 ("Aula 3 de 20"). */
  number: number
  current: boolean
  /** In the outline but not written yet. */
  pending: boolean
}

export interface OutlineModule {
  /** Its index in the course's modules. */
  index: number
  title: string
  /** What its open state is remembered by. */
  key: string
  /** Its lessons shown (all of them, or those the filter leaves). */
  lessons: OutlineLesson[]
  /** Done out of all its lessons, whatever the filter shows. */
  done: number
  total: number
  /** It holds the current lesson. */
  current: boolean
  open: boolean
}

export interface Outline {
  /** Lessons written before the first module. */
  loose: OutlineLesson[]
  modules: OutlineModule[]
  done: number
  total: number
  filtering: boolean
  /** A filter that leaves nothing. */
  empty: boolean
}

export interface OutlineOptions {
  /** The current lesson's outline target; null on the course's presentation. */
  current: string | null
  /** Words typed in the filter; blank shows everything. */
  filter?: string
  /** Modules opened or closed by the person in this course, by module key. */
  opened?: Readonly<Record<string, boolean>>
}

/** Text compared without case or accents. */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR')
}

/** The filter's words; empty when blank. */
export function filterWords(filter: string): string[] {
  return foldText(filter)
    .split(/\s+/u)
    .filter((word) => word !== '')
}

function matches(text: string, words: readonly string[]): boolean {
  const folded = foldText(text)
  return words.every((word) => folded.includes(word))
}

/** Outline targets compared as the vault compares link targets: without case. */
export function sameTarget(a: string, b: string): boolean {
  return a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase()
}

/** Where a lesson sits in its course: its index in the outline, and its neighbours. */
export interface LessonPlace {
  lesson: IndexedLesson
  index: number
  previous: IndexedLesson | null
  next: IndexedLesson | null
}

export function lessonPlace(course: IndexedCourse, target: string): LessonPlace | null {
  const index = course.lessons.findIndex((lesson) => sameTarget(lesson.target, target))
  const lesson = course.lessons[index]
  if (lesson === undefined) return null
  return {
    lesson,
    index,
    previous: course.lessons[index - 1] ?? null,
    next: course.lessons[index + 1] ?? null,
  }
}

/** The module a lesson's outline target is in; null for a lesson before the first module. */
export function moduleOf(course: IndexedCourse, target: string): string | null {
  const place = lessonPlace(course, target)
  if (place === null || place.lesson.module < 0) return null
  return course.modules[place.lesson.module] ?? null
}

/**
 * The outline of a course as the sidebar shows it. A module is open as the person left it; one
 * they never touched opens when it holds the current lesson (on the presentation: the next one).
 * While filtering, every module with a lesson left is open, and a module whose name matches keeps
 * all its lessons.
 */
export function buildOutline(course: IndexedCourse, options: OutlineOptions): Outline {
  const words = filterWords(options.filter ?? '')
  const filtering = words.length > 0
  const focus = options.current ?? course.next?.target ?? null
  const items = course.lessons.map((lesson, at): OutlineLesson => ({
    lesson,
    number: at + 1,
    current: options.current !== null && sameTarget(lesson.target, options.current),
    pending: lesson.path === null,
  }))
  const shown = (item: OutlineLesson) => !filtering || matches(item.lesson.title, words)

  const loose = items.filter((item) => item.lesson.module < 0 && shown(item))
  const modules: OutlineModule[] = []
  course.modules.forEach((title, index) => {
    const all = items.filter((item) => item.lesson.module === index)
    const named = filtering && matches(title, words)
    const lessons = named ? all : all.filter(shown)
    if (filtering && lessons.length === 0 && !named) return
    const key = moduleKey(title)
    const holdsFocus = focus !== null && all.some((item) => sameTarget(item.lesson.target, focus))
    modules.push({
      index,
      title,
      key,
      lessons,
      done: all.filter((item) => item.lesson.done).length,
      total: all.length,
      current: all.some((item) => item.current),
      open: filtering ? true : (options.opened?.[key] ?? holdsFocus),
    })
  })
  return {
    loose,
    modules,
    done: course.done,
    total: course.total,
    filtering,
    empty: filtering && loose.length === 0 && modules.length === 0,
  }
}
