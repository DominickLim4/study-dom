import type { JSONContent, MarkdownRendererHelpers } from '@tiptap/core'
import { HTML_BLOCK_TAGS } from './syntax'

// String rules for writing Markdown that reads back as the same document. Everything here is
// pure so it can be tested on its own.

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/
const PUNCTUATION = /[\p{P}\p{S}]/u
const SPACE = /\s/

type CharClass = 'space' | 'punctuation' | 'word'
const ALL_CLASSES: CharClass[] = ['space', 'punctuation', 'word']

function classesOf(ch: string): CharClass[] {
  // The neighbour across a text-node edge is unknown here: assume the worst of every class.
  if (ch === '') return ALL_CLASSES
  if (SPACE.test(ch)) return ['space']
  return PUNCTUATION.test(ch) ? ['punctuation'] : ['word']
}

/** CommonMark delimiter-run flanking for a single `*`, `_` or `~` between two neighbours. */
function flanking(prev: CharClass, next: CharClass): { left: boolean; right: boolean } {
  return {
    left: next !== 'space' && (next !== 'punctuation' || prev !== 'word'),
    right: prev !== 'space' && (prev !== 'punctuation' || next !== 'word'),
  }
}

/**
 * Whether the delimiter needs a backslash. `*` and `~` are escaped when they could open or close
 * (the codec writes its own `*` and `~~` delimiters next to plain text). `_` is escaped only when
 * it could open: the codec never writes `_` delimiters and every plain-text opener is escaped, so
 * a lone closer has nothing to pair with (`snake_case`, `fim_ e` stay as typed).
 */
function delimiterNeedsEscape(ch: string, prev: string, next: string): boolean {
  for (const before of classesOf(prev)) {
    for (const after of classesOf(next)) {
      const { left, right } = flanking(before, after)
      if (ch === '_') {
        if (left && (!right || before === 'punctuation')) return true
      } else if (left || right) {
        return true
      }
    }
  }
  return false
}

/** A piece of plain text, and how it is written when it is escaped. */
export interface EscapeSegment {
  text: string
  /** `text` with the escapes that keep it text in any surrounding: equal to `text` if none. */
  escaped: string
}

/**
 * Plain text cut where an escape may be needed: each piece that could start or end syntax, with
 * its escaped form, between runs that never need one. These are the conservative escapes, safe
 * whatever the neighbouring text; the serializer drops each one that is not needed where it sits
 * (see the codec). Line breaks inside the text lose the spaces before them, which would otherwise
 * make a hard break.
 */
