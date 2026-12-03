import { isVaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { extractActivities, type ActivityBlock } from './activities'
import { parseCourseCategory } from './course-category'
import {
  COURSE_FILE,
  COURSE_LIMITS,
  COURSE_TYPE,
  LANGUAGE_PATTERN,
  LESSON_TYPE,
  readOutline,
  resolveOutline,
  type CourseFacts,
  type CourseIssue,
  type LessonFacts,
  type LessonIssue,
  type OutlineEntry,
  type ResolvedOutlineEntry,
} from './course-format'
import { frontmatterFields, ownField, readFrontmatter } from './indexer/frontmatter'
import { createLinkResolver } from './links'
import { splitFrontmatter } from './notes'
import { joinPath, normalizePath } from './paths'

// Reading courses and lessons. Loads the YAML library: page code reaches it only through modules it
// loads on demand, or through the index worker.

const decoder = new TextDecoder('utf-8', { fatal: true })

function cleanText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim()
}

function shortText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = cleanText(value)
  return text === '' || text.length > max ? null : text
}

function typeIssue(data: Record<string, unknown>, expected: string): string | null {
  const type = ownField(data, 'type')
  if (type === undefined) return `no "type: ${expected}"`
  return type === expected ? null : `type is not "${expected}"`
}

function readId(raw: string | null, data: Record<string, unknown>): string | null {
  const id = readFrontmatter(raw).id
  if (id !== undefined) return id
  return ownField(data, 'id') === undefined ? null : ''
}

/**
 * What a course's frontmatter says, field by field: a field missing or of the wrong kind is
 * reported in `issues` and left out; nothing here throws on what the file holds. Missing `level`,
 * `language`, `origin` and `category` are normal; missing `type`, `id` and `title` are issues.
 */
export function readCourseFrontmatter(raw: string | null): CourseFacts {
  const facts: CourseFacts = { issues: [] }
  const issues = facts.issues
  const fields = frontmatterFields(raw)
  if ('problem' in fields) {
    issues.push({ field: 'frontmatter', message: fields.problem })
    return facts
  }
  const { data } = fields
  const wrongType = typeIssue(data, COURSE_TYPE)
  if (wrongType !== null) issues.push({ field: 'type', message: wrongType })

  const id = readId(raw, data)
  if (id === null) issues.push({ field: 'id', message: 'no id' })
  else if (id === '') issues.push({ field: 'id', message: 'the id is not usable text' })
  else facts.id = id

  const title = shortText(ownField(data, 'title'), COURSE_LIMITS.maxTitleLength)
  if (title !== null) facts.title = title
  else issues.push({ field: 'title', message: 'no title of 1 to 200 characters' })

  const level = ownField(data, 'level')
  const levelText = shortText(level, COURSE_LIMITS.maxLevelLength)
  if (levelText !== null) facts.level = levelText
  else if (level !== undefined && level !== null) {
    issues.push({ field: 'level', message: 'level is not short text' })
  }

  const language = ownField(data, 'language')
  if (typeof language === 'string' && LANGUAGE_PATTERN.test(language.trim())) {
    facts.language = language.trim()
  } else if (language !== undefined && language !== null) {
    issues.push({ field: 'language', message: 'language is not a language tag, as "pt" or "en"' })
  }

  const origin = ownField(data, 'origin')
  if (typeof origin === 'object' && origin !== null && !Array.isArray(origin)) {
    const by = shortText(ownField(origin, 'by'), COURSE_LIMITS.maxOriginLength)
    const at = shortText(ownField(origin, 'at'), 64)
    facts.origin = {}
    if (by !== null) facts.origin.by = by
    if (at !== null) facts.origin.at = at
  } else if (origin !== undefined && origin !== null) {
    issues.push({ field: 'origin', message: 'origin is not a set of fields (by, at)' })
  }

  // A category that cannot be read is reported and the course is listed without one.
  const category = ownField(data, 'category')
  const names = parseCourseCategory(category)
  if (names !== null) facts.category = names
  else if (category !== undefined && category !== null) {
    issues.push({
      field: 'category',
      message: 'category is not a path of 1 to 4 names, as "Backend/Python"',
    })
  }
  return facts
}

/** What a lesson's frontmatter says, field by field; never throws on what the file holds. */
export function readLessonFrontmatter(raw: string | null): LessonFacts {
  const facts: LessonFacts = { issues: [] }
  const issues = facts.issues
  const fields = frontmatterFields(raw)
  if ('problem' in fields) {
    issues.push({ field: 'frontmatter', message: fields.problem })
    return facts
  }
  const { data } = fields
  const wrongType = typeIssue(data, LESSON_TYPE)
  if (wrongType !== null) issues.push({ field: 'type', message: wrongType })
  const id = readId(raw, data)
  if (id === null) issues.push({ field: 'id', message: 'no id' })
  else if (id === '') issues.push({ field: 'id', message: 'the id is not usable text' })
  else facts.id = id
  const title = shortText(ownField(data, 'title'), COURSE_LIMITS.maxTitleLength)
  if (title !== null) facts.title = title
  else issues.push({ field: 'title', message: 'no title of 1 to 200 characters' })
  const course = ownField(data, 'course')
  const courseId = shortText(course, COURSE_LIMITS.maxIdLength)
  if (courseId !== null) facts.course = courseId
  else {
    issues.push({
      field: 'course',
      message: course === undefined ? 'no course' : 'course is not the id of a course',
    })
  }
  return facts
}

