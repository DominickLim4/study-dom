import type { VaultPath } from '@/platform/types'
import { basename, pathKey } from './paths'
import { scanBody, type WikiLink } from './scan'

// The format of courses, without the YAML library (page code may import this module; reading the
// frontmatter of a course or lesson is in courses.ts, which loads it).
//
//   courses/<course>/course.md      type: course, id, title, level, language, origin {by, at},
//                                   category ('Backend/Python', optional)
//                                   body: presentation, then the outline: '## module' headings and
//                                   '- [[lesson]]' items, in order
//   courses/<course>/NN-<lesson>.md type: lesson, id, course: <the course's id>, title
//   courses/<course>/assets/…       images the lessons show

export const COURSES_DIR = 'courses'
export const COURSE_FILE = 'course.md'
export const COURSE_ASSETS_DIR = 'assets'
export const COURSE_TYPE = 'course'
export const LESSON_TYPE = 'lesson'

/** The frontmatter fields of each, in the order the app writes them. */
export const COURSE_FIELDS = [
  'type',
  'id',
  'title',
  'level',
  'language',
  'origin',
  'category',
] as const
export const LESSON_FIELDS = ['type', 'id', 'course', 'title'] as const

export const COURSE_LIMITS = {
  maxTitleLength: 200,
  maxLevelLength: 50,
  maxOriginLength: 100,
  maxIdLength: 128,
  /** Lessons in one outline; the rest are reported. */
  maxLessons: 500,
  maxModules: 100,
} as const

/** A language tag: 'pt', 'en', 'pt-BR'. */
export const LANGUAGE_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u

/** True for 'courses/<one folder>/course.md', compared as the vault compares names. */
export function isCoursePath(path: VaultPath): boolean {
  const parts = path.split('/')
  return (
    parts.length === 3 &&
    pathKey(parts[0] ?? '') === COURSES_DIR &&
    pathKey(parts[2] ?? '') === COURSE_FILE
  )
}

/** 'courses/<folder>' for a path inside a course folder (not the folder itself), else null. */
export function courseDirOf(path: VaultPath): VaultPath | null {
  const parts = path.split('/')
  if (parts.length < 3 || pathKey(parts[0] ?? '') !== COURSES_DIR) return null
  return parts.slice(0, 2).join('/')
}

/** A field of a course.md that is missing or could not be used; the rest is read anyway. */
export interface CourseIssue {
  field:
    | 'file'
    | 'frontmatter'
    | 'type'
    | 'id'
    | 'title'
    | 'level'
    | 'language'
    | 'origin'
    | 'category'
    | 'outline'
  message: string
}

/** What could be read from the frontmatter of a course.md. */
export interface CourseFacts {
  id?: string
  title?: string
  level?: string
  /** A language tag, as 'pt' or 'en'. */
  language?: string
  /** Who made the course and when, as written. */
  origin?: { by?: string; at?: string }
  /** Its category's names, widest first ('Backend/Python' → ['Backend', 'Python']). */
  category?: string[]
  issues: CourseIssue[]
}

export interface LessonIssue {
  field: 'file' | 'frontmatter' | 'type' | 'id' | 'title' | 'course'
  message: string
}

/** What could be read from the frontmatter of a lesson. */
export interface LessonFacts {
  id?: string
  title?: string
  /** The id of the course the lesson belongs to. */
  course?: string
  issues: LessonIssue[]
}

/** A lesson the outline names: the target of its link, in outline order. */
export interface OutlineEntry {
  /** The link target as written: a file name without '.md'. */
  target: string
  /** The link's alias, the lesson's title before the lesson exists. */
  title?: string
  /** Index in `modules`; -1 before the first module heading. */
  module: number
  /** 0-based line of the item in the course body. */
  line: number
}

export interface CourseOutline {
  /** The '## ' headings of the body, in order. */
  modules: string[]
  /** The 0-based body line of each module's heading, in the order of `modules`. */
  moduleLines: number[]
  lessons: OutlineEntry[]
  /** Items naming a target an earlier item already took: left out of `lessons` and reported. */
  repeated: OutlineEntry[]
  issues: CourseIssue[]
}

const MODULE_HEADING = /^ {0,3}## +(.*?)(?: +#+)? *$/u
const LIST_MARKER = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/u

