import { BOM, DELIMITER, findFrontmatter } from './frontmatter-block'

// Changing one key of a note's frontmatter without rewriting anything else: the frontmatter is
// read as lines, not parsed and printed, so every other key, its order, quoting, comments, blank
// lines and line breaks, and the whole body, stay byte for byte. Only a plain block mapping with
// the key on one line of its own is edited; anything this cannot change on that one line safely
// is refused, and the text is left as it is.

/** Why a frontmatter cannot be edited line by line. */
export type FrontmatterRefusal =
  /** `{a: 1}` or `[a]`: the whole mapping is written on one line. */
  | 'flow-style'
  /** The top level is not a block mapping (a list, a bare value, an explicit key, a marker). */
  | 'not-a-mapping'
  /** The key appears twice at the top level: which one counts is not clear. */
  | 'duplicate-key'
  /** The key's value spans more lines than its own (a block scalar, a nested value, a list). */
  | 'multi-line'

export type FrontmatterEditResult =
  { ok: true; text: string; changed: boolean } | { ok: false; reason: FrontmatterRefusal }

/** Keys and values this writes without quoting: a word of letters, digits, '-', '_' and '.'. */
const SAFE_WORD = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u

interface Line {
  start: number
  /** Without the line break. */
  content: string
  /** The line break: '\n', '\r\n', or '' for a last line without one. */
  eol: string
}

interface KeyLine {
  line: Line
  key: string
  /** Index in `content` just past the ':' after the key. */
  colon: number
}

interface Analysis {
  lines: Line[]
  keys: KeyLine[]
}

function splitLines(text: string, offset: number): Line[] {
  const lines: Line[] = []
  let position = 0
  while (position < text.length) {
    const newline = text.indexOf('\n', position)
    const end = newline === -1 ? text.length : newline + 1
    const raw = text.slice(position, end)
    const eol = raw.endsWith('\r\n') ? '\r\n' : raw.endsWith('\n') ? '\n' : ''
    lines.push({ start: offset + position, content: raw.slice(0, raw.length - eol.length), eol })
    position = end
  }
  return lines
}

const isBlank = (content: string) => content.trim() === ''
const isComment = (content: string) => content.trimStart().startsWith('#')
const isIndented = (content: string) => content.startsWith(' ') || content.startsWith('\t')
/** A line that holds no data: blank, or only a comment. */
const isQuiet = (content: string) => isBlank(content) || isComment(content)
const isSequenceItem = (content: string) => content === '-' || /^-[ \t]/u.test(content)

/** The index of the ':' that ends a plain key: followed by a space, a tab or the line's end. */
function plainKeyColon(content: string): number {
  for (let index = 0; index < content.length; index++) {
    const char = content[index]
    if (char === '#' && index > 0 && /[ \t]/u.test(content[index - 1] ?? '')) return -1
    if (char !== ':') continue
    const next = content[index + 1]
    if (next === undefined || next === ' ' || next === '\t') return index
  }
  return -1
}

/** Reads `key:` at the start of a top-level line; null when the line is not a key line. */
function readKey(content: string): { key: string; colon: number } | null {
  const first = content[0]
  if (first === '"' || first === "'") {
    const pattern =
      first === '"'
        ? /^"((?:[^"\\]|\\.)*)"[ \t]*:(?=[ \t]|$)/u
        : /^'((?:[^']|'')*)'[ \t]*:(?=[ \t]|$)/u
    const match = pattern.exec(content)
    if (match === null) return null
    const inner = match[1] ?? ''
    return { key: first === "'" ? inner.replaceAll("''", "'") : inner, colon: match[0].length }
  }
  // Indicators that cannot start a plain key ('-', '?' and ':' can when a non-space follows).
  if (first === undefined || '{}[],#&*!|>%@`'.includes(first)) return null
  if ('-?:'.includes(first) && /^.(?:[ \t]|$)/u.test(content)) return null
  const colon = plainKeyColon(content)
  if (colon <= 0) return null
  return { key: content.slice(0, colon).trimEnd(), colon: colon + 1 }
}

