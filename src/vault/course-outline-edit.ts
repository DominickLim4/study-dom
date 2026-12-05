import { CATEGORY_FIELD, formatCourseCategory, parseCourseCategory } from './course-category'
import { COURSE_LIMITS, readOutline, type CourseOutline } from './course-format'
import { presentationText } from './course-create'
import { setFrontmatterText } from './frontmatter-edit'
import { isLinkTarget } from './links'
import { isLinkableName } from './names'
import { splitFrontmatter, joinFrontmatter } from './notes'
import { pathKey } from './paths'
import { scanBody } from './scan'

// Editing a course's structure as text: the outline of course.md ('## module' headings and
// '- [[lesson|title]]' items) changes line by line, and everything else in the file (frontmatter,
// presentation, comments, other text, line breaks, a byte order mark) stays byte for byte. Every
// edit is checked by reading the result back: when the outline it gives is not exactly the one
// meant, the edit is refused and nothing is written. Pure text, no YAML library.

/**
 * Why an edit was not made. not-found: the lesson or module is not in the outline (as it reads
 * now); invalid: a title, name, target or position that cannot be written; limit: past
 * COURSE_LIMITS; repeated: the outline links that lesson more than once (fix it by hand first);
 * unsafe: the result would not read back as the outline meant (a code block left open, a name
 * the heading rule reads differently); frontmatter: a frontmatter line that cannot be edited on
 * its own; presentation: the presentation is more than one plain paragraph (edit it in the note);
 * course-id: the course has no id a new lesson could name; unsaved: an open editor's text for the
 * file could not be saved first.
 */
export type CourseEditRefusal =
  | 'not-found'
  | 'invalid'
  | 'limit'
  | 'repeated'
  | 'unsafe'
  | 'frontmatter'
  | 'presentation'
  | 'course-id'
  | 'unsaved'

export type OutlineEdit =
  /** A new item `[[target|title]]` at `position` among the lessons of `module` (-1: loose). */
  | { op: 'insert-lesson'; target: string; title: string; module: number; position: number }
  /** The lesson's item, with the indented text under it, to `position` among `module`'s lessons. */
  | { op: 'move-lesson'; target: string; module: number; position: number }
  /** The lesson's item and the indented text under it. */
  | { op: 'remove-lesson'; target: string }
  /** The title in the lesson's link (`[[target|title]]`); the target stays. */
  | { op: 'retitle-lesson'; target: string; title: string }
  /** A '## name' heading before module `position` (at the end for modules.length). */
  | { op: 'add-module'; name: string; position: number }
  /**
   * The module edits name a module by its index and, as the person saw it, by its heading
   * (`module`): when another heading stands at that index now (the outline changed since the
   * screen was drawn), the edit is refused ('not-found') rather than made on another module.
   */
  | { op: 'rename-module'; index: number; module?: string; name: string }
  /** The heading and everything under it, until the next heading, to be module `to`. */
  | { op: 'move-module'; from: number; module?: string; to: number }
  /** Only the heading: its lessons and text join the module before (loose for the first). */
  | { op: 'remove-module'; index: number; module?: string }

/** Text an edit took out: putting `text` back at `offset` of the result gives the text before. */
export interface RemovedLines {
  offset: number
  text: string
}

export type OutlineEditResult =
  | { ok: true; text: string; changed: boolean; removed?: RemovedLines }
  | { ok: false; reason: CourseEditRefusal }

const MODULE_HEADING_PREFIX = /^ {0,3}## +/u
const LIST_MARKER = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/u
const DEFAULT_MARKER = '- '

interface Line {
  content: string
  /** '\n', '\r\n', or '' for a last line without one. */
  eol: string
}

/** A course.md split for editing: its frontmatter as read, a body byte order mark, body lines. */
interface Doc {
  frontmatterRaw: string | null
  bom: string
  lines: Line[]
  /** The line break new lines get: the file's first, else LF. */
  eol: string
}

function parseDoc(text: string): Doc {
  const { frontmatterRaw, body } = splitFrontmatter(text)
  return parseBody(frontmatterRaw, body, text)
}

