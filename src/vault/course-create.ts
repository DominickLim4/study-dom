import { ulid } from 'ulid'
import { formatCourseCategory, parseCourseCategory } from './course-category'
import {
  COURSES_DIR,
  COURSE_FILE,
  COURSE_LIMITS,
  COURSE_TYPE,
  LANGUAGE_PATTERN,
  LESSON_TYPE,
} from './course-format'
import { folderName } from './names'
import type { FolderPlan, PlannedFile } from './planned'
import { strings } from './strings'

// A course written by hand, from the guided screen: course.md with the presentation and the
// outline, and one lesson file per lesson, each starting from a friendly template. Pure text, no
// YAML library (page code may import this module): strings are written as JSON, which YAML reads.

export interface NewCourse {
  title: string
  /** As the person puts it: 'iniciante', 'intermediário'… */
  level?: string
  /** Its category as written: 'Backend/Python'. Empty or absent: none. */
  category?: string
  /** A short presentation: what the course teaches and for whom. One paragraph. */
  description?: string
  /** The language of the content, as a tag: 'pt', 'en', 'pt-BR'. Absent: not written. */
  language?: string
  /**
   * Who made the course and when, for a course written by someone else ({ by: 'generated' } for
   * a model): the course screen then says it may hold mistakes. Absent for a course written by hand.
   */
  origin?: { by: string; at: string }
  /** In order; each with its lessons in order. */
  modules: readonly { title: string; lessons: readonly { title: string }[] }[]
}

/** A value of a new course that cannot be written as asked. */
export class CourseInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CourseInputError'
  }
}

/** A course ready to be written: exactly the folder and files createPlannedFolder will make. */
export interface CoursePlan {
  plan: FolderPlan
  id: string
  /** Each lesson in outline order: its title, its module's index and its file in the folder. */
  lessons: { title: string; module: number; file: string; id: string }[]
}

const MAX_SLUG_LENGTH = 60

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

/** 'Busca binária!' → 'busca-binaria'; 'aula' when nothing is left. ASCII, so links never break. */
export function lessonSlug(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/u, '')
  return slug === '' ? strings.lessonSlug : slug
}

/** The file name of lesson `number` (1-based) of `count`: '01-busca-binaria.md'. */
export function lessonFileName(number: number, count: number, title: string): string {
  const width = Math.max(2, String(count).length)
  return `${String(number).padStart(width, '0')}-${lessonSlug(title)}.md`
}

/** Text a link's alias can hold: no '[', ']' or '|', one line. */
function aliasText(title: string): string {
  return oneLine(title.replace(/[[\]|]/gu, ' '))
}

/**
 * The presentation as one paragraph that cannot turn into outline: no heading, no list item, no
 * link between notes (each would change the course's modules or lessons).
 */