function analyse(text: string, yamlStart: number, yamlEnd: number): Analysis | FrontmatterRefusal {
  const lines = splitLines(text.slice(yamlStart, yamlEnd), yamlStart)
  const keys: KeyLine[] = []
  let seenData = false
  for (const line of lines) {
    const { content } = line
    if (isQuiet(content) || isIndented(content)) continue
    if (!seenData && (content.startsWith('{') || content.startsWith('['))) return 'flow-style'
    const key = readKey(content)
    if (key !== null) {
      keys.push({ line, ...key })
    } else if (!(seenData && isSequenceItem(content))) {
      // A list item under a key with no value is fine; anything else at the top level is not a
      // line this can reason about.
      return 'not-a-mapping'
    }
    seenData = true
  }
  return { lines, keys }
}

/** What follows `key:` on its line: the value as written, and the comment after it. */
interface ValuePart {
  /** Whitespace between the ':' and the value. */
  gap: string
  value: string
  /** The comment after the value, with the whitespace before it; '' without one. */
  comment: string
  /** The value cannot be read on this line alone. */
  open: boolean
}

function closingQuote(text: string, quote: string): number {
  for (let index = 1; index < text.length; index++) {
    const char = text[index]
    if (quote === '"' && char === '\\') {
      index++
      continue
    }
    if (char !== quote) continue
    if (quote === "'" && text[index + 1] === "'") {
      index++
      continue
    }
    return index
  }
  return -1
}

