import { namedCodePoint } from './entities'

// Characters written in the file in another form than themselves: a backslash escape (`\[`) or a
// character reference (`&lt;`, `&copy;`, `&#35;`, `&#x27;`). The editor shows the character and
// remembers the form, so the character is written back the same way while it is still there.

const ESCAPE = /^\\([!-/:-@[-`{-~])$/
const NAMED = /^&([A-Za-z][A-Za-z\d]{1,31});$/
const DECIMAL = /^&#(\d{1,7});$/
const HEX = /^&#[xX]([\da-fA-F]{1,6});$/

/** The character a written form stands for, or null when it is not a form or stands for none. */
export function characterOf(source: string): string | null {
  const escaped = ESCAPE.exec(source)
  if (escaped) return escaped[1] ?? null
  let codePoint: number | null = null
  const named = NAMED.exec(source)
  if (named) codePoint = namedCodePoint(named[1] ?? '')
  const decimal = DECIMAL.exec(source)
  if (decimal) codePoint = Number(decimal[1])
  const hex = HEX.exec(source)
  if (hex) codePoint = parseInt(hex[1] ?? '', 16)
  // CommonMark reads 0, surrogates and values past Unicode as U+FFFD: not the written number.
  if (codePoint === null || codePoint === 0 || codePoint > 0x10ffff) return null
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return null
  return String.fromCodePoint(codePoint)
}

/**
 * Whether a character can be shown as itself. Not: whitespace (`&nbsp;` is not an ordinary space,
 * and a space written as `&#32;` is there because a plain one would be dropped), controls, format
 * characters (zero-width joiners, direction marks, soft hyphens), unassigned or private code
 * points, and combining marks (which would fuse with the character before them). Shown as
 * itself, such a character would be invisible or indistinguishable in the editor and could be
 * changed without the user seeing it; its written form is shown instead.
 */
export function showsAsItself(character: string): boolean {
  return !/^[\p{Z}\p{C}\p{M}]$/u.test(character)
}

/** The character to show for a written form, or null when the form is shown as written. */
export function shownCharacter(source: string): string | null {
  const character = characterOf(source)
  return character !== null && showsAsItself(character) ? character : null
}
