import {
  isVaultFsError,
  VaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { isCalendarDate, localDate } from './dates'
import { dailyNotePath, joinFrontmatter, openDailyNote, readNote, type NoteFile } from './notes'
import { inlineSpans, scanBody, type Span } from './scan'

export { isCalendarDate, localDate } from './dates'

export type TaskPriority = 'high' | 'medium' | 'low'
export const TASK_PRIORITIES = ['high', 'medium', 'low'] as const satisfies readonly TaskPriority[]

/**
 * A task: a list item whose first line starts with '[ ]', '[x]' or '[X]' followed by a space, a
 * tab or the end of the line, outside code, comments and HTML blocks. Only that first line is the
 * task; lines that continue the item are not read.
 */
export interface ParsedTask {
  /** Index of the line in the body, 0 for the first. */
  line: number
  /** The line exactly as written, without its line break. */
  raw: string
  checked: boolean
  /** What a person reads: without marker, box and the fields the app reads; the rest as written. */
  text: string
  /** The first valid '@due(AAAA-MM-DD)'; later ones, and invalid ones, stay in `text`. */
  due?: string
  priority?: TaskPriority
  done?: string
  /** How many tasks this one is nested in (list items without a box do not count). */
  depth: number
}

export interface TaskMeta {
  due?: string
  priority?: TaskPriority
}

/** A value sets the field, null removes it, a missing key leaves it alone. */
export interface TaskMetaPatch {
  due?: string | null
  priority?: TaskPriority | null
}

/** Which task to change: no anchor is written in the note, so a task is known by these. */
export interface TaskRef {
  path: VaultPath
  line: number
  raw: string
  /**
   * The note's stat when the ref was taken. When the note still has it, `line` is trusted as is;
   * when it changed, a line repeated in the note is not guessed at. Without it, `line` is trusted
   * whenever it still holds `raw`.
   */
  stat?: Stat
}

export type TaskWriteResult =
  /** Written, or already as asked (then nothing was written): the line and where it is now. */
  | { status: 'saved'; raw: string; line: number; stat: Stat }
  /** The line is no longer there, or which line it is cannot be told; nothing was written. */
  | { status: 'stale' }
  /** The note is gone; nothing was written. */
  | { status: 'missing' }

/** The daily note ends inside a block (code, an HTML comment) that would swallow a new line. */
export class TaskCaptureError extends Error {
  constructor(readonly path: VaultPath) {
    super(`a task appended to ${path} would not be read as a task; nothing was written`)
    this.name = 'TaskCaptureError'
  }
}

type FieldKey = 'due' | 'priority' | 'done'
const META_KEYS = ['due', 'priority'] as const

interface Field {
  value: string
  /** The token '@key(value)' is `raw.slice(start, end)`. */
  start: number
  end: number
}

/** One task line and where its parts are; indices are into `raw`. */
interface TaskLine {
  line: number
  /** Offset of the line in the text it was read from. */
  offset: number
  raw: string
  /** The character between the box's brackets. */
  mark: number
  /** Where the content starts, after the box and the spaces that follow it. */
  content: number
  checked: boolean
  depth: number
  /** The first valid occurrence of each key. */
  fields: Partial<Record<FieldKey, Field>>
  /** What is not read for fields, in order; an end past the line means the span goes on after it. */
  spans: Span[]
}

const STALE: TaskWriteResult = { status: 'stale' }
const MISSING: TaskWriteResult = { status: 'missing' }
/** Times a capture reads the note again after another writer changed it. */
const CAPTURE_ATTEMPTS = 5
const BOM = String.fromCharCode(0xfeff)
const fieldToken = /@(due|priority|done)\(([^()]*)\)/uy
const lineBreaks = /[\r\n]/u
const captureBreaks = /[ \t]*(?:\r\n|[\r\n\u0085\u2028\u2029])+[ \t]*/gu

function isSpaceOrTab(char: string | undefined): boolean {
  return char === ' ' || char === '\t'
}

function isPriority(value: unknown): value is TaskPriority {
  return value === 'high' || value === 'medium' || value === 'low'
}

function isValidValue(key: FieldKey, value: string): boolean {
  return key === 'priority' ? isPriority(value) : isCalendarDate(value)
}

function checkValue(key: FieldKey, value: unknown): void {
  if (typeof value !== 'string' || !isValidValue(key, value)) {
    throw new RangeError(`@${key} cannot be written as ${JSON.stringify(value)}`)
  }
}

function checkPatch(patch: TaskMetaPatch): void {
  for (const key of META_KEYS) {
    const value = patch[key]
    if (value !== undefined && value !== null) checkValue(key, value)
  }
}

// ---- reading ------------------------------------------------------------------------------

/** The first valid '@key(value)' of each key outside `spans`, standing alone between spaces. */
function readFields(raw: string, content: number, spans: readonly Span[]): TaskLine['fields'] {
  const fields: TaskLine['fields'] = {}
  let span = 0
  for (let at = raw.indexOf('@', content); at !== -1; at = raw.indexOf('@', at + 1)) {
    while (span < spans.length && (spans[span]?.end ?? 0) <= at) span++
    if ((spans[span]?.start ?? Infinity) <= at) continue
    if (at > content && !isSpaceOrTab(raw[at - 1])) continue
    fieldToken.lastIndex = at
    const match = fieldToken.exec(raw)
    if (match === null) continue
    const end = fieldToken.lastIndex
    if (end < raw.length && !isSpaceOrTab(raw[end])) continue
    const key = match[1] as FieldKey
    const value = match[2] ?? ''
    if (fields[key] === undefined && isValidValue(key, value))
      fields[key] = { value, start: at, end }
  }
  return fields
}

function taskLine(
  raw: string,
  line: number,
  offset: number,
  box: number,
  depth: number,
  spans: Span[],
): TaskLine {
  let content = box + 3
  while (isSpaceOrTab(raw[content])) content++
  return {
    line,
    offset,
    raw,
    mark: box + 1,
    content,
    checked: raw[box + 1] !== ' ',
    depth,
    fields: readFields(raw, content, spans),
    spans,
  }
}

/** Every task of a body, with the spans of each line, by the shared scanner. */
function readTasks(body: string): TaskLine[] {
  const scan = scanBody(body)
  const spans = scan.spans
  let first = 0
  return scan.tasks.map((item) => {
    while (first < spans.length && (spans[first]?.end ?? 0) <= item.lineStart) first++
    const own: Span[] = []
    for (let index = first; index < spans.length; index++) {
      const span = spans[index]
      if (span === undefined || span.start >= item.lineEnd) break
      own.push({ ...span, start: span.start - item.lineStart, end: span.end - item.lineStart })
    }
    const raw = body.slice(item.lineStart, item.lineEnd)
    return taskLine(raw, item.line, item.lineStart, item.box - item.lineStart, item.depth, own)
  })
}

/** List marker at `at` followed by a space, a tab or the end: its length, or 0. */
function markerLength(raw: string, at: number): number {
  const char = raw[at]
  let end = at + 1
  if (char !== '-' && char !== '+' && char !== '*') {
    end = at
    while (end - at < 10 && (raw[end] ?? '') >= '0' && (raw[end] ?? '') <= '9') end++
    if (end === at || end - at > 9 || (raw[end] !== '.' && raw[end] !== ')')) return 0
    end++
  }
  return end >= raw.length || isSpaceOrTab(raw[end]) ? end - at : 0
}

/**
 * One line read on its own, for callers that hold only the line: quote markers and list markers,
 * then the box. In a body, `readTasks` decides which lines are tasks; for those lines both find
 * the same box.
 */
function lineTask(raw: string): TaskLine | null {
  if (lineBreaks.test(raw)) return null
  let at = 0
  let afterMarker = false
  for (;;) {
    while (isSpaceOrTab(raw[at])) at++
    if (raw[at] === '>') {
      at++
      afterMarker = false
      continue
    }
    const marker = markerLength(raw, at)
    if (marker === 0) break
    at += marker
    afterMarker = true
  }
  const mark = raw[at + 1]
  const isBox =
    raw[at] === '[' &&
    raw[at + 2] === ']' &&
    (mark === ' ' || mark === 'x' || mark === 'X') &&
    (at + 3 >= raw.length || isSpaceOrTab(raw[at + 3]))
  if (!afterMarker || !isBox) return null
  let content = at + 3
  while (isSpaceOrTab(raw[content])) content++
  return taskLine(raw, 0, 0, at, 0, inlineSpans(raw, content))
}

function requireTask(raw: string): TaskLine {
  const task = lineTask(raw)
  if (task === null) throw new Error(`not a task line: ${JSON.stringify(raw)}`)
  return task
}

/** `raw` without the fields the app reads, without marker and box: what a person reads. */
function visibleText(task: TaskLine): string {
  const { raw, content } = task
  const fields = Object.values(task.fields).sort((a, b) => a.start - b.start)
  let text = ''
  let from = content
  for (const field of fields) {
    let cut = field.start
    while (cut > from && isSpaceOrTab(raw[cut - 1])) cut--
    if (text === '' && cut === from) {
      // Nothing before it but other fields: drop the spaces after it instead.
      from = field.end
      while (isSpaceOrTab(raw[from])) from++
      continue
    }
    text += raw.slice(from, cut)
    from = field.end
  }
  return (text + raw.slice(from)).replace(/[ \t]+$/u, '')
}

function toParsed(task: TaskLine): ParsedTask {
  const parsed: ParsedTask = {
    line: task.line,
    raw: task.raw,
    checked: task.checked,
    text: visibleText(task),
    depth: task.depth,
  }
  const { due, priority, done } = task.fields
  if (due !== undefined) parsed.due = due.value
  if (priority !== undefined && isPriority(priority.value)) parsed.priority = priority.value
  if (done !== undefined) parsed.done = done.value
  return parsed
}

/** The tasks of a note body (without frontmatter), in order. */
export function parseTasks(body: string): ParsedTask[] {
  return readTasks(body).map(toParsed)
}

// ---- rewriting one line -------------------------------------------------------------------

/**
 * Where a new field goes: after the last visible character of the line, so that trailing spaces
 * stay last; or right after the box when that point is inside code or a comment that goes on to
 * the next line.
 */
function insertionPoint(task: TaskLine): number {
  const raw = task.raw
  const afterBox = task.mark + 2
  let end = raw.length
  while (end > afterBox && isSpaceOrTab(raw[end - 1])) end--
  return task.spans.some((span) => span.start < end && span.end > end) ? afterBox : end
}

/**
 * The line with one field set (in place when the app reads one), added (' @key(value)'), or
 * removed with null (with the spaces before it).
 */
function withField(task: TaskLine, key: FieldKey, value: string | null): string {
  const raw = task.raw
  const field = task.fields[key]
  if (value === null) {
    if (field === undefined) return raw
    let from = field.start
    while (isSpaceOrTab(raw[from - 1])) from--
    return raw.slice(0, from) + raw.slice(field.end)
  }
  if (field !== undefined) {
    const valueStart = field.start + key.length + 2
    return raw.slice(0, valueStart) + value + raw.slice(field.end - 1)
  }
  const at = insertionPoint(task)
  return `${raw.slice(0, at)} @${key}(${value})${raw.slice(at)}`
}

function withChecked(task: TaskLine, checked: boolean, today: string): string {
  if (task.checked === checked) return task.raw
  const raw = task.raw.slice(0, task.mark) + (checked ? 'x' : ' ') + task.raw.slice(task.mark + 1)
  // The mark keeps its length, so every index of the task still holds.
  return withField({ ...task, raw }, 'done', checked ? today : null)
}

/**
 * The task line with its box set: checking adds ' @done(today)' (or dates an existing one),
 * unchecking removes the done date the app reads. Every other character stays. A box already as
 * asked returns the line unchanged. Throws for a line that is not a task or a date that does not
 * exist.
 */
export function setTaskChecked(raw: string, checked: boolean, today: string): string {
  checkValue('done', today)
  return withChecked(requireTask(raw), checked, today)
}

/** The task line with fields set, replaced in place or removed; every other character stays. */
export function setTaskMeta(raw: string, patch: TaskMetaPatch): string {
  checkPatch(patch)
  let current = raw
  for (const key of META_KEYS) {
    const value = patch[key]
    if (value !== undefined) current = withField(requireTask(current), key, value)
  }
  return requireTask(current).raw
}

/**
 * A new unchecked task line: '- [ ] texto @due(…) @priority(…)'. Line breaks in `text` become
 * spaces and '%%' is escaped, so the line is one task whatever was typed. Throws for a text with
 * nothing to show or values the app does not write.
 */
export function formatTask(text: string, meta: TaskMeta = {}): string {
  if (meta.due !== undefined) checkValue('due', meta.due)
  if (meta.priority !== undefined) checkValue('priority', meta.priority)
  const single = text.replace(captureBreaks, ' ').trim()
  if (single === '') throw new RangeError('a task needs some text')
  // A backslash before every '%' that follows another: '%%' never appears, and it still reads '%%'.
  let line = `- [ ] ${single.replace(/(?<=%)%/gu, '\\%')}`
  if (meta.due !== undefined) line += ` @due(${meta.due})`
  if (meta.priority !== undefined) line += ` @priority(${meta.priority})`
  return line
}

// ---- writing a note -----------------------------------------------------------------------

function replaceLine(body: string, task: TaskLine, raw: string): string {
  return body.slice(0, task.offset) + raw + body.slice(task.offset + task.raw.length)
}

function sameStat(a: Stat, b: Stat): boolean {
  return a.size === b.size && a.mtime === b.mtime
}

/** The task `ref` names in this version of the note, or null when it cannot be told. */
function locate(tasks: readonly TaskLine[], ref: TaskRef, stat: Stat): TaskLine | null {
  const sameVersion = ref.stat !== undefined && sameStat(ref.stat, stat)
  const atLine = tasks.find((task) => task.line === ref.line)
  const matches = tasks.filter((task) => task.raw === ref.raw)
  if (atLine?.raw === ref.raw) {
    return sameVersion || ref.stat === undefined || matches.length === 1 ? atLine : null
  }
  if (sameVersion) return null
  return matches.length === 1 ? (matches[0] ?? null) : null
}

function taskKeys(tasks: readonly TaskLine[], without: number): string[] {
  return tasks
    .filter((task) => task.line !== without)
    .map((task) => `${String(task.line)}\n${task.raw}`)
}

/**
 * Reads the changed body again: the task must still be a task on its line, in the state asked
 * for, and every other task exactly as it was. Anything else is a bug, and nothing is written.
 */
function verified(
  before: readonly TaskLine[],
  body: string,
  line: number,
  intended: (task: TaskLine) => boolean,
): TaskLine {
  const after = readTasks(body)
  const task = after.find((candidate) => candidate.line === line)
  const others = taskKeys(before, line).join('\0') === taskKeys(after, line).join('\0')
  if (task === undefined || !intended(task) || !others) {
    throw new Error(
      `the task on line ${String(line)} could not be rewritten safely; nothing was written`,
    )
  }
  return task
}

/**
 * Reads the note, finds the task, changes its line and writes the whole file back only if it is
 * still the version read; every byte outside that line is written back as read. If another writer
 * got there first, it starts over once from the new version.
 */
async function rewriteTask(
  fs: VaultFS,
  ref: TaskRef,
  change: (task: TaskLine, body: string) => string,
  intended: (task: TaskLine) => boolean,
): Promise<TaskWriteResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let note: NoteFile
    try {
      note = await readNote(fs, ref.path)
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return MISSING
      throw error
    }
    const tasks = readTasks(note.body)
    const task = locate(tasks, ref, note.stat)
    if (task === null) return STALE
    const body = change(task, note.body)
    if (body === note.body)
      return { status: 'saved', raw: task.raw, line: task.line, stat: note.stat }
    const after = verified(tasks, body, task.line, intended)
    try {
      const stat = await fs.write(note.path, joinFrontmatter(note.frontmatterRaw, body), {
        ifUnchanged: note.stat,
      })
      return { status: 'saved', raw: after.raw, line: after.line, stat }
    } catch (error) {
      // 'exists': a folder took the path, or a file took the place of a parent folder.
      if (isVaultFsError(error, 'exists')) return MISSING
      if (!isVaultFsError(error, 'changed')) throw error
    }
  }
  return STALE
}