/** A body already split from its frontmatter (`text`: the whole file, for its first line break). */
function parseBody(frontmatterRaw: string | null, body: string, text: string): Doc {
  const bom = body.startsWith('﻿') ? '﻿' : ''
  const raw = body.slice(bom.length).split('\n')
  const lines = raw.map((part, index): Line => {
    const last = index === raw.length - 1
    if (last) return { content: part, eol: '' }
    return part.endsWith('\r')
      ? { content: part.slice(0, -1), eol: '\r\n' }
      : { content: part, eol: '\n' }
  })
  const first = /\r?\n/u.exec(text)
  return { frontmatterRaw, bom, lines, eol: first?.[0] ?? '\n' }
}

function bodyOf(lines: readonly Line[]): string {
  return lines.map((line) => line.content + line.eol).join('')
}

function render(doc: Doc): string {
  return joinFrontmatter(doc.frontmatterRaw, doc.bom + bodyOf(doc.lines))
}

/** Offset in the whole text where body line `index` starts. */
function offsetOf(doc: Doc, index: number): number {
  const head = joinFrontmatter(doc.frontmatterRaw, doc.bom + bodyOf(doc.lines))
  const body = bodyOf(doc.lines)
  return head.length - body.length + bodyOf(doc.lines.slice(0, index)).length
}

const isBlank = (line: Line | undefined) => line?.content.trim() === ''

/** Where text added at the end of the body goes: before a last empty line (the final break). */
function endIndex(lines: readonly Line[]): number {
  const last = lines.at(-1)
  return last?.content === '' && last.eol === '' ? lines.length - 1 : lines.length
}

/**
 * Puts `contents` as lines at `index`, each with the file's line break. After a last line that
 * has none, that line gets one and the new last line goes without, as the file was.
 */
function insertLines(doc: Doc, index: number, contents: readonly string[]): void {
  if (contents.length === 0) return
  const added = contents.map((content): Line => ({ content, eol: doc.eol }))
  const previous = doc.lines[index - 1]
  if (index === doc.lines.length && previous?.eol === '') {
    previous.eol = doc.eol
    const last = added.at(-1)
    if (last !== undefined) last.eol = ''
  }
  doc.lines.splice(index, 0, ...added)
}

/**
 * Takes out lines [start, end). When the last line goes, the one before it becomes the last and
 * keeps its break only if the removed one had one.
 */
function removeLines(doc: Doc, start: number, end: number): Line[] {
  const removed = doc.lines.splice(start, end - start)
  const lastRemoved = removed.at(-1)
  const before = doc.lines[start - 1]
  if (start === doc.lines.length && before !== undefined && lastRemoved?.eol === '') {
    before.eol = ''
  }
  return removed
}

function outlineOf(doc: Doc): CourseOutline {
  return readOutline(bodyOf(doc.lines))
}

/** Modules and lessons of an outline, without line numbers: what an edit is checked against. */
interface Shape {
  modules: string[]
  lessons: { target: string; title: string | undefined; module: number }[]
}

function shapeOf(outline: CourseOutline): Shape {
  return {
    modules: [...outline.modules],
    lessons: outline.lessons.map(({ target, title, module }) => ({ target, title, module })),
  }
}

function sameShape(a: Shape, b: Shape): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

/** A title as a link's alias holds it: one line, no '[', ']' or '|'. */
export function lessonAlias(title: string): string {
  return oneLine(title.replace(/[[\]|]/gu, ' '))
}

function itemLines(outline: CourseOutline): Set<number> {
  return new Set([
    ...outline.lessons.map((entry) => entry.line),
    ...outline.repeated.map((entry) => entry.line),
    ...outline.moduleLines,
  ])
}

/**
 * The end (exclusive) of the item at `line`: the item and the indented lines right under it that
 * are not outline lines themselves (text that belongs to the lesson).
 */
function itemEnd(doc: Doc, outline: CourseOutline, line: number): number {
  const taken = itemLines(outline)
  const stop = endIndex(doc.lines)
  let end = line + 1
  while (end < stop) {
    const next = doc.lines[end]
    if (next === undefined || isBlank(next) || !/^[ \t]/u.test(next.content) || taken.has(end)) {
      break
    }
    end++
  }
  return end
}

function markerOf(content: string): string {
  return LIST_MARKER.exec(content)?.[0] ?? DEFAULT_MARKER
}

