import type { Stat, VaultFS, VaultPath } from '@/platform/types'
import { appendToDailyNote, sectionText } from './daily-append'
import { isLinkTarget } from './links'

// "Explicar de memória" › "Guardar": what the person wrote from memory about a note is added to
// today's daily note (created as the app creates it), as a section headed by a link to the note.
// Only a click writes it, and only by appending (see appendToDailyNote): every byte the daily
// note held stays.

export { DailyAppendError } from './daily-append'

/** The heading's words before the link: "## Explicado de memória: [[Árvores]]". */
export const EXPLANATION_HEADING = 'Explicado de memória'

/**
 * The section for an explanation of the note linked as `target`: a level-2 heading with the link,
 * a blank line and the text, trimmed, with LF line breaks and trailing spaces off each line (two of
 * them would be a hard break the person never meant).
 * Throws RangeError for empty text or a target a link cannot hold.
 */
export function explanationSection(target: string, text: string): string {
  if (!isLinkTarget(target)) throw new RangeError('the note cannot be linked to by this target')
  const body = sectionText(text)
  if (body === '') throw new RangeError('an explanation needs some text')
  return `## ${EXPLANATION_HEADING}: [[${target}]]\n\n${body}\n`
}

/**
 * Appends the explanation of the note linked as `target` to today's daily note (local date of
 * `now`), creating the note when missing (see appendToDailyNote: DailyAppendError when the section
 * would not be read as written or would leave a block open; nothing is written then).
 */
export async function appendExplanation(
  fs: VaultFS,
  target: string,
  text: string,
  now: Date = new Date(),
): Promise<{ path: VaultPath; stat: Stat }> {
  const section = explanationSection(target, text)
  return appendToDailyNote(fs, () => section, now)
}