export function presentationText(description: string): string {
  const text = oneLine(description)
  if (text === '') return ''
  return text.replace(/\[\[/gu, '\\[\\[').replace(/^(#|[-*+]\s|\d{1,9}[.)]\s|>)/u, '\\$1')
}

function frontmatter(fields: [string, string][]): string {
  return `---\n${fields.map(([key, value]) => `${key}: ${value}`).join('\n')}\n---\n`
}

/**
 * The folder and files of a new course, without writing anything. Throws CourseInputError for a
 * title, level, module or lesson that cannot be written (empty, too long, no usable character),
 * and when there is no lesson at all.
 */
export function planCourse(input: NewCourse, now: Date = new Date()): CoursePlan {
  const title = oneLine(input.title)
  const stem = folderName(title)
  if (title === '' || stem === null) {
    throw new CourseInputError('the title has no character a folder name can hold')
  }
  if (title.length > COURSE_LIMITS.maxTitleLength) {
    throw new CourseInputError(`the title is longer than ${String(COURSE_LIMITS.maxTitleLength)}`)
  }
  const level = oneLine(input.level ?? '')
  if (level.length > COURSE_LIMITS.maxLevelLength) {
    throw new CourseInputError(`the level is longer than ${String(COURSE_LIMITS.maxLevelLength)}`)
  }
  const language = (input.language ?? '').trim()
  if (language !== '' && !LANGUAGE_PATTERN.test(language)) {
    throw new CourseInputError('the language is not a tag such as "pt" or "pt-BR"')
  }
  const origin =
    input.origin === undefined
      ? null
      : { by: oneLine(input.origin.by), at: oneLine(input.origin.at) }
  if (
    origin !== null &&
    (origin.by === '' ||
      origin.by.length > COURSE_LIMITS.maxOriginLength ||
      origin.at.length > COURSE_LIMITS.maxOriginLength)
  ) {
    throw new CourseInputError(
      `the origin needs a "by" of 1 to ${String(COURSE_LIMITS.maxOriginLength)} characters`,
    )
  }
  const categoryText = (input.category ?? '').trim()
  const category = categoryText === '' ? null : parseCourseCategory(categoryText)
  if (categoryText !== '' && category === null) {
    throw new CourseInputError('the category is not a path of 1 to 4 names, as "Backend/Python"')
  }
  if (input.modules.length > COURSE_LIMITS.maxModules) {
    throw new CourseInputError(`more than ${String(COURSE_LIMITS.maxModules)} modules`)
  }
  const count = input.modules.reduce((sum, module) => sum + module.lessons.length, 0)
  if (count === 0) throw new CourseInputError('the course has no lesson')
  if (count > COURSE_LIMITS.maxLessons) {
    throw new CourseInputError(`more than ${String(COURSE_LIMITS.maxLessons)} lessons`)
  }

  const time = now.getTime()
  const id = ulid(time)
  const lessons: CoursePlan['lessons'] = []
  const outline: string[] = []
  input.modules.forEach((module, index) => {
    const name = oneLine(module.title)
    if (name === '') throw new CourseInputError(`module ${String(index + 1)} has no title`)
    outline.push('', `## ${name}`, '')
    for (const lesson of module.lessons) {
      const lessonTitle = oneLine(lesson.title)
      if (aliasText(lessonTitle) === '') {
        throw new CourseInputError(`a lesson of module ${String(index + 1)} has no title`)
      }
      if (lessonTitle.length > COURSE_LIMITS.maxTitleLength) {
        throw new CourseInputError(
          `a lesson title is longer than ${String(COURSE_LIMITS.maxTitleLength)}`,
        )
      }
      const file = lessonFileName(lessons.length + 1, count, lessonTitle)
      lessons.push({ title: lessonTitle, module: index, file, id: ulid(time) })
      outline.push(`- [[${file.slice(0, -'.md'.length)}|${aliasText(lessonTitle)}]]`)
    }
  })

  const courseFields: [string, string][] = [
    ['type', COURSE_TYPE],
    ['id', id],
    ['title', JSON.stringify(title)],
  ]
  if (level !== '') courseFields.push(['level', JSON.stringify(level)])
  if (language !== '') courseFields.push(['language', JSON.stringify(language)])
  if (origin !== null) {
    courseFields.push([
      'origin',
      `{ by: ${JSON.stringify(origin.by)}, at: ${JSON.stringify(origin.at)} }`,
    ])
  }
  if (category !== null)
    courseFields.push(['category', JSON.stringify(formatCourseCategory(category))])
  const presentation = presentationText(input.description ?? '')
  const courseText = `${frontmatter(courseFields)}${presentation}${presentation === '' ? '' : '\n'}${outline
    .slice(presentation === '' ? 1 : 0)
    .join('\n')}\n`

  const files: PlannedFile[] = [{ name: COURSE_FILE, text: courseText }]
  for (const lesson of lessons) {
    files.push({
      name: lesson.file,
      text: `${frontmatter([
        ['type', LESSON_TYPE],
        ['id', lesson.id],
        ['course', id],
        ['title', JSON.stringify(lesson.title)],
      ])}${strings.lessonTemplate}`,
    })
  }
  return { plan: { parent: COURSES_DIR, stem, files }, id, lessons }
}