function flowIsOpen(text: string): boolean {
  let depth = 0
  let quote: string | null = null
  for (let index = 0; index < text.length; index++) {
    const char = text[index] ?? ''
    if (quote !== null) {
      if (char === '\\' && quote === '"') index++
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") quote = char
    else if (char === '[' || char === '{') depth++
    else if (char === ']' || char === '}') depth--
    else if (char === '#' && /[ \t]/u.test(text[index - 1] ?? '') && depth === 0) break
  }
  return depth > 0 || quote !== null
}

function valuePart(content: string, colon: number): ValuePart {
  const rest = content.slice(colon)
  const gap = /^[ \t]*/u.exec(rest)?.[0] ?? ''
  const after = rest.slice(gap.length)
  const first = after[0]
  if (after === '' || first === '#') {
    return { gap: '', value: '', comment: rest, open: false }
  }
  let valueEnd: number
  if (first === '"' || first === "'") {
    const close = closingQuote(after, first)
    if (close === -1) return { gap, value: after, comment: '', open: true }
    valueEnd = close + 1
  } else if (first === '[' || first === '{') {
    if (flowIsOpen(after)) return { gap, value: after, comment: '', open: true }
    valueEnd = after.length
  } else {
    const comment = /[ \t]#/u.exec(after)
    valueEnd = comment === null ? after.length : comment.index
  }
  const value = after.slice(0, valueEnd).trimEnd()
  const tail = after.slice(value.length)
  return {
    gap,
    value,
    comment: tail.trim() === '' ? '' : tail,
    open: first === '|' || first === '>',
  }
}

/** A double-quoted scalar with escapes, read when its escapes are JSON's (as the app writes them). */
function jsonText(value: string): string | null {
  try {
    const parsed: unknown = JSON.parse(value)
    return typeof parsed === 'string' ? parsed : null
  } catch {
    return null
  }
}

/** The value of `part` as a string, when it is a plain or quoted one-line scalar. */
function scalarOf(part: ValuePart): string | null {
  const { value } = part
  if (part.open || value === '') return null
  if (value.startsWith('"')) return value.includes('\\') ? jsonText(value) : value.slice(1, -1)
  if (value.startsWith("'")) return value.slice(1, -1).replaceAll("''", "'")
  return value
}

/** The next line after `line` that holds data, or undefined at the end of the frontmatter. */
function nextDataLine(lines: Line[], line: Line): Line | undefined {
  return lines.slice(lines.indexOf(line) + 1).find((candidate) => !isQuiet(candidate.content))
}

type Located =
  | { kind: 'refused'; reason: FrontmatterRefusal }
  | { kind: 'absent'; analysis: Analysis }
  | { kind: 'present'; analysis: Analysis; at: KeyLine; part: ValuePart }

function locate(text: string, key: string): Located | null {
  const block = findFrontmatter(text)
  if (block === null) return null
  const analysis = analyse(text, block.yamlStart, block.yamlEnd)
  if (typeof analysis === 'string') return { kind: 'refused', reason: analysis }
  const found = analysis.keys.filter((candidate) => candidate.key === key)
  if (found.length > 1) return { kind: 'refused', reason: 'duplicate-key' }
  const at = found[0]
  if (at === undefined) return { kind: 'absent', analysis }
  const part = valuePart(at.line.content, at.colon)
  const next = nextDataLine(analysis.lines, at.line)
  const continues =
    next !== undefined &&
    (isIndented(next.content) || (part.value === '' && isSequenceItem(next.content)))
  if (part.open || continues) return { kind: 'refused', reason: 'multi-line' }
  return { kind: 'present', analysis, at, part }
}

/** The line break the file uses: that of its first line, LF for a file of one line. */
function lineBreakOf(text: string): string {
  const newline = text.indexOf('\n')
  return newline > 0 && text[newline - 1] === '\r' ? '\r\n' : '\n'
}

function unchanged(text: string): FrontmatterEditResult {
  return { ok: true, text, changed: false }
}

function changed(text: string): FrontmatterEditResult {
  return { ok: true, text, changed: true }
}

/**
 * Sets `key` to `value` in the frontmatter of the note `text` (a whole file), or removes it when
 * `value` is null, touching only that key's line:
 * - a key on a line of its own gets the new value on that line, keeping how the key is written,
 *   the comment after the value and the line break;
 * - a missing key is added as the last line of the frontmatter, with the frontmatter's line break;
 * - a note without frontmatter gets one holding just the key (after a byte order mark, with the
 *   file's line break);
 * - removing deletes the key's line; a frontmatter left with nothing at all is removed with it,
 *   unless the body would then be read as frontmatter.
 * Refuses, writing nothing, a frontmatter it cannot edit that way (see FrontmatterRefusal).
 * `key` and `value` must be words that YAML reads as plain strings (letters, digits, '-', '_').
 */
export function setFrontmatterKey(
  text: string,
  key: string,
  value: string | null,
): FrontmatterEditResult {
  if (!SAFE_WORD.test(key)) throw new TypeError(`not a key this can write: ${key}`)
  if (value !== null && !SAFE_WORD.test(value)) {
    throw new TypeError(`not a value this can write: ${value}`)
  }
  return setKey(text, key, value, (part) => scalarOf(part) === value)
}

/**
 * Like setFrontmatterKey, for any text: the value is written as a JSON string (JSON is YAML), so it
 * reads back as that exact text (never as a number or a boolean) and stays on one line whatever it
 * holds: line breaks and control characters are escaped, never written.
 */
export function setFrontmatterText(
  text: string,
  key: string,
  value: string | null,
): FrontmatterEditResult {
  if (!SAFE_WORD.test(key)) throw new TypeError(`not a key this can write: ${key}`)
  if (value === null) return setKey(text, key, null, () => false)
  return setKey(text, key, JSON.stringify(value), (part) => scalarOf(part) === value)
}

/** A value the app writes into a frontmatter: a text, a yes or no, or a list of texts. */
export type FrontmatterValue = string | boolean | readonly string[]

/** YAML reads these plain words as something other than text. */
const NOT_TEXT = /^(?:true|false|null|yes|no|on|off|y|n|~)$/iu
/** A word written plain: it reads back as this very text. */
const PLAIN_TEXT = /^[A-Za-z][A-Za-z0-9_-]*$/u
/** A calendar date, written plain as people write it (YAML 1.2 reads it as text). */
const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/u

/**
 * The one-line YAML the app writes for `value`: a plain word or date as it is, any other text as
 * a JSON string, a yes or no as `true` or `false`, a list as a JSON array (JSON is YAML). Line
 * breaks and control characters are escaped, never written, so the value stays on its line.
 */
export function frontmatterYamlOf(value: FrontmatterValue): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') {
    const plain = (PLAIN_TEXT.test(value) && !NOT_TEXT.test(value)) || PLAIN_DATE.test(value)
    return plain ? value : JSON.stringify(value)
  }
  return JSON.stringify(value)
}

function parsedJson(written: string): unknown {
  try {
    return JSON.parse(written) as unknown
  } catch {
    return undefined
  }
}

/**
 * Whether `written` is a value frontmatterYamlOf can give: a word setFrontmatterKey writes, or a
 * one-line JSON text, yes or no, or list of texts.
 */
export function isFrontmatterYaml(written: string): boolean {
  if (/[\r\n]/u.test(written)) return false
  if (SAFE_WORD.test(written)) return true
  const parsed = parsedJson(written)
  if (typeof parsed === 'string' || typeof parsed === 'boolean') return true
  return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')
}

/**
 * Like setFrontmatterKey, for a value already written as one-line YAML by frontmatterYamlOf (or a
 * word setFrontmatterKey accepts). A value that reads the same as what the file has is not
 * rewritten (`"x"` over `x`).
 */
