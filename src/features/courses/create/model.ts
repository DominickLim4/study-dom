import { folderName, parseCourseCategory, type NewCourse } from '@/vault'

// What the course guide holds while "Escrever eu mesmo" is filled in, and how it becomes the
// vault's NewCourse. Pure: the checks the guide shows and the input it writes come from here.

export type CourseWay = 'write' | 'ai' | 'import'

export interface LessonRow {
  key: string
  title: string
}

export interface ModuleRow {
  key: string
  title: string
  lessons: LessonRow[]
}

export interface WrittenCourse {
  title: string
  level: string
  /** As typed: 'Backend/Python'; empty for none. */
  category: string
  description: string
  modules: ModuleRow[]
}

export interface CourseDraft {
  way: CourseWay | null
  /** 0: choosing the way; then the steps of that way. */
  step: number
  course: WrittenCourse
  nextKey: number
}

export function emptyCourseDraft(): CourseDraft {
  return {
    way: null,
    step: 0,
    course: {
      title: '',
      level: '',
      category: '',
      description: '',
      modules: [{ key: 'm1', title: 'Módulo 1', lessons: [{ key: 'l2', title: '' }] }],
    },
    nextKey: 3,
  }
}

/** Something typed in "Escrever eu mesmo", or a way chosen past its first step. */
export function isCourseDraftDirty(draft: CourseDraft): boolean {
  const { course } = draft
  return (
    course.title.trim() !== '' ||
    course.description.trim() !== '' ||
    course.modules.some((module) => module.lessons.some((lesson) => lesson.title.trim() !== '')) ||
    (draft.way === 'ai' && draft.step > 1)
  )
}

export function courseTitleError(course: WrittenCourse, message: string): string | null {
  return folderName(course.title) === null ? message : null
}

/** The category typed, when it is not one the vault can write ('a//b'); empty is fine. */
export function courseCategoryError(course: WrittenCourse, message: string): string | null {
  const category = course.category.trim()
  return category === '' || parseCourseCategory(category) !== null ? null : message
}

export interface OutlineProblems {
  /** Module keys without a name. */
  modules: Set<string>
  /** Lesson keys without a name. */
  lessons: Set<string>
  /** No lesson at all. */
  empty: boolean
}

export function outlineProblems(course: WrittenCourse): OutlineProblems {
  const problems: OutlineProblems = { modules: new Set(), lessons: new Set(), empty: true }
  for (const module of course.modules) {
    if (module.title.trim() === '') problems.modules.add(module.key)
    for (const lesson of module.lessons) {
      problems.empty = false
      if (lesson.title.replace(/[[\]|]/gu, '').trim() === '') problems.lessons.add(lesson.key)
    }
  }
  return problems
}

export function hasOutlineProblems(problems: OutlineProblems): boolean {
  return problems.empty || problems.modules.size > 0 || problems.lessons.size > 0
}

/** The vault's input: modules without lessons are left out. */
export function newCourseOf(course: WrittenCourse): NewCourse {
  return {
    title: course.title.trim(),
    ...(course.level.trim() === '' ? {} : { level: course.level.trim() }),
    ...(course.category.trim() === '' ? {} : { category: course.category.trim() }),
    ...(course.description.trim() === '' ? {} : { description: course.description }),
    modules: course.modules
      .filter((module) => module.lessons.length > 0)
      .map((module) => ({
        title: module.title.trim(),
        lessons: module.lessons.map((lesson) => ({ title: lesson.title.trim() })),
      })),
  }
}

/** `list` with the item at `from` moved to `to`. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  const [item] = next.splice(from, 1)
  if (item !== undefined) next.splice(to, 0, item)
  return next
}