/**
 * The outline of a course body: its '## ' headings are the modules, and every list item that
 * starts with a wikilink ('- [[01-intro]]', '1. [[01-intro|Introdução]]') is a lesson, in order.
 * Code blocks are skipped; links elsewhere in the text are not lessons. A target named twice is
 * kept once and reported. Never throws.
 */
export function readOutline(body: string): CourseOutline {
  const scan = scanBody(body)
  const linkAt = new Map<number, WikiLink>()
  for (const { link } of scan.links) linkAt.set(link.start, link)
  const outline: CourseOutline = {
    modules: [],
    moduleLines: [],
    lessons: [],
    repeated: [],
    issues: [],
  }
  const seen = new Set<string>()
  let fence = 0
  let tooManyModules = false
  let start = body.startsWith('﻿') ? 1 : 0
  for (let line = 0; start <= body.length; line++) {
    const newline = body.indexOf('\n', start)
    const end = newline === -1 ? body.length : newline
    const text = body.slice(start, body[end - 1] === '\r' ? end - 1 : end)
    while ((scan.fences[fence]?.end ?? Infinity) <= start) fence++
    const block = scan.fences[fence]
    const inFence = block !== undefined && block.start <= start
    if (!inFence) {
      const heading = MODULE_HEADING.exec(text)
      const marker = LIST_MARKER.exec(text)
      const link = marker === null ? undefined : linkAt.get(start + marker[0].length)
      if (heading !== null) {
        if (outline.modules.length < COURSE_LIMITS.maxModules) {
          outline.modules.push((heading[1] ?? '').trim())
          outline.moduleLines.push(line)
        } else if (!tooManyModules) {
          tooManyModules = true
          outline.issues.push({
            field: 'outline',
            message: 'too many modules; later lessons stay in the last one',
          })
        }
      } else if (link !== undefined && !link.embed && link.target !== '') {
        const key = pathKey(link.target)
        if (seen.has(key)) {
          outline.repeated.push({ target: link.target, module: outline.modules.length - 1, line })
          outline.issues.push({
            field: 'outline',
            message: `"${link.target}" is in the outline more than once`,
          })
        } else if (outline.lessons.length === COURSE_LIMITS.maxLessons) {
          outline.issues.push({
            field: 'outline',
            message: 'too many lessons; the rest are left out',
          })
          break
        } else {
          seen.add(key)
          const entry: OutlineEntry = {
            target: link.target,
            module: outline.modules.length - 1,
            line,
          }
          const title = link.alias?.trim()
          if (title !== undefined && title !== '') entry.title = title
          outline.lessons.push(entry)
        }
      }
    }
    if (newline === -1) break
    start = newline + 1
  }
  if (outline.lessons.length === 0) {
    outline.issues.push({ field: 'outline', message: 'the outline names no lesson' })
  }
  return outline
}

/** The link target of a lesson file: its name without '.md'. */
export function lessonTarget(path: VaultPath): string {
  const name = basename(path)
  return name.toLowerCase().endsWith('.md') ? name.slice(0, -'.md'.length) : name
}

export interface ResolvedOutlineEntry extends OutlineEntry {
  /** The lesson's file, or null when it does not exist yet (a pending lesson). */
  path: VaultPath | null
}

/**
 * The file of each outline entry of the course at `coursePath`, by the vault's link rule, except
 * that a plain name is first looked for in the course's own folder: two courses with a lesson of
 * the same name each find their own. An entry that resolves to the course itself, or to a file an
 * earlier entry already took, is left out and reported.
 */
export function resolveOutline(
  coursePath: VaultPath,
  lessons: readonly OutlineEntry[],
  resolve: (target: string, from: VaultPath) => VaultPath | null,
): { lessons: ResolvedOutlineEntry[]; issues: CourseIssue[] } {
  const taken = new Set<string>()
  const issues: CourseIssue[] = []
  const resolved: ResolvedOutlineEntry[] = []
  for (const entry of lessons) {
    const own = entry.target.includes('/') ? null : resolve(`./${entry.target}`, coursePath)
    const path = own ?? resolve(entry.target, coursePath)
    if (path !== null && pathKey(path) === pathKey(coursePath)) {
      issues.push({ field: 'outline', message: `"${entry.target}" is the course itself` })
    } else if (path !== null && taken.has(pathKey(path))) {
      issues.push({ field: 'outline', message: `"${entry.target}" names a lesson already listed` })
    } else {
      if (path !== null) taken.add(pathKey(path))
      resolved.push({ ...entry, path })
    }
  }
  return { lessons: resolved, issues }
}