/** Checks or unchecks the task `ref` names (H1, H2). `now` gives the local date of '@done'. */
export function toggleTask(
  fs: VaultFS,
  ref: TaskRef,
  checked: boolean,
  now: Date = new Date(),
): Promise<TaskWriteResult> {
  const today = localDate(now)
  return rewriteTask(
    fs,
    ref,
    (task, body) => replaceLine(body, task, withChecked(task, checked, today)),
    (task) => task.checked === checked && (!checked || task.fields.done?.value === today),
  )
}

/** Sets, changes or removes the due date and priority of the task `ref` names. */
export async function updateTaskMeta(
  fs: VaultFS,
  ref: TaskRef,
  patch: TaskMetaPatch,
): Promise<TaskWriteResult> {
  checkPatch(patch)
  return rewriteTask(
    fs,
    ref,
    (task, body) => {
      let current = body
      let line = task
      for (const key of META_KEYS) {
        const value = patch[key]
        if (value === undefined) continue
        const raw = withField(line, key, value)
        if (raw === line.raw) continue
        current = replaceLine(current, line, raw)
        line = verified(readTasks(body), current, task.line, () => true)
      }
      return current
    },
    (task) =>
      META_KEYS.every((key) => {
        const value = patch[key]
        return value === undefined || value === null || task.fields[key]?.value === value
      }),
  )
}