async function readTextFile(
  fs: VaultFS,
  path: VaultPath,
): Promise<{ text: string | null; stat: Stat }> {
  const { bytes, stat } = await fs.readBytes(path)
  try {
    return { text: decoder.decode(bytes), stat }
  } catch {
    return { text: null, stat }
  }
}

export interface Lesson extends LessonFacts {
  path: VaultPath
  stat: Stat
  /** The activity blocks of the body, positions relative to the body (after the frontmatter). */
  activities: ActivityBlock[]
}

/**
 * Reads a lesson: its frontmatter facts and its activity blocks. Throws VaultFsError('not-found')
 * when the file does not exist; a file that is not UTF-8 text gives a 'file' issue.
 */
export async function readLesson(fs: VaultFS, path: VaultPath): Promise<Lesson> {
  const normalized = normalizePath(path)
  const { text, stat } = await readTextFile(fs, normalized)
  if (text === null) {
    return {
      path: normalized,
      stat,
      issues: [{ field: 'file', message: 'the lesson is not UTF-8 text' }],
      activities: [],
    }
  }
  const { frontmatterRaw, body } = splitFrontmatter(text)
  return {
    path: normalized,
    stat,
    ...readLessonFrontmatter(frontmatterRaw),
    activities: extractActivities(body),
  }
}

export interface CourseLesson extends ResolvedOutlineEntry {
  /** The lesson's facts when its file exists; a file that cannot be read has a 'file' issue. */
  lesson?: LessonFacts & { stat: Stat }
}

export interface Course extends CourseFacts {
  /** 'courses/<folder>' */
  dir: VaultPath
  path: VaultPath
  stat: Stat
  modules: string[]
  /** Every lesson of the outline, in order; `path` null for a lesson not written yet. */
  lessons: CourseLesson[]
  /** The lessons of the outline whose file does not exist yet, in order. */
  pending: OutlineEntry[]
}

function lessonIssue(message: string): LessonIssue {
  return { field: 'file', message }
}

/**
 * Reads the course in `dir`: the facts of its course.md, its outline with each lesson resolved by
 * the vault's link rule (its own folder first), the facts of each lesson that exists, and the
 * lessons the outline names that do not exist yet. Throws VaultFsError('not-found') when there is
 * no course.md; broken content is reported in `issues`, never thrown.
 */
export async function readCourse(fs: VaultFS, dir: VaultPath): Promise<Course> {
  const folder = normalizePath(dir)
  const path = joinPath(folder, COURSE_FILE)
  const { text, stat } = await readTextFile(fs, path)
  if (text === null) {
    return {
      dir: folder,
      path,
      stat,
      issues: [{ field: 'file', message: 'course.md is not UTF-8 text' }],
      modules: [],
      lessons: [],
      pending: [],
    }
  }
  const { frontmatterRaw, body } = splitFrontmatter(text)
  const facts = readCourseFrontmatter(frontmatterRaw)
  const outline = readOutline(body)
  const files = (await fs.list('', { recursive: true }))
    .filter((entry) => entry.kind === 'file')
    .map((entry) => entry.path)
  const resolver = createLinkResolver(files)
  const resolved = resolveOutline(
    path,
    outline.lessons,
    (target, from) => resolver.resolve(target, from)?.path ?? null,
  )
  const issues: CourseIssue[] = [...facts.issues, ...outline.issues, ...resolved.issues]
  const lessons: CourseLesson[] = []
  for (const entry of resolved.lessons) {
    const lesson: CourseLesson = { ...entry }
    if (entry.path !== null) {
      try {
        const read = await readTextFile(fs, entry.path)
        lesson.lesson =
          read.text === null
            ? { stat: read.stat, issues: [lessonIssue('the lesson is not UTF-8 text')] }
            : {
                stat: read.stat,
                ...readLessonFrontmatter(splitFrontmatter(read.text).frontmatterRaw),
              }
      } catch (error) {
        if (!isVaultFsError(error, 'not-found')) throw error
        lesson.path = null
      }
    }
    lessons.push(lesson)
  }
  return {
    ...facts,
    issues,
    dir: folder,
    path,
    stat,
    modules: outline.modules,
    lessons,
    pending: lessons
      .filter((lesson) => lesson.path === null)
      .map(({ target, title, module, line }) =>
        title === undefined ? { target, module, line } : { target, title, module, line },
      ),
  }
}