function withMarker(content: string, marker: string): string {
  const current = LIST_MARKER.exec(content)
  return current === null ? content : marker + content.slice(current[0].length)
}

function findLesson(outline: CourseOutline, target: string) {
  return (
    outline.lessons.find((entry) => entry.target === target) ??
    outline.lessons.find((entry) => pathKey(entry.target) === pathKey(target))
  )
}

function isRepeated(outline: CourseOutline, target: string): boolean {
  return outline.repeated.some((entry) => pathKey(entry.target) === pathKey(target))
}

function moduleExists(outline: CourseOutline, module: number): boolean {
  return Number.isInteger(module) && module >= -1 && module < outline.modules.length
}

/** Module `index` is there and, when the edit names it, still has that heading. */
function moduleStill(outline: CourseOutline, index: number, name: string | undefined): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= outline.modules.length) return false
  return name === undefined || outline.modules[index] === name
}

/**
 * Puts the lesson lines `block` (an item, then the lines under it) at `position` among the
 * lessons of `module`, in the outline as `doc` reads now. Next to another item the block takes
 * that item's marker, so the list stays one list; in an empty place it is set apart from the text
 * around it by blank lines.
 */
function placeLesson(doc: Doc, block: string[], module: number, position: number): boolean {
  const outline = outlineOf(doc)
  const items = outline.lessons.filter((entry) => entry.module === module)
  if (!Number.isInteger(position) || position < 0 || position > items.length) return false
  const [first = '', ...rest] = block
  const before = items[position]
  if (before !== undefined) {
    insertLines(doc, before.line, [withMarker(first, markerOf(lineAt(doc, before.line))), ...rest])
    return true
  }
  const last = items.at(-1)
  if (last !== undefined) {
    const at = itemEnd(doc, outline, last.line)
    insertLines(doc, at, [withMarker(first, markerOf(lineAt(doc, last.line))), ...rest])
    return true
  }
  const lines = [first, ...rest]
  if (module >= 0) {
    const heading = outline.moduleLines[module] ?? 0
    const next = doc.lines[heading + 1]
    const after = next !== undefined && heading + 1 < endIndex(doc.lines) && !isBlank(next)
    insertLines(doc, heading + 1, ['', ...lines, ...(after ? [''] : [])])
    return true
  }
  const firstHeading = outline.moduleLines[0]
  const at = firstHeading ?? endIndex(doc.lines)
  const previous = doc.lines[at - 1]
  const gapBefore = previous !== undefined && !isBlank(previous)
  insertLines(doc, at, [
    ...(gapBefore ? [''] : []),
    ...lines,
    ...(firstHeading === undefined ? [] : ['']),
  ])
  return true
}

function lineAt(doc: Doc, index: number): string {
  return doc.lines[index]?.content ?? ''
}

/**
 * Takes out lines [start, end) and, when they stood between two blank lines (or a blank line and
 * the start), the blank line after them too, so no double gap is left. Returns the text taken.
 */
function cutBlock(doc: Doc, start: number, end: number): { offset: number; text: string } {
  let stop = end
  const before = doc.lines[start - 1]
  if ((start === 0 || isBlank(before)) && isBlank(doc.lines[stop]) && stop < endIndex(doc.lines)) {
    stop++
  }
  const previous = doc.lines[start - 1]
  const breakBefore = previous?.eol ?? ''
  const offset = offsetOf(doc, start)
  const removed = removeLines(doc, start, stop)
  // The last line went and the one before lost its break (see removeLines): that break was taken
  // too, so putting the text back at the end gives the lines as they were, one per line.
  if (previous !== undefined && breakBefore !== '' && previous.eol === '') {
    return { offset: render(doc).length, text: breakBefore + bodyOf(removed) }
  }
  return { offset, text: bodyOf(removed) }
}

function moduleName(name: string): string | null {
  const text = oneLine(name)
  return text === '' || text.length > COURSE_LIMITS.maxTitleLength ? null : text
}

function lessonTitle(title: string): string | null {
  const alias = lessonAlias(title)
  return alias === '' || oneLine(title).length > COURSE_LIMITS.maxTitleLength ? null : alias
}

