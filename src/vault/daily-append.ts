import {
  isVaultFsError,
  VaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { dailyNotePath, joinFrontmatter, openDailyNote } from './notes'
import { scanBody } from './scan'

// A section appended to today's daily note by a click of the person's ("Explicar de memória" ›
// "Guardar", "Fechar o dia" › "Fechar"): the note is created the way the app creates it when
// missing, and only appended to, so every byte it held stays. The section must be read as written
// and must not leave a code block or comment open, which would swallow whatever the day adds after
// it (another section, a task captured for today); otherwise nothing is written.

const APPEND_ATTEMPTS = 5
const BOM = String.fromCharCode(0xfeff)

/**
 * Nothing was written, because the daily note would not be read as written:
 * - `daily`: it ends inside an open code block or comment, which would swallow the section;
 * - `text`: the section leaves a code block or comment open, which would swallow whatever the day
 *   adds after it (another section, a task captured for today).
 */
export class DailyAppendError extends Error {
  constructor(
    readonly path: VaultPath,
    readonly where: 'daily' | 'text',
  ) {
    super(
      where === 'daily'
        ? `a section appended to ${path} would not be read as one; nothing was written`
        : `the section would leave ${path} inside an open block; nothing was written`,
    )
    this.name = 'DailyAppendError'
  }
}

/** Spans whose text is not read as the note's own: what a section must never start inside. */
const SWALLOWING = new Set(['fence', 'comment', 'html-comment'])

/** Whether what starts at `at` in `text` is read as written: no code block or comment holds it. */
function readsAt(text: string, at: number): boolean {
  return !scanBody(text).spans.some(
    (span) => SWALLOWING.has(span.kind) && span.start < at && at < span.end,
  )
}

/**
 * Whether what the day adds after `text` (which ends with a line break) is still read: the same
 * section, a blank line apart, must read as written. A lone '%%' follows it, because a comment
 * opened in `text` and never closed is read as text only until a later '%%' comes, and then
 * swallows everything in between.
 */
function leavesNothingOpen(text: string, section: string, eol: string): boolean {
  const head = text + eol
  return readsAt(head + section + '%%' + eol, head.length)
}

function lineBreakOf(text: string): string {
  const at = text.indexOf('\n')
  if (at === -1) return text.includes('\r') ? '\r' : '\n'
  return text[at - 1] === '\r' ? '\r\n' : '\n'
}

/**
 * Appends the section `compose` makes (LF line breaks; it gets the daily note's body as read, to
 * number a section that comes again) to today's daily note (local date of `now`), creating the
 * note when missing, a blank line after what it holds and in its line breaks. A section that would
 * not read as written, or would leave a code block or comment open, is DailyAppendError and
 * nothing is written. If the daily note changed between reading and writing, it is read again and
 * appended to; other failures are passed on, so a write that landed is never repeated.
 */
export async function appendToDailyNote(
  fs: VaultFS,
  compose: (body: string) => string,
  now: Date = new Date(),
): Promise<{ path: VaultPath; stat: Stat }> {
  // A section that leaves something open is refused before the daily note is even created.
  const alone = compose('')
  if (!leavesNothingOpen(alone, alone, '\n')) {
    throw new DailyAppendError(dailyNotePath(now), 'text')
  }
  for (let attempt = 0; attempt < APPEND_ATTEMPTS; attempt++) {
    const note = await openDailyNote(fs, now, now)
    const eol = lineBreakOf(joinFrontmatter(note.frontmatterRaw, note.body))
    const body = note.body
    const empty = body === '' || body === BOM
    const head = empty ? body : /[\r\n]$/u.test(body) ? body + eol : body + eol + eol
    const written = compose(body).replaceAll('\n', eol)
    const appended = head + written
    // A '%%' the daily note left without its pair swallows the section once a later one comes.
    if (!readsAt(appended, head.length) || !readsAt(appended + '%%' + eol, head.length)) {
      throw new DailyAppendError(note.path, 'daily')
    }
    if (!leavesNothingOpen(appended, written, eol)) {
      throw new DailyAppendError(note.path, 'text')
    }
    try {
      const stat = await fs.write(note.path, joinFrontmatter(note.frontmatterRaw, appended), {
        ifUnchanged: note.stat,
      })
      return { path: note.path, stat }
    } catch (error) {
      if (!isVaultFsError(error, 'changed')) throw error
    }
  }
  throw new VaultFsError('changed', dailyNotePath(now), {
    detail: 'the daily note kept changing while a section was being added',
  })
}

/** The person's text as a section writes it: LF line breaks, no trailing spaces, trimmed. */
export function sectionText(text: string): string {
  return text
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim()
}
