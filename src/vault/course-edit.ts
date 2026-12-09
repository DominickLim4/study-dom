import { ulid } from 'ulid'
import { isVaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { lessonFileName } from './course-create'
import { COURSE_FILE, LESSON_TYPE, isCoursePath, lessonTarget, readOutline } from './course-format'
import {
  editOutline,
  restoreLessonLines,
  withCourseInfo,
  type CourseEditRefusal,
  type CourseInfoChange,
  type OutlineEdit,
  type OutlineEditResult,
  type RemovedItem,
} from './course-outline-edit'
import { frontmatterKeyValue, frontmatterYamlOf, setFrontmatterText } from './frontmatter-edit'
import { createLinkResolver } from './links'
import { createWithUniqueName, firstFreeName, splitExtension } from './names'
import { splitFrontmatter } from './notes'
import { dirname, joinPath, normalizePath, pathKey } from './paths'
import { strings } from './strings'
import { moveToTrash, restoreFromTrash, type TrashItem } from './trash'

// Editing a course's structure in the vault: each operation reads course.md (and the lesson it
// touches), changes only the lines it must (see course-outline-edit.ts) and writes each file only
// over exactly the version it read (`ifUnchanged`). A file that changed in between is never
// written over: the operation stops with `conflict` and says which files it had already changed.
// Pure text, no YAML library.

/** Options of every operation. */
export interface CourseEditOptions {
  /**
   * The stat of course.md the caller's view was made from (the index's size and mtime): when the
   * file is no longer that version, nothing is written and the result is `conflict`.
   */
  expected?: Stat
}

/** Files an operation had already written when it stopped. */
interface Changed {
  changed?: VaultPath[]
}

export type CourseEditFailure =
  /** `path` changed since it was read (or since `expected`): nothing more was written. */
  | ({ kind: 'conflict'; path: VaultPath } & Changed)
  /** No file at `path` (the course, or the lesson it names): nothing more was written. */
  | ({ kind: 'missing'; path: VaultPath } & Changed)
  | ({ kind: 'refused'; reason: CourseEditRefusal } & Changed)

/** What an operation did: `stat` is course.md's after it. */
export type CourseEditResult<T extends object = object> =
  ({ kind: 'saved'; stat: Stat } & T) | CourseEditFailure

const sameStat = (a: Stat, b: Stat) => a.size === b.size && a.mtime === b.mtime

/** 'courses/<folder>/course.md' for a course folder `dir`, else null (any other path). */
function coursePathOf(dir: VaultPath): VaultPath | null {
  try {
    const path = joinPath(normalizePath(dir), COURSE_FILE)
    return isCoursePath(path) ? path : null
  } catch {
    return null
  }
}

async function readFile(
  fs: VaultFS,
  path: VaultPath,
): Promise<{ text: string; stat: Stat } | null> {
  try {
    return await fs.readText(path)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return null
    throw error
  }
}

/** Writes over exactly `read`; a change in between is a conflict, a file gone is missing. */
async function writeOver(
  fs: VaultFS,
  path: VaultPath,
  text: string,
  read: Stat,
): Promise<Stat | CourseEditFailure> {
  try {
    return await fs.write(path, text, { ifUnchanged: read })
  } catch (error) {
    if (isVaultFsError(error, 'changed') || isVaultFsError(error, 'exists')) {
      return { kind: 'conflict', path }
    }
    if (isVaultFsError(error, 'not-found')) return { kind: 'missing', path }
    throw error
  }
}

function isFailure(value: Stat | CourseEditFailure): value is CourseEditFailure {
  return 'kind' in value
}

function withChanged(failure: CourseEditFailure, changed: VaultPath[]): CourseEditFailure {
  return changed.length === 0 ? failure : { ...failure, changed }
}

/** course.md as read, or why the operation cannot go on. */
async function readCourseFile(
  fs: VaultFS,
  dir: VaultPath,
  options: CourseEditOptions,
): Promise<{ path: VaultPath; text: string; stat: Stat } | CourseEditFailure> {
  const path = coursePathOf(dir)
  if (path === null) return { kind: 'missing', path: dir }
  const read = await readFile(fs, path)
  if (read === null) return { kind: 'missing', path }
  if (options.expected !== undefined && !sameStat(options.expected, read.stat)) {
    return { kind: 'conflict', path }
  }
  return { path, ...read }
}

/** Reads course.md, applies `edit` to its text and writes the result over the version read. */
async function editCourse(
  fs: VaultFS,
  dir: VaultPath,
  options: CourseEditOptions,
  edit: (text: string) => OutlineEditResult | { ok: true; text: string; changed: boolean },
): Promise<CourseEditResult> {
  const course = await readCourseFile(fs, dir, options)
  if ('kind' in course) return course
  const edited = edit(course.text)
  if (!edited.ok) return { kind: 'refused', reason: edited.reason }
  if (!edited.changed) return { kind: 'saved', stat: course.stat }
  const stat = await writeOver(fs, course.path, edited.text, course.stat)
  return isFailure(stat) ? stat : { kind: 'saved', stat }
}

/**
 * The file an outline target names, as the course reads it: in the course's own folder first,
 * then by the vault's link rule. Null for a lesson not written yet.
 */
async function lessonFile(
  fs: VaultFS,
  coursePath: VaultPath,
  target: string,
): Promise<VaultPath | null> {
  const dir = dirname(coursePath)
  if (!target.includes('/')) {
    const wanted = [pathKey(joinPath(dir, `${target}.md`)), pathKey(joinPath(dir, target))]
    const own = (await fs.list(dir)).filter((entry) => entry.kind === 'file')
    for (const key of wanted) {
      const found = own.find((entry) => pathKey(entry.path) === key)
      if (found !== undefined && pathKey(found.path) !== pathKey(coursePath)) return found.path
    }
  }
  const files = (await fs.list('', { recursive: true }))
    .filter((entry) => entry.kind === 'file')
    .map((entry) => entry.path)
  const resolved = createLinkResolver(files).resolve(target, coursePath)?.path ?? null
  return resolved === null || pathKey(resolved) === pathKey(coursePath) ? null : resolved
}

function isInside(path: VaultPath, dir: VaultPath): boolean {
  return pathKey(path).startsWith(`${pathKey(dir)}/`)
}

function outlineEntry(text: string, target: string) {
  const outline = readOutline(splitFrontmatter(text).body)
  const entry =
    outline.lessons.find((lesson) => lesson.target === target) ??
    outline.lessons.find((lesson) => pathKey(lesson.target) === pathKey(target))
  if (entry === undefined) return null
  const position = outline.lessons.filter((lesson) => lesson.module === entry.module).indexOf(entry)
  return { entry, position }
}

// ---- lessons ------------------------------------------------------------------------------------

/** A new lesson: its title, its module (-1: before the first module) and position in it. */
export interface NewCourseLesson {
  title: string
  module: number
  position: number
}

export type AddLessonResult =
  { kind: 'saved'; stat: Stat; path: VaultPath; target: string } | CourseEditFailure

function lessonText(id: string, courseId: string, title: string): string {
  return [
    '---',
    `type: ${LESSON_TYPE}`,
    `id: ${id}`,
    `course: ${frontmatterYamlOf(courseId)}`,
    `title: ${JSON.stringify(title)}`,
    '---',
    strings.lessonTemplate,
  ].join('\n')
}

/**
 * Creates a lesson: first its file in the course folder (`NN-slug.md`, NN the lesson's number in
 * the outline, the next free name when taken) from the lesson template, then its item in the
 * outline. Nothing is created when the item would be refused. When course.md changed between
 * the two steps, the file stays and the result (`conflict`) lists it in `changed`: the caller can
 * link it with linkCourseLesson or move it to the trash, and nothing is left without saying so.
 */
export async function addCourseLesson(
  fs: VaultFS,
  dir: VaultPath,
  lesson: NewCourseLesson,
  options: CourseEditOptions = {},
  now: Date = new Date(),
): Promise<AddLessonResult> {
  const course = await readCourseFile(fs, dir, options)
  if ('kind' in course) return course
  const courseId = frontmatterKeyValue(course.text, 'id')
  if (courseId === null) return { kind: 'refused', reason: 'course-id' }
  const folder = dirname(course.path)
  const count = readOutline(splitFrontmatter(course.text).body).lessons.length + 1
  const name = splitExtension(lessonFileName(count, count, lesson.title))
  const insert = (target: string): OutlineEdit => ({
    op: 'insert-lesson',
    target,
    title: lesson.title,
    module: lesson.module,
    position: lesson.position,
  })
  const planned = editOutline(
    course.text,
    insert(lessonTarget(await firstFreeName(fs, folder, name))),
  )
  if (!planned.ok) return { kind: 'refused', reason: planned.reason }

  const title = lesson.title.replace(/\s+/gu, ' ').trim()
  const text = lessonText(ulid(now.getTime()), courseId, title)
  const path = await createWithUniqueName(fs, folder, name, async (candidate) => {
    await fs.write(candidate, text, { ifUnchanged: null })
    return candidate
  })
  const target = lessonTarget(path)
  const edited = editOutline(course.text, insert(target))
  if (!edited.ok) return { kind: 'refused', reason: edited.reason, changed: [path] }
  const stat = await writeOver(fs, course.path, edited.text, course.stat)
  if (isFailure(stat)) return withChanged(stat, [path])
  return { kind: 'saved', stat, path, target }
}

/**
 * Adds a pending lesson: only its item in the outline (`[[NN-slug|title]]`, NN the lesson's
 * number in the outline, a name no file in the course folder has), with no file yet. course.md is
 * written over exactly the version read; a change in between is a `conflict` and nothing is
 * written. Its file can be written afterwards (writeCourseLessonFile, or a package with that one
 * lesson); until then the course shows it as pending, as any lesson not written yet.
 */
export async function addPendingCourseLesson(
  fs: VaultFS,
  dir: VaultPath,
  lesson: NewCourseLesson,
  options: CourseEditOptions = {},
): Promise<CourseEditResult<{ target: string }>> {
  const course = await readCourseFile(fs, dir, options)
  if ('kind' in course) return course
  if (frontmatterKeyValue(course.text, 'id') === null)
    return { kind: 'refused', reason: 'course-id' }
  const count = readOutline(splitFrontmatter(course.text).body).lessons.length + 1
  const name = splitExtension(lessonFileName(count, count, lesson.title))
  const target = lessonTarget(await firstFreeName(fs, dirname(course.path), name))
  const edited = editOutline(course.text, {
    op: 'insert-lesson',
    target,
    title: lesson.title,
    module: lesson.module,
    position: lesson.position,
  })
  if (!edited.ok) return { kind: 'refused', reason: edited.reason }
  const stat = await writeOver(fs, course.path, edited.text, course.stat)
  return isFailure(stat) ? stat : { kind: 'saved', stat, target }
}

/**
 * Writes the file of a lesson the outline names but that has none yet (a pending lesson):
 * '<target>.md' in the course folder, from the lesson template, titled `title`. The outline is not
 * touched: its link now resolves to the new file. Refused ('invalid') for a target that is not a
 * plain file name, 'not-found' for one the outline does not name, and 'invalid' when the lesson
 * already has a file (or one appeared meanwhile: never written over).
 */
export async function writeCourseLessonFile(
  fs: VaultFS,
  dir: VaultPath,
  lesson: { target: string; title: string },
  now: Date = new Date(),
): Promise<{ kind: 'saved'; path: VaultPath } | CourseEditFailure> {
  const course = await readCourseFile(fs, dir, {})
  if ('kind' in course) return course
  const { target } = lesson
  if (target === '' || /[\\/]/u.test(target) || target.startsWith('.')) {
    return { kind: 'refused', reason: 'invalid' }
  }
  if (outlineEntry(course.text, target) === null) return { kind: 'refused', reason: 'not-found' }
  if ((await lessonFile(fs, course.path, target)) !== null) {
    return { kind: 'refused', reason: 'invalid' }
  }
  const courseId = frontmatterKeyValue(course.text, 'id')
  if (courseId === null) return { kind: 'refused', reason: 'course-id' }
  let path: VaultPath
  try {
    path = joinPath(dirname(course.path), `${target}.md`)
  } catch {
    return { kind: 'refused', reason: 'invalid' }
  }
  const title = lesson.title.replace(/\s+/gu, ' ').trim()
  try {
    await fs.write(path, lessonText(ulid(now.getTime()), courseId, title), { ifUnchanged: null })
  } catch (error) {
    if (isVaultFsError(error, 'exists')) return { kind: 'refused', reason: 'invalid' }
    if (isVaultFsError(error, 'invalid-path')) return { kind: 'refused', reason: 'invalid' }
    throw error
  }
  return { kind: 'saved', path }
}

/**
 * Links a lesson file that is already in the course folder (one addCourseLesson created but could
 * not link) at `position` of `module`, titled `title`. Refused ('invalid') for a file elsewhere.
 */
export async function linkCourseLesson(
  fs: VaultFS,
  dir: VaultPath,
  lesson: NewCourseLesson & { path: VaultPath },
  options: CourseEditOptions = {},
): Promise<CourseEditResult<{ target: string }>> {
  const coursePath = coursePathOf(dir)
  if (coursePath === null) return { kind: 'missing', path: dir }
  let path: VaultPath
  try {
    path = normalizePath(lesson.path)
  } catch {
    return { kind: 'refused', reason: 'invalid' }
  }
  if (
    pathKey(dirname(path)) !== pathKey(dirname(coursePath)) ||
    !path.toLowerCase().endsWith('.md') ||
    pathKey(path) === pathKey(coursePath)
  ) {
    return { kind: 'refused', reason: 'invalid' }
  }
  if ((await fs.stat(path)) === null) return { kind: 'missing', path }
  const target = lessonTarget(path)
  const result = await editCourse(fs, dir, options, (text) =>
    editOutline(text, {
      op: 'insert-lesson',
      target,
      title: lesson.title,
      module: lesson.module,
      position: lesson.position,
    }),
  )
  return result.kind === 'saved' ? { ...result, target } : result
}

/**
 * Gives a lesson a new title: the `title` line of its file's frontmatter (only for a file that
 * says `type: lesson`) and the title in its outline link. The file name, and so its target and
 * every link to it, stay as they are. The lesson is written first; when course.md changed after
 * it, the result is `conflict` with the lesson in `changed` (its title, the one shown, is new).
 */
export async function renameCourseLesson(
  fs: VaultFS,
  dir: VaultPath,
  change: { target: string; title: string },
  options: CourseEditOptions = {},
): Promise<CourseEditResult<{ lesson: VaultPath | null }>> {
  const course = await readCourseFile(fs, dir, options)
  if ('kind' in course) return course
  const retitle: OutlineEdit = { op: 'retitle-lesson', target: change.target, title: change.title }
  const planned = editOutline(course.text, retitle)
  if (!planned.ok) return { kind: 'refused', reason: planned.reason }
  const path = await lessonFile(fs, course.path, change.target)
  const changed: VaultPath[] = []
  if (path !== null) {
    const read = await readFile(fs, path)
    if (read !== null && frontmatterKeyValue(read.text, 'type') === LESSON_TYPE) {
      const title = change.title.replace(/\s+/gu, ' ').trim()
      const edited = setFrontmatterText(read.text, 'title', title)
      if (!edited.ok) return { kind: 'refused', reason: 'frontmatter' }
      if (edited.changed) {
        const stat = await writeOver(fs, path, edited.text, read.stat)
        if (isFailure(stat)) return stat
        changed.push(path)
      }
    }
  }
  if (!planned.changed) return { kind: 'saved', stat: course.stat, lesson: path }
  const stat = await writeOver(fs, course.path, planned.text, course.stat)
  if (isFailure(stat)) return withChanged(stat, changed)
  return { kind: 'saved', stat, lesson: path }
}

/** Moves a lesson's item (with the indented text under it) to `position` among `module`'s. */
export function moveCourseLesson(
  fs: VaultFS,
  dir: VaultPath,
  move: { target: string; module: number; position: number },
  options: CourseEditOptions = {},
): Promise<CourseEditResult> {
  return editCourse(fs, dir, options, (text) => editOutline(text, { op: 'move-lesson', ...move }))
}

/** What removeCourseLesson did with the lesson's file. */
export type RemovedLessonFile =
  | { kind: 'trashed'; path: VaultPath; trash: TrashItem }
  /**
   * Left where it is: outside: not in the course's folder (another note the outline linked);
   * not-a-lesson: its frontmatter does not say `type: lesson`; other-course: it names another
   * course.
   */
  | { kind: 'kept'; path: VaultPath; reason: 'outside' | 'not-a-lesson' | 'other-course' }
  /** The lesson had no file (pending), or it was gone before it could be moved. */
  | { kind: 'none' }

/** What undoRemoveCourseLesson needs to put a removed lesson back. */
export interface RemovedLesson {
  dir: VaultPath
  item: RemovedItem
  /** course.md's stat right after the removal: still that, the lines go back byte for byte. */
  stat: Stat
  file: RemovedLessonFile
}

/**
 * Whether the file at `path` (holding `text`) is the course's own lesson: in the course's folder,
 * `type: lesson`, and `course` naming this course's id (for a course without an id, no `course` at
 * all). Null when it is; otherwise why it must be left where it is. Only a course's own lesson is
 * moved to the trash with its item, or has its title or text changed for it.
 */
export function lessonOwnership(
  course: { path: VaultPath; text: string },
  path: VaultPath,
  text: string,
): Extract<RemovedLessonFile, { kind: 'kept' }> | null {
  if (!isInside(path, dirname(course.path))) return { kind: 'kept', path, reason: 'outside' }
  if (frontmatterKeyValue(text, 'type') !== LESSON_TYPE) {
    return { kind: 'kept', path, reason: 'not-a-lesson' }
  }
  // A course without an id cannot claim a lesson that names a course: it may be another's.
  const courseId = frontmatterKeyValue(course.text, 'id')
  const owner = frontmatterKeyValue(text, 'course')
  if (courseId === null ? owner !== null : owner !== courseId) {
    return { kind: 'kept', path, reason: 'other-course' }
  }
  return null
}

/**
 * The file an outline target of the course at `coursePath` names, as the course reads it (its own
 * folder first, then the vault's link rule); null for a lesson not written yet.
 */
export function courseLessonFile(
  fs: VaultFS,
  coursePath: VaultPath,
  target: string,
): Promise<VaultPath | null> {
  return lessonFile(fs, coursePath, target)
}

/**
 * Removes a lesson: its item (and the indented text under it) leaves the outline, then its file
 * goes to the trash, but only a file that is this course's lesson (in its folder, `type: lesson`,
 * `course` naming this course's id, or, for a course without an id, no `course` at all): any other
 * note the outline linked stays where it is. Gives
 * what undoRemoveCourseLesson needs. Nothing happens when course.md changed in between.
 */
export async function removeCourseLesson(
  fs: VaultFS,
  dir: VaultPath,
  remove: { target: string },
  options: CourseEditOptions = {},
  now: Date = new Date(),
): Promise<CourseEditResult<{ undo: RemovedLesson; file: RemovedLessonFile }>> {
  const course = await readCourseFile(fs, dir, options)
  if ('kind' in course) return course
  const found = outlineEntry(course.text, remove.target)
  const edited = editOutline(course.text, { op: 'remove-lesson', target: remove.target })
  if (!edited.ok) return { kind: 'refused', reason: edited.reason }
  if (found === null || edited.removed === undefined)
    return { kind: 'refused', reason: 'not-found' }

  const path = await lessonFile(fs, course.path, found.entry.target)
  let keep: RemovedLessonFile | null = null
  if (path !== null) {
    const read = await readFile(fs, path)
    if (!isInside(path, dirname(course.path))) keep = { kind: 'kept', path, reason: 'outside' }
    else keep = read === null ? { kind: 'none' } : lessonOwnership(course, path, read.text)
  }

  const stat = await writeOver(fs, course.path, edited.text, course.stat)
  if (isFailure(stat)) return stat
  let file: RemovedLessonFile = keep ?? { kind: 'none' }
  if (path !== null && keep === null) {
    try {
      file = { kind: 'trashed', path, trash: await moveToTrash(fs, path, now) }
    } catch (error) {
      if (!isVaultFsError(error, 'not-found')) throw error
    }
  }
  const item: RemovedItem = {
    ...edited.removed,
    target: found.entry.target,
    module: found.entry.module,
    position: found.position,
  }
  return { kind: 'saved', stat, file, undo: { dir: normalizePath(dir), item, stat, file } }
}

/**
 * Undoes removeCourseLesson: the file comes back from the trash (beside its old name when that
 * was taken meanwhile, and the item then links that name), then the item goes back into the
 * outline: byte for byte where it was when course.md did not change since, else at its module and
 * position. When course.md changed between the two steps, the result is `conflict` with the
 * restored file in `changed`.
 */
export async function undoRemoveCourseLesson(
  fs: VaultFS,
  undo: RemovedLesson,
): Promise<CourseEditResult<{ path: VaultPath | null }>> {
  const course = await readCourseFile(fs, undo.dir, {})
  if ('kind' in course) return course
  let path: VaultPath | null = null
  const changed: VaultPath[] = []
  if (undo.file.kind === 'trashed') {
    try {
      path = await restoreFromTrash(fs, undo.file.trash.id)
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return { kind: 'missing', path: undo.file.path }
      throw error
    }
    changed.push(path)
  } else if (undo.file.kind === 'kept') {
    path = undo.file.path
  }
  const renamed =
    undo.file.kind === 'trashed' && path !== null && path !== undo.file.path
      ? lessonTarget(path)
      : undo.item.target
  const exact = sameStat(course.stat, undo.stat)
  const edited = restoreLessonLines(course.text, undo.item, exact, renamed)
  if (!edited.ok) return withChanged({ kind: 'refused', reason: edited.reason }, changed)
  const stat = await writeOver(fs, course.path, edited.text, course.stat)
  if (isFailure(stat)) return withChanged(stat, changed)
  return { kind: 'saved', stat, path }
}

// ---- modules ------------------------------------------------------------------------------------

/** Adds a module heading '## name' before module `position` (modules.length: at the end). */
export function addCourseModule(
  fs: VaultFS,
  dir: VaultPath,
  module: { name: string; position: number },
  options: CourseEditOptions = {},
): Promise<CourseEditResult> {
  return editCourse(fs, dir, options, (text) => editOutline(text, { op: 'add-module', ...module }))
}

export function renameCourseModule(
  fs: VaultFS,
  dir: VaultPath,
  /** `module`: the heading as the person saw it (see OutlineEdit). */
  module: { index: number; module?: string; name: string },
  options: CourseEditOptions = {},
): Promise<CourseEditResult> {
  return editCourse(fs, dir, options, (text) =>
    editOutline(text, { op: 'rename-module', ...module }),
  )
}

/** Moves a module with everything under its heading (lessons, text) to be module `to`. */
export function moveCourseModule(
  fs: VaultFS,
  dir: VaultPath,
  move: { from: number; module?: string; to: number },
  options: CourseEditOptions = {},
): Promise<CourseEditResult> {
  return editCourse(fs, dir, options, (text) => editOutline(text, { op: 'move-module', ...move }))
}

/**
 * Removes a module: only its heading line goes, so no lesson and no text can be lost; its
 * lessons join the module before it (`into`; -1, before the first module, for the first one).
 * `lessons` says how many moved.
 */
export async function removeCourseModule(
  fs: VaultFS,
  dir: VaultPath,
  module: { index: number; module?: string },
  options: CourseEditOptions = {},
): Promise<CourseEditResult<{ into: number; lessons: number }>> {
  let lessons = 0
  const result = await editCourse(fs, dir, options, (text) => {
    lessons = readOutline(splitFrontmatter(text).body).lessons.filter(
      (lesson) => lesson.module === module.index,
    ).length
    return editOutline(text, {
      op: 'remove-module',
      index: module.index,
      ...(module.module === undefined ? {} : { module: module.module }),
    })
  })
  return result.kind === 'saved' ? { ...result, into: module.index - 1, lessons } : result
}

// ---- course details -----------------------------------------------------------------------------

/**
 * Changes the course's title, level, category and presentation paragraph, each on its own lines
 * (see withCourseInfo), in one write over the version read.
 */
export function updateCourseInfo(
  fs: VaultFS,
  dir: VaultPath,
  change: CourseInfoChange,
  options: CourseEditOptions = {},
): Promise<CourseEditResult> {
  return editCourse(fs, dir, options, (text) => withCourseInfo(text, change))
}