export function escapeSegments(text: string, insideLinkText = false): EscapeSegment[] {
  const source = text.replace(/ +\n/g, '\n')
  const segments: EscapeSegment[] = []
  const push = (piece: string, escaped: string) => {
    const last = segments[segments.length - 1]
    if (escaped === piece && last !== undefined && last.escaped === last.text) {
      last.text += piece
      last.escaped += piece
    } else {
      segments.push({ text: piece, escaped })
    }
  }
  for (let i = 0; i < source.length; i++) {
    const ch = source.charAt(i)
    const prev = i > 0 ? source.charAt(i - 1) : ''
    const next = i + 1 < source.length ? source.charAt(i + 1) : ''
    // Link text right after the link's `[` (spaces at its edge are written outside it): `^` and
    // `!` would make it read as a footnote reference or a callout marker, and `::` as a field.
    const first = source.slice(0, i).trim() === ''
    if (insideLinkText && ((first && (ch === '^' || ch === '!')) || (ch === ':' && prev === ':'))) {
      push(ch, `\\${ch}`)
      continue
    }
    switch (ch) {
      case '\\':
        push(ch, next === '' || next === '\n' || ASCII_PUNCTUATION.test(next) ? '\\\\' : ch)
        break
      case '`':
      case '[':
        push(ch, `\\${ch}`)
        break
      case ']':
        push(ch, insideLinkText ? '\\]' : ch)
        break
      case '*':
      case '~':
      case '_': {
        // Flanking belongs to the whole run of identical delimiters.
        let end = i + 1
        while (end < source.length && source.charAt(end) === ch) end++
        const run = source.slice(i, end)
        const after = end < source.length ? source.charAt(end) : ''
        push(run, delimiterNeedsEscape(ch, prev, after) ? run.replaceAll(ch, `\\${ch}`) : run)
        i = end - 1
        break
      }
      case '<':
        // A backslash rather than `&lt;`: the file stays readable as plain text.
        push(ch, next === '' || /[A-Za-z/!?]/.test(next) ? '\\<' : ch)
        break
      case '&':
        push(ch, next === '' || /^#?[A-Za-z0-9]+;/.test(source.slice(i + 1)) ? '\\&' : ch)
        break
      default:
        push(ch, ch)
    }
  }
  return segments
}

/** Plain text with the conservative escapes: reads back as itself whatever surrounds it. */
export function escapeText(text: string, insideLinkText = false): string {
  return escapeSegments(text, insideLinkText)
    .map((segment) => segment.escaped)
    .join('')
}

/**
 * Makes each line of a rendered paragraph start as paragraph text rather than as block syntax:
 * headings, quotes, list markers, thematic breaks, setext underlines and indented code.
 */
export function escapeLineStarts(markdown: string): string {
  return markdown
    .split('\n')
    .map((rawLine, index) => {
      const line = rawLine.replace(/^[ \t]+/, '')
      if (/^#{1,6}(?=[ \t]|$)/.test(line)) return `\\${line}`
      if (line.startsWith('>')) return `\\${line}`
      if (/^(?:[-*_][ \t]*){3,}$/.test(line)) return `\\${line}`
      if (/^[-+*](?=[ \t]|$)/.test(line)) return `\\${line}`
      // Under another line, a line of `=` or of `-` (any number) is a setext heading underline.
      if (index > 0 && /^(?:=+|-+)[ \t]*$/.test(line)) return `\\${line}`
      const ordered = /^(\d{1,9})([.)])(?=[ \t]|$)/.exec(line)
      if (ordered) return `${ordered[1] ?? ''}\\${line.slice((ordered[1] ?? '').length)}`
      return line
    })
    .join('\n')
}

/** Link and image destinations: angle brackets when the bare form would end early. */
export function formatDestination(href: string): string {
  if (href === '') return '<>'
  let depth = 0
  let balanced = true
  for (const ch of href) {
    if (ch === '(') depth++
    if (ch === ')' && --depth < 0) balanced = false
  }
  if (!/[\s<>]/.test(href) && balanced && depth === 0) return href
  return `<${href.replace(/[<>\\]/g, (ch) => `\\${ch}`)}>`
}

export function formatTitle(title: string): string {
  return `"${title.replace(/["\\]/g, (ch) => `\\${ch}`)}"`
}

/** Escapes text that sits inside `[...]` (image alt text). */
export function escapeBracketText(text: string): string {
  return text.replace(/[[\]\\]/g, (ch) => `\\${ch}`)
}

const LIST_TYPES = new Set(['bulletList', 'orderedList', 'taskList'])

export function isList(node: JSONContent | null | undefined): boolean {
  return LIST_TYPES.has(node?.type ?? '')
}

export function isEmptyParagraph(node: JSONContent): boolean {
  return node.type === 'paragraph' && (node.content ?? []).length === 0
}

/**
 * A bullet list and a task list next to each other are one Markdown list split by the schema
 * (which cannot mix the two item kinds). They are written as one list so they read back the same.
 */
export function continuesList(previous: JSONContent, next: JSONContent): boolean {
  const kinds = new Set([previous.type, next.type])
  return (
    kinds.has('bulletList') &&
    kinds.has('taskList') &&
    previous.attrs?.['bullet'] === next.attrs?.['bullet']
  )
}

/**
 * CommonMark HTML block kind of a raw block: kinds 1 to 5 end at their closing marker, kind 6
 * (block-level tags) and kind 7 (any other tag) end at a blank line. Null for non-HTML.
 */
function htmlBlockKind(node: JSONContent): number | null {
  if (node.type !== 'rawBlock') return null
  const text = (node.content ?? []).map((child) => child.text ?? '').join('')
  if (/^ {0,3}<(?:script|pre|style|textarea)(?:[\s>]|$)/i.test(text)) return 1
  if (/^ {0,3}<!--/.test(text)) return 2
  if (/^ {0,3}<\?/.test(text)) return 3
  if (/^ {0,3}<![A-Za-z]/.test(text)) return 4
  if (/^ {0,3}<!\[CDATA\[/.test(text)) return 5
  if (new RegExp(`^ {0,3}</?(?:${HTML_BLOCK_TAGS})(?:[\\s/>]|$)`, 'i').test(text)) return 6
  if (/^ {0,3}<\/?[A-Za-z]/.test(text)) return 7
  return null
}

/** Can this block start right after a paragraph line without a blank line in between? */
function interruptsParagraph(node: JSONContent): boolean {
  switch (node.type) {
    case 'rawBlock': {
      const kind = htmlBlockKind(node)
      return kind !== null && kind <= 6
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
    case 'blockquote':
    case 'heading':
    case 'table':
      return true
    case 'codeBlock':
      return node.attrs?.['fence'] != null
    case 'horizontalRule':
      return !String(node.attrs?.['marker'] ?? '---').startsWith('-')
    default:
      return false
  }
}

/**
 * True when every pair of blocks inside the item can be written without a blank line, which a
 * tight list requires; otherwise the whole list has to be written loose to read back the same.
 */
export function fitsTightItem(item: JSONContent): boolean {
  const children = (item.content ?? []).filter((child) => !isEmptyParagraph(child))
  return children.every((child, index) => {
    const previous = children[index - 1]
    return previous === undefined || separator(previous, child, true) === '\n'
  })
}

function rawText(node: JSONContent): string {
  return (node.content ?? []).map((child) => child.text ?? '').join('')
}

/** An Obsidian `%%` comment block kept verbatim. */
export function isCommentBlock(node: JSONContent): boolean {
  return node.type === 'rawBlock' && /^ {0,3}%%/.test(rawText(node))
}

// Blocks that end before a following comment block line in the codec's reading, so a comment
// written with no blank line before it reads back as its own block.
const ENDS_BEFORE_COMMENT = new Set([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'horizontalRule',
  'codeBlock',
  'table',
  'rawBlock',
])

export function separator(previous: JSONContent, next: JSONContent, tight: boolean): string {
  // A %% comment block keeps the spacing it had: a CommonMark reader groups the lines around it
  // differently with and without a blank line, and Obsidian shows the same text either way.
  if (previous.type === 'rawBlock' && previous.attrs?.['joinedAfter'] === true) {
    // Any block may follow a comment directly. After a definition only a paragraph that cannot
    // read as the definition's title, which may sit on the next line.
    if (isCommentBlock(previous)) return '\n'
    if (next.type === 'paragraph' && !/^["'(]/.test(next.content?.[0]?.text ?? '')) return '\n'
  }
  if (
    next.type === 'rawBlock' &&
    next.attrs?.['joinedBefore'] === true &&
    ENDS_BEFORE_COMMENT.has(previous.type ?? '')
  ) {
    return '\n'
  }
  if (continuesList(previous, next)) return previous.attrs?.['tight'] === false ? '\n\n' : '\n'
  if (!tight) return '\n\n'
  if ((previous.type === 'paragraph' || isList(previous)) && interruptsParagraph(next)) return '\n'
  // HTML blocks of kinds 1 to 5 end on their own closing line, so any block may follow directly.
  const kind = htmlBlockKind(previous)
  if (kind !== null && kind <= 5 && next.type !== 'codeBlock') return '\n'
  return '\n\n'
}

/** Joins sibling blocks. `tight` is used inside items of a tight list. */
export function renderBlocks(
  nodes: JSONContent[],
  h: MarkdownRendererHelpers,
  firstIndex: number,
  tight: boolean,
): string {
  let out = ''
  let previous: JSONContent | null = null
  nodes.forEach((node, offset) => {
    const index = firstIndex + offset
    const text = trimBlankLines(h.renderChild?.(node, index) ?? h.renderChildren([node]))
    if (text === '') return
    if (previous) out += separator(previous, node, tight)
    out += text
    previous = node
  })
  return out
}

export function trimBlankLines(text: string): string {
  return text.replace(/^(?:[ \t]*\n)+/, '').replace(/(?:\n[ \t]*)+$/, '')
}

export function indentLines(text: string, width: number): string {
  const pad = ' '.repeat(width)
  return text
    .split('\n')
    .map((line) => (line === '' ? '' : pad + line))
    .join('\n')
}

export const ALTERNATE_BULLET: Record<string, string> = { '-': '*', '*': '-', '+': '-' }
export const ALTERNATE_DELIMITER: Record<string, string> = { '.': ')', ')': '.' }
