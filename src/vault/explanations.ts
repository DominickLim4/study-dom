import {
  isVaultFsError,
  VaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { isLinkTarget } from './links'
import { dailyNotePath, joinFrontmatter, openDailyNote } from './notes'
import { scanBody } from './scan'

// "Explicar de memória" › "Guardar": what the person wrote from memory about a note is added to
// today's daily note (created as the app creates it), as a section headed by a link to the note.
// Only a click writes it, and only by appending: every byte the daily note held stays.

/** The heading's words before the link: "## Explicado de memória: [[Árvores]]". */
export const EXPLANATION_HEADING = 'Explicado de memória'

const APPEND_ATTEMPTS = 5
const BOM = String.fromCharCode(0xfeff)

/**
 * Nothing was written, because the daily note would not be read as written:
 * - `daily`: it ends inside an open code block or comment, which would swallow the section;
 * - `text`: the explanation leaves a code block or comment open, which would swallow whatever the
 *   day adds after it (another explanation, a task captured for today).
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

/**
 * The section for an explanation of the note linked as `target`: a level-2 heading with the link,
 * a blank line and the text, trimmed, with LF line breaks and trailing spaces off each line (two of
 * them would be a hard break the person never meant).
 * Throws RangeError for empty text or a target a link cannot hold.
 */
export function explanationSection(target: string, text: string): string {
  if (!isLinkTarget(target)) throw new RangeError('the note cannot be linked to by this target')
  const lines = text
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
  const body = lines.join('\n').trim()
  if (body === '') throw new RangeError('an explanation needs some text')
  return `## ${EXPLANATION_HEADING}: [[${target}]]\n\n${body}\n`
}

/**
 * `head` with `section` after it, when the section reads back with its link to `target` first;
 * null when something left open in `head` swallows it.
 */
function withSection(head: string, section: string, target: string): string | null {
  const appended = head + section
  const links = scanBody(appended).links.filter((parsed) => parsed.link.start >= head.length)
  return links[0]?.link.target === target ? appended : null
}

/**
 * Whether what the day adds after `text` (which ends with a line break) is still read: the same
 * section, a blank line apart, must read back. A lone '%%' follows it, because a comment opened
 * in `text` and never closed is read as text only until a later '%%' comes, and then swallows
 * everything in between.
 */
function leavesNothingOpen(text: string, section: string, target: string, eol: string): boolean {
  return withSection(text + eol, section + '%%' + eol, target) !== null
}

function lineBreakOf(text: string): string {
  const at = text.indexOf('\n')
  if (at === -1) return text.includes('\r') ? '\r' : '\n'
  return text[at - 1] === '\r' ? '\r\n' : '\n'
}

/**
 * Appends the explanation of the note linked as `target` to today's daily note (local date of
 * `now`), creating the note when missing, a blank line after what it holds and in its line breaks.
 * The section must read back with its link, and must not leave a code block or comment open that
 * would swallow what the day adds after it; otherwise DailyAppendError and nothing is written. If
 * the daily note changed between reading and writing, it is read again and appended to; other
 * failures are passed on, so a write that landed is never repeated.
 */
export async function appendExplanation(
  fs: VaultFS,
  target: string,
  text: string,
  now: Date = new Date(),
): Promise<{ path: VaultPath; stat: Stat }> {
  const section = explanationSection(target, text)
  // Text that leaves something open is refused before the daily note is even created.
  if (!leavesNothingOpen(section, section, target, '\n')) {
    throw new DailyAppendError(dailyNotePath(now), 'text')
  }
  for (let attempt = 0; attempt < APPEND_ATTEMPTS; attempt++) {
    const note = await openDailyNote(fs, now, now)
    const eol = lineBreakOf(joinFrontmatter(note.frontmatterRaw, note.body))
    const body = note.body
    const empty = body === '' || body === BOM
    const head = empty ? body : /[\r\n]$/u.test(body) ? body + eol : body + eol + eol
    const written = section.replaceAll('\n', eol)
    const appended = withSection(head, written, target)
    if (appended === null) throw new DailyAppendError(note.path, 'daily')
    if (!leavesNothingOpen(appended, written, target, eol)) {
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
    detail: 'the daily note kept changing while an explanation was being added',
  })
}