/** The new link text of an item line with its alias set to `alias`; null when it has no link. */
function retitledLine(content: string, alias: string): string | null {
  const marker = LIST_MARKER.exec(content)
  if (marker === null) return null
  const link = scanBody(content).links.find(({ link: found }) => found.start === marker[0].length)
  if (link === undefined) return null
  const { raw, end } = link.link
  const inner = raw.slice(2, -2)
  const bar = inner.indexOf('|')
  const head = bar === -1 ? inner : inner.slice(0, bar)
  return `${content.slice(0, marker[0].length)}[[${head}|${alias}]]${content.slice(end)}`
}

type Planned = { shape: Shape; removed?: RemovedLines } | { refused: CourseEditRefusal }

/** Applies `edit` to `doc` in place and says what outline must read back. */
function apply(doc: Doc, edit: OutlineEdit): Planned {
  const outline = outlineOf(doc)
  const shape = shapeOf(outline)
  switch (edit.op) {
    case 'insert-lesson': {
      const title = lessonTitle(edit.title)
      const target = edit.target
      if (
        title === null ||
        !isLinkTarget(target) ||
        !isLinkableName(target) ||
        target.includes('/') ||
        findLesson(outline, target) !== undefined ||
        isRepeated(outline, target)
      ) {
        return { refused: 'invalid' }
      }
      if (!moduleExists(outline, edit.module)) return { refused: 'not-found' }
      if (outline.lessons.length >= COURSE_LIMITS.maxLessons) return { refused: 'limit' }
      if (
        !placeLesson(doc, [`${DEFAULT_MARKER}[[${target}|${title}]]`], edit.module, edit.position)
      ) {
        return { refused: 'invalid' }
      }
      const index = indexAmong(shape, edit.module, edit.position)
      shape.lessons.splice(index, 0, { target, title, module: edit.module })
      return { shape }
    }
    case 'move-lesson': {
      const entry = findLesson(outline, edit.target)
      if (entry === undefined || !moduleExists(outline, edit.module))
        return { refused: 'not-found' }
      if (isRepeated(outline, entry.target)) return { refused: 'repeated' }
      const end = itemEnd(doc, outline, entry.line)
      const block = doc.lines.slice(entry.line, end).map((line) => line.content)
      cutBlock(doc, entry.line, end)
      if (!placeLesson(doc, block, edit.module, edit.position)) return { refused: 'invalid' }
      const moved = shape.lessons.findIndex((lesson) => lesson.target === entry.target)
      const [lesson] = shape.lessons.splice(moved, 1)
      if (lesson === undefined) return { refused: 'not-found' }
      lesson.module = edit.module
      shape.lessons.splice(indexAmong(shape, edit.module, edit.position), 0, lesson)
      return { shape }
    }
    case 'remove-lesson': {
      const entry = findLesson(outline, edit.target)
      if (entry === undefined) return { refused: 'not-found' }
      if (isRepeated(outline, entry.target)) return { refused: 'repeated' }
      const removed = cutBlock(doc, entry.line, itemEnd(doc, outline, entry.line))
      shape.lessons = shape.lessons.filter((lesson) => lesson.target !== entry.target)
      return { shape, removed }
    }
    case 'retitle-lesson': {
      const entry = findLesson(outline, edit.target)
      if (entry === undefined) return { refused: 'not-found' }
      const title = lessonTitle(edit.title)
      if (title === null) return { refused: 'invalid' }
      const line = doc.lines[entry.line]
      const content = line === undefined ? null : retitledLine(line.content, title)
      if (line === undefined || content === null) return { refused: 'unsafe' }
      line.content = content
      for (const lesson of shape.lessons) if (lesson.target === entry.target) lesson.title = title
      return { shape }
    }
    case 'add-module': {
      const name = moduleName(edit.name)
      if (name === null) return { refused: 'invalid' }
      if (outline.modules.length >= COURSE_LIMITS.maxModules) return { refused: 'limit' }
      const { position } = edit
      if (!Number.isInteger(position) || position < 0 || position > outline.modules.length) {
        return { refused: 'invalid' }
      }
      const heading = outline.moduleLines[position]
      const at = heading ?? endIndex(doc.lines)
      const previous = doc.lines[at - 1]
      insertLines(doc, at, [
        ...(previous !== undefined && !isBlank(previous) ? [''] : []),
        `## ${name}`,
        ...(heading === undefined ? [] : ['']),
      ])
      shape.modules.splice(position, 0, name)
      for (const lesson of shape.lessons) if (lesson.module >= position) lesson.module++
      return { shape }
    }
    case 'rename-module': {
      const line = doc.lines[outline.moduleLines[edit.index] ?? -1]
      if (line === undefined || !moduleStill(outline, edit.index, edit.module)) {
        return { refused: 'not-found' }
      }
      const name = moduleName(edit.name)
      if (name === null) return { refused: 'invalid' }
      if (outline.modules[edit.index] === name) return { shape }
      const prefix = MODULE_HEADING_PREFIX.exec(line.content)?.[0] ?? '## '
      line.content = prefix + name
      shape.modules[edit.index] = name
      return { shape }
    }
    case 'move-module': {
      const { from, to } = edit
      const start = outline.moduleLines[from]
      if (start === undefined || !moduleStill(outline, from, edit.module)) {
        return { refused: 'not-found' }
      }
      if (!Number.isInteger(to) || to < 0 || to >= outline.modules.length) {
        return { refused: 'invalid' }
      }
      if (from === to) return { shape }
      const end = outline.moduleLines[from + 1] ?? endIndex(doc.lines)
      const section = doc.lines.slice(start, end).map((line) => line.content)
      while (section.length > 1 && (section.at(-1) ?? '').trim() === '') section.pop()
      removeLines(doc, start, end)
      const after = outlineOf(doc)
      const heading = after.moduleLines[to]
      const at = heading ?? endIndex(doc.lines)
      const previous = doc.lines[at - 1]
      insertLines(doc, at, [
        ...(previous !== undefined && !isBlank(previous) ? [''] : []),
        ...section,
        ...(heading === undefined ? [] : ['']),
      ])
      const [name = ''] = shape.modules.splice(from, 1)
      shape.modules.splice(to, 0, name)
      const order = outline.modules.map((_, index) => index)
      order.splice(from, 1)
      order.splice(to, 0, from)
      const moved = shape.lessons.filter((lesson) => lesson.module === from)
      const others = shape.lessons.filter((lesson) => lesson.module !== from)
      const renumbered = (module: number) => (module < 0 ? module : order.indexOf(module))
      const lessons = [...others]
      const index = lessons.findIndex((lesson) => renumbered(lesson.module) > to)
      lessons.splice(index === -1 ? lessons.length : index, 0, ...moved)
      shape.lessons = lessons.map((lesson) => ({ ...lesson, module: renumbered(lesson.module) }))
      return { shape }
    }
    case 'remove-module': {
      const start = outline.moduleLines[edit.index]
      if (start === undefined || !moduleStill(outline, edit.index, edit.module)) {
        return { refused: 'not-found' }
      }
      cutBlock(doc, start, start + 1)
      shape.modules.splice(edit.index, 1)
      for (const lesson of shape.lessons) if (lesson.module >= edit.index) lesson.module--
      return { shape }
    }
  }
}