/** The line break the file uses last, or LF. */
function lineBreakOf(text: string): string {
  const at = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r'))
  if (at === -1) return '\n'
  if (text[at] === '\r') return '\r'
  return text[at - 1] === '\r' ? '\r\n' : '\n'
}

function countLineBreaks(text: string): number {
  let count = 0
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '\n' || (char === '\r' && text[index + 1] !== '\n')) count++
  }
  return count
}

/**
 * The body with `line` appended on a line of its own, read back as a task that changed no other
 * task. After an open HTML block a blank line is put before it; inside an open fence or HTML
 * comment no append works, and that is an error.
 */
function appendLine(note: NoteFile, line: string, eol: string): { body: string; line: number } {
  const body = note.body
  const empty = body === '' || body === BOM
  const base = empty || /[\r\n]$/u.test(body) ? body : body + eol
  const before = readTasks(body)
  for (const separator of ['', eol]) {
    const head = base + separator
    const candidate = head + line + eol
    const index = countLineBreaks(head)
    const tasks = readTasks(candidate)
    const added = tasks.find((task) => task.line === index)
    if (
      added?.raw === line &&
      taskKeys(before, -1).join('\0') === taskKeys(tasks, index).join('\0')
    ) {
      return { body: candidate, line: index }
    }
  }
  throw new TaskCaptureError(note.path)
}

/**
 * Appends `formatTask(text, meta)` to today's daily note (local date of `now`), creating the note
 * if needed. If another writer changed the note between reading and writing, it reads it again
 * and appends to that version; it never tries again after any other failure, so a write that
 * landed is never repeated.
 */
export async function captureTask(
  fs: VaultFS,
  text: string,
  meta: TaskMeta = {},
  now: Date = new Date(),
): Promise<TaskRef> {
  const line = formatTask(text, meta)
  for (let attempt = 0; attempt < CAPTURE_ATTEMPTS; attempt++) {
    const note = await openDailyNote(fs, now, now)
    const eol = lineBreakOf(joinFrontmatter(note.frontmatterRaw, note.body))
    const appended = appendLine(note, line, eol)
    try {
      const stat = await fs.write(note.path, joinFrontmatter(note.frontmatterRaw, appended.body), {
        ifUnchanged: note.stat,
      })
      return { path: note.path, line: appended.line, raw: line, stat }
    } catch (error) {
      if (!isVaultFsError(error, 'changed')) throw error
    }
  }
  throw new VaultFsError('changed', dailyNotePath(now), {
    detail: 'the daily note kept changing while a task was being added',
  })
}