export function setFrontmatterYaml(
  text: string,
  key: string,
  written: string | null,
): FrontmatterEditResult {
  if (!SAFE_WORD.test(key)) throw new TypeError(`not a key this can write: ${key}`)
  if (written === null) return setKey(text, key, null, () => false)
  if (!isFrontmatterYaml(written)) throw new TypeError(`not a value this can write: ${written}`)
  const parsed = SAFE_WORD.test(written) ? written : parsedJson(written)
  return setKey(text, key, written, (part) =>
    typeof parsed === 'string' ? scalarOf(part) === parsed : part.value === written,
  )
}

/**
 * Sets `key` to the one-line YAML `written`, or removes it (null); `same` tells whether the value
 * the file has already reads as the one wanted, so nothing is rewritten.
 */
function setKey(
  text: string,
  key: string,
  written: string | null,
  same: (part: ValuePart) => boolean,
): FrontmatterEditResult {
  const located = locate(text, key)

  if (located === null) {
    if (written === null) return unchanged(text)
    const bom = text.startsWith(BOM) ? BOM : ''
    const eol = lineBreakOf(text)
    const block = `${DELIMITER}${eol}${key}: ${written}${eol}${DELIMITER}${eol}`
    return changed(bom + block + text.slice(bom.length))
  }
  if (located.kind === 'refused') return { ok: false, reason: located.reason }

  const block = findFrontmatter(text)
  if (block === null) throw new Error('the frontmatter was found a moment ago')

  if (located.kind === 'absent') {
    if (written === null) return unchanged(text)
    const eol = text.slice(block.yamlStart - 2, block.yamlStart) === '\r\n' ? '\r\n' : '\n'
    const line = `${key}: ${written}${eol}`
    return changed(text.slice(0, block.yamlEnd) + line + text.slice(block.yamlEnd))
  }

  const { at, part } = located
  const { line } = at
  if (written === null) {
    const without =
      text.slice(0, line.start) + text.slice(line.start + line.content.length + line.eol.length)
    const yamlLeft = without.slice(
      block.yamlStart,
      block.yamlEnd - line.content.length - line.eol.length,
    )
    if (yamlLeft !== '') return changed(without)
    // Nothing left in the frontmatter: it goes too, unless the body would become frontmatter.
    const bom = text.startsWith(BOM) ? BOM : ''
    const rest = text.slice(block.end)
    if (findFrontmatter(rest) !== null) return changed(without)
    return changed(bom + rest)
  }
  if (same(part)) return unchanged(text)
  const head = line.content.slice(0, at.colon)
  const gap = part.gap === '' ? ' ' : part.gap
  const replaced = `${head}${gap}${written}${part.comment}`
  return changed(
    text.slice(0, line.start) + replaced + text.slice(line.start + line.content.length),
  )
}

/**
 * The value of `key` in the frontmatter of `text` (a whole file, or a frontmatter block), when it
 * is a one-line plain or quoted string; null when the key is missing, empty, written twice, or in
 * a frontmatter this does not read line by line.
 */
export function frontmatterKeyValue(text: string, key: string): string | null {
  const located = locate(text, key)
  if (located?.kind !== 'present') return null
  return scalarOf(located.part)
}

/**
 * The value of `key` exactly as written on its line (quotes and brackets included, the comment
 * after it left out), when the key holds a value on one line of its own; null when the key is
 * missing, empty, written twice, spans lines, or is in a frontmatter this does not read line by
 * line. For values that are not plain strings (a one-line list), which frontmatterKeyValue skips.
 */
export function frontmatterKeyRaw(text: string, key: string): string | null {
  const located = locate(text, key)
  if (located?.kind !== 'present' || located.part.value === '') return null
  return located.part.value
}

/**
 * Edits to apply to a frontmatter: a value to set, written as one-line YAML (a word, or what
 * frontmatterYamlOf gives), or null to remove the key.
 */
export type FrontmatterEdits = ReadonlyMap<string, string | null>

/** Applies `edits` in order; an edit the frontmatter refuses is skipped and listed. */
export function applyFrontmatterEdits(
  text: string,
  edits: FrontmatterEdits,
): { text: string; refused: string[] } {
  let current = text
  const refused: string[] = []
  for (const [key, value] of edits) {
    const result = setFrontmatterYaml(current, key, value)
    if (result.ok) current = result.text
    else refused.push(key)
  }
  return { text: current, refused }
}