/** The index in `shape.lessons` of `position` among the lessons of `module`. */
function indexAmong(shape: Shape, module: number, position: number): number {
  let seen = 0
  for (const [index, lesson] of shape.lessons.entries()) {
    if (lesson.module > module) return index
    if (lesson.module === module) {
      if (seen === position) return index
      seen++
    }
  }
  return shape.lessons.length
}

/**
 * The text of a course.md (frontmatter included) after `edit`, changing only the outline lines
 * the edit names. The result is read back: if its outline is not exactly the one meant, the edit
 * is refused ('unsafe'). `removed` says what a removal took out, to put it back exactly.
 */
export function editOutline(text: string, edit: OutlineEdit): OutlineEditResult {
  const doc = parseDoc(text)
  const planned = apply(doc, edit)
  if ('refused' in planned) return { ok: false, reason: planned.refused }
  const result = render(doc)
  if (result === text) return { ok: true, text, changed: false }
  if (!sameShape(shapeOf(readOutline(splitFrontmatter(result).body)), planned.shape)) {
    return { ok: false, reason: 'unsafe' }
  }
  return planned.removed === undefined
    ? { ok: true, text: result, changed: true }
    : { ok: true, text: result, changed: true, removed: planned.removed }
}

/** The outline as the edits see it: modules and lessons in order, without line numbers. */
export function outlineShape(text: string): Shape {
  return shapeOf(readOutline(splitFrontmatter(text).body))
}

