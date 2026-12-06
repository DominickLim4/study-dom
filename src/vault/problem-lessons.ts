import { isVaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { extractActivities } from './activities'
import { ActivityInputError, activityBlock, newActivityId } from './activity-format'
import { splitFrontmatter } from './notes'
import { scanBody } from './scan'

// Lessons of a problem: what a person learned from an attempt, kept as a ```card block under a
// "## Lições" heading of the problem's problem.md, so the review queue schedules it like any other
// card. Nothing here is a new format: the block is the one the editor writes. Loads the YAML
// library (to read the card back): page code reaches it through @/vault/lazy.

/** The heading the lessons go under, created at the end of the file when it is missing. */
export const LESSONS_HEADING = 'Lições'

export interface NewLesson {
  /** The question the review shows. */
  front: string
  /** The lesson: the answer. */
  back: string
}

export type ProblemLessonResult =
  | { kind: 'saved'; id: string; text: string; stat: Stat }
  /** There is no file at the path: nothing was written. */
  | { kind: 'missing-file' }

/**
 * A lesson the file cannot take. `card`: a side has no text, or one too long; `block`: in this
 * file the card would not be read back as written (it would land inside an unclosed code block).
 */
export class ProblemLessonError extends Error {
  constructor(
    readonly code: 'card' | 'block',
    message: string,
  ) {
    super(message)
    this.name = 'ProblemLessonError'
  }
}

/** Tries made when the file changes between reading it and writing it. */
const MAX_TRIES = 5

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/u

function lineBreakOf(text: string): string {
  const newline = text.indexOf('\n')
  return newline > 0 && text[newline - 1] === '\r' ? '\r\n' : '\n'
}

function isLessonsTitle(title: string): boolean {
  return (
    title.trim().normalize('NFC').toLocaleLowerCase('pt-BR') ===
    LESSONS_HEADING.toLocaleLowerCase('pt-BR')
  )
}

interface Heading {
  level: number
  title: string
  /** Offsets in the body: the start of the line and the start of the next one. */
  start: number
  next: number
}

/** The ATX headings of `body` at the top level, outside code blocks and comments. */
function headings(body: string): Heading[] {
  const scan = scanBody(body)
  const hidden = [
    ...scan.fences,
    ...scan.spans.filter((span) => span.kind === 'html-comment' || span.kind === 'comment'),
  ]
  const result: Heading[] = []
  let start = 0
  while (start < body.length) {
    const end = body.indexOf('\n', start)
    const next = end === -1 ? body.length : end + 1
    const line = body.slice(start, end === -1 ? body.length : end).replace(/\r$/u, '')
    const match = ATX.exec(line)
    if (match !== null && !hidden.some((range) => start >= range.start && start < range.end)) {
      result.push({ level: match[1]?.length ?? 0, title: match[2] ?? '', start, next })
    }
    start = next
  }
  return result
}

/** Length of the blank lines (and line breaks) that end `text`. */
function trailingBlank(text: string): number {
  return text.length - text.replace(/(?:\r?\n[ \t]*)+$/u, '').length
}

/** `body` with `block` added at the end of its lessons section, or of a new one at the end. */
function withLessonBody(body: string, block: string, eol: string): string {
  const all = headings(body)
  const heading = all.find((candidate) => candidate.level === 2 && isLessonsTitle(candidate.title))
  if (heading === undefined) {
    let head = body
    if (head !== '' && !head.endsWith('\n')) head += eol
    if (head.trim() !== '' && !head.endsWith(`${eol}${eol}`)) head += eol
    return `${head}## ${LESSONS_HEADING}${eol}${eol}${block}`
  }
  // The section runs to the next heading of its level or above, or to the end of the body.
  const following = all.find((candidate) => candidate.start > heading.start && candidate.level <= 2)
  const end = following?.start ?? body.length
  const headLine = body.slice(heading.start, heading.next)
  const section = body.slice(heading.next, end)
  // The card goes after the section's last text; the blank lines that ended the section stay after
  // the card (the first line break of them ended that text, and the card's own ends the card).
  const blank = trailingBlank(section)
  const content = section.slice(0, section.length - blank)
  const tail = section.slice(section.length - blank).replace(/^\r?\n/u, '')
  const lead = content.trim() === '' ? eol : `${eol}${eol}`
  // A heading right after the card gets a blank line before it.
  const after = following !== undefined && tail === '' ? eol : tail
  return (
    body.slice(0, heading.start) +
    (headLine.endsWith('\n') ? headLine : headLine + eol) +
    content +
    lead +
    block +
    after +
    body.slice(end)
  )
}

/**
 * The file's text with the card `block` (as activityBlock writes it, LF breaks) added under its
 * "## Lições" heading: at the end of that section, or under a new heading at the end of the file.
 * Only an insertion: every other byte, the frontmatter's included, stays as it was; the inserted
 * text uses the file's line breaks.
 */
export function withLessonCard(text: string, block: string): string {
  const { body } = splitFrontmatter(text)
  const eol = lineBreakOf(text)
  const head = text.slice(0, text.length - body.length)
  return head + withLessonBody(body, block.replaceAll('\n', eol), eol)
}

function cardsOf(text: string): { id: string; front: string; back: string }[] {
  return extractActivities(splitFrontmatter(text).body).flatMap((block) =>
    block.activity?.kind === 'card'
      ? [{ id: block.activity.id, front: block.activity.front, back: block.activity.back }]
      : [],
  )
}

function blockFor(id: string, lesson: NewLesson): string {
  try {
    return activityBlock({ kind: 'card', id, front: lesson.front, back: lesson.back })
  } catch (error) {
    if (error instanceof ActivityInputError) throw new ProblemLessonError('card', error.message)
    throw error
  }
}

/**
 * Adds `lesson` as a card with a new id to the problem.md at `path` (see withLessonCard), written
 * over exactly the version read (`ifUnchanged`); when the file changed in between, it is read again
 * and the card added to what it holds now. Throws ProblemLessonError for a lesson the file cannot
 * take; nothing is written then. Call `flushPending` for the path first: it may be open in the
 * editor.
 */
export async function addProblemLesson(
  fs: VaultFS,
  path: VaultPath,
  lesson: NewLesson,
  now: Date = new Date(),
): Promise<ProblemLessonResult> {
  const id = newActivityId('card', now)
  const block = blockFor(id, lesson)
  for (let attempt = 1; ; attempt++) {
    let read: { text: string; stat: Stat }
    try {
      read = await fs.readText(path)
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return { kind: 'missing-file' }
      throw error
    }
    const next = withLessonCard(read.text, block)
    const before = cardsOf(read.text)
    const after = cardsOf(next)
    const added = after.find((card) => card.id === id)
    if (
      added?.front !== lesson.front ||
      added.back !== lesson.back ||
      after.length !== before.length + 1
    ) {
      throw new ProblemLessonError('block', 'the card would not read back as written')
    }
    try {
      const stat = await fs.write(path, next, { ifUnchanged: read.stat })
      return { kind: 'saved', id, text: next, stat }
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return { kind: 'missing-file' }
      const retry = isVaultFsError(error, 'changed') || isVaultFsError(error, 'exists')
      if (!retry || attempt >= MAX_TRIES) throw error
    }
  }
}