/** What removing a lesson's item took out of the outline, to put it back. */
export interface RemovedItem extends RemovedLines {
  /** The link target the item named. */
  target: string
  /** Where the lesson was: its module (-1: loose) and its position among that module's lessons. */
  module: number
  position: number
}

/**
 * Puts the lines a removal took out back: exactly where they were when `exact` (the text is still
 * the one the removal left), else at `position` among the lessons of `module` (its item taking its
 * neighbours' marker), checked like any other edit. `target` renames the link's target, for a
 * lesson file that came back under another name.
 */
export function restoreLessonLines(
  text: string,
  removed: RemovedItem,
  exact: boolean,
  target: string = removed.target,
): OutlineEditResult {
  // The lines without their breaks, and without the blank line a removal may have taken along
  // (after them, or the break before a last line).
  const block = removed.text.split('\n').map((line) => line.replace(/\r$/u, ''))
  while (block.length > 1 && (block.at(-1) ?? '').trim() === '') block.pop()
  while (block.length > 1 && (block[0] ?? '').trim() === '') block.shift()
  const first = block[0] ?? ''
  if (target !== removed.target) {
    const marker = LIST_MARKER.exec(first)?.[0] ?? ''
    const link = scanBody(first).links.find(({ link: found }) => found.start === marker.length)
    if (link === undefined || !isLinkTarget(target) || !isLinkableName(target)) {
      return { ok: false, reason: 'unsafe' }
    }
    block[0] = first.slice(0, link.targetStart) + target + first.slice(link.targetEnd)
  }
  const before = outlineShape(text)
  if (before.lessons.some((lesson) => pathKey(lesson.target) === pathKey(target))) {
    return { ok: false, reason: 'invalid' }
  }
  const doc = parseDoc(text)
  const outline = outlineOf(doc)
  const module = moduleExists(outline, removed.module) ? removed.module : -1
  const count = outline.lessons.filter((entry) => entry.module === module).length
  const position = Math.min(removed.position, count)
  const alias = scanBody(block[0] ?? '').links[0]?.link.alias?.trim()
  const shape = shapeOf(outline)
  shape.lessons.splice(indexAmong(shape, module, position), 0, {
    target,
    title: alias === undefined || alias === '' ? undefined : alias,
    module,
  })
  // Exactly where it was, when that still reads as the outline meant; else by its position.
  if (exact && target === removed.target && removed.offset <= text.length) {
    const restored = text.slice(0, removed.offset) + removed.text + text.slice(removed.offset)
    if (sameShape(outlineShape(restored), shape)) return { ok: true, text: restored, changed: true }
  }
  if (!placeLesson(doc, block, module, position)) return { ok: false, reason: 'invalid' }
  const result = render(doc)
  if (!sameShape(outlineShape(result), shape)) return { ok: false, reason: 'unsafe' }
  return { ok: true, text: result, changed: true }
}

// ---- course details -----------------------------------------------------------------------------

export const COURSE_DESCRIPTION_MAX = 2000

const SPECIAL_LINE =
  /^ {0,3}(?:#|>|<|\||`{3,}|~{3,}|(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)|(?:[-*_][ \t]*){3,}$|=+[ \t]*$)/u

interface Presentation {
  /** Lines [start, end) of the presentation's text, blank lines around it left out. */
  start: number
  end: number
  /** Where the outline starts (its first heading or item), or the end of the body. */
  outlineStart: number
}

function presentationOf(doc: Doc): Presentation {
  const outline = outlineOf(doc)
  const outlineStart = Math.min(
    endIndex(doc.lines),
    ...outline.moduleLines,
    ...outline.lessons.map((entry) => entry.line),
    ...outline.repeated.map((entry) => entry.line),
  )
  let start = 0
  let end = outlineStart
  while (start < end && isBlank(doc.lines[start])) start++
  while (end > start && isBlank(doc.lines[end - 1])) end--
  return { start, end, outlineStart }
}

/**
 * The presentation of a course: the text of its body before the outline, as plain text on one
 * line (headings' marks and HTML comments left out), and whether it is one plain paragraph that
 * withCourseInfo can replace. Anything else (several paragraphs, a heading, a list, a comment, a
 * code block) is edited in the note itself.
 */
export function coursePresentation(body: string): { text: string; editable: boolean } {
  // Already a body: a block between "---" lines at its start is text, not a frontmatter.
  const doc = parseBody(null, body, body)
  const { start, end } = presentationOf(doc)
  const lines = doc.lines.slice(start, end).map((line) => line.content)
  const editable = lines.every((line) => line.trim() !== '' && !SPECIAL_LINE.test(line))
  const text = oneLine(
    lines
      .join('\n')
      .replace(/<!--[\s\S]*?-->/gu, ' ')
      .replace(/^ {0,3}#+[ \t]+/gmu, ''),
  )
  return { text: text.slice(0, COURSE_DESCRIPTION_MAX), editable }
}

/** A change to a course's details: a value to set, null to remove it, absent to keep it. */
export interface CourseInfoChange {
  title?: string
  /** The presentation: one paragraph before the outline. */
  description?: string | null
  level?: string | null
  /** Its category's names, widest first. */
  category?: readonly string[] | null
}

/**
 * The text of a course.md with its details changed, each on its own line only: `title`, `level`
 * and `category` in the frontmatter (see setFrontmatterText), the description as the paragraph
 * before the outline. Refused: a value that cannot be written ('invalid'), a frontmatter that
 * cannot be edited line by line ('frontmatter'), a presentation that is more than one plain
 * paragraph ('presentation'), and a result whose outline would change ('unsafe').
 */
export function withCourseInfo(
  text: string,
  change: CourseInfoChange,
): { ok: true; text: string; changed: boolean } | { ok: false; reason: CourseEditRefusal } {
  const edits: [string, string | null][] = []
  if (change.title !== undefined) {
    const title = oneLine(change.title)
    if (title === '' || title.length > COURSE_LIMITS.maxTitleLength) {
      return { ok: false, reason: 'invalid' }
    }
    edits.push(['title', title])
  }
  if (change.level !== undefined) {
    const level = change.level === null ? '' : oneLine(change.level)
    if (level.length > COURSE_LIMITS.maxLevelLength) return { ok: false, reason: 'invalid' }
    edits.push(['level', level === '' ? null : level])
  }
  if (change.category !== undefined) {
    const names = change.category
    if (names !== null) {
      const written = formatCourseCategory(names)
      const parsed = parseCourseCategory(written)
      if (parsed?.length !== names.length || formatCourseCategory(parsed) !== written) {
        return { ok: false, reason: 'invalid' }
      }
      edits.push([CATEGORY_FIELD, written])
    } else {
      edits.push([CATEGORY_FIELD, null])
    }
  }
  let next = text
  for (const [key, value] of edits) {
    const edited = setFrontmatterText(next, key, value)
    if (!edited.ok) return { ok: false, reason: 'frontmatter' }
    next = edited.text
  }
  if (change.description !== undefined) {
    const description = change.description === null ? '' : presentationText(change.description)
    if (description.length > COURSE_DESCRIPTION_MAX) return { ok: false, reason: 'invalid' }
    const doc = parseDoc(next)
    const { start, end } = presentationOf(doc)
    const current = doc.lines.slice(start, end).map((line) => line.content)
    if (!current.every((line) => line.trim() !== '' && !SPECIAL_LINE.test(line))) {
      return { ok: false, reason: 'presentation' }
    }
    const before = outlineShape(next)
    if (current.length > 0) removeLines(doc, start, end)
    if (description === '') {
      if (start === 0 && isBlank(doc.lines[0]) && endIndex(doc.lines) > 0) removeLines(doc, 0, 1)
    } else {
      const following = doc.lines[start]
      const gap =
        current.length === 0 &&
        following !== undefined &&
        start < endIndex(doc.lines) &&
        !isBlank(following)
      insertLines(doc, start, [description, ...(gap ? [''] : [])])
    }
    next = render(doc)
    if (!sameShape(outlineShape(next), before)) return { ok: false, reason: 'unsafe' }
  }
  return { ok: true, text: next, changed: next !== text }
}
