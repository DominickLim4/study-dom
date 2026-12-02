/**
 * A small reader of inline Markdown for short texts written by someone else (activity questions,
 * options, card faces): emphasis, strong, code spans, links between notes and plain links. It
 * never produces HTML: raw HTML stays text, and the result is drawn as text nodes. Anything it
 * does not read stays as written.
 */

export type InlineNode =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong'; children: InlineNode[] }
  | { kind: 'em'; children: InlineNode[] }
  /** `[[target#heading|alias]]`: `label` is what it shows. */
  | { kind: 'wikilink'; target: string; label: string }
  /** `[label](address)`: shown as its words with the address beside, never followed. */
  | { kind: 'link'; children: InlineNode[]; href: string }

const PUNCTUATION = /[!-/:-@[-`{-~]/
const SPACE = /\s/
const WORD = /[\p{L}\p{N}]/u

function push(nodes: InlineNode[], text: string): void {
  if (text === '') return
  const last = nodes[nodes.length - 1]
  if (last?.kind === 'text') nodes[nodes.length - 1] = { kind: 'text', text: last.text + text }
  else nodes.push({ kind: 'text', text })
}

/** The end of the code span opened by the backtick run at `at`, or -1. */
function codeSpan(text: string, at: number): { end: number; content: string } | null {
  let run = 0
  while (text[at + run] === '`') run++
  let from = at + run
  while (from < text.length) {
    const next = text.indexOf('`', from)
    if (next === -1) return null
    let length = 0
    while (text[next + length] === '`') length++
    if (length === run) {
      let content = text.slice(at + run, next).replace(/\n/g, ' ')
      if (content.length > 2 && content.startsWith(' ') && content.endsWith(' ')) {
        content = content.slice(1, -1)
      }
      return { end: next + length, content }
    }
    from = next + length
  }
  return null
}

function wikiLink(text: string, at: number): { end: number; target: string; label: string } | null {
  const close = text.indexOf(']]', at + 2)
  if (close === -1) return null
  const inner = text.slice(at + 2, close)
  if (inner.trim() === '' || /[[\]\n]/.test(inner)) return null
  const bar = inner.indexOf('|')
  const reference = (bar === -1 ? inner : inner.slice(0, bar)).trim()
  const alias = bar === -1 ? null : inner.slice(bar + 1).trim()
  const hash = reference.indexOf('#')
  const target = (hash === -1 ? reference : reference.slice(0, hash)).trim()
  const heading = hash === -1 ? null : reference.slice(hash + 1).trim()
  if (target === '') return null
  const label =
    alias !== null && alias !== '' ? alias : heading === null ? target : `${target} › ${heading}`
  return { end: close + 2, target, label }
}

/** `[words](address)` with no nested brackets in the words. */
function plainLink(text: string, at: number): { end: number; words: string; href: string } | null {
  const close = text.indexOf(']', at + 1)
  if (close === -1 || text[close + 1] !== '(') return null
  const words = text.slice(at + 1, close)
  if (words.includes('[')) return null
  const end = text.indexOf(')', close + 2)
  if (end === -1) return null
  const href = text.slice(close + 2, end).trim()
  if (href === '' || /\s/.test(href)) return null
  return { end: end + 1, words, href }
}

/** Whether the delimiter run at `at` can open (or close) emphasis, CommonMark's flanking rule. */
function flanking(text: string, at: number, length: number, opening: boolean): boolean {
  const before = at === 0 ? ' ' : (text[at - 1] ?? ' ')
  const after = text[at + length] ?? ' '
  const delimiter = text[at]
  if (opening) {
    if (SPACE.test(after)) return false
    if (delimiter === '_' && WORD.test(before)) return false
    return !(PUNCTUATION.test(after) && !SPACE.test(before) && !PUNCTUATION.test(before))
  }
  if (SPACE.test(before)) return false
  if (delimiter === '_' && WORD.test(after)) return false
  return !(PUNCTUATION.test(before) && !SPACE.test(after) && !PUNCTUATION.test(after))
}

/** The closing delimiter for an opener at `at`, skipping code spans and escapes. */
function closingDelimiter(text: string, at: number, delimiter: string): number {
  let index = at + delimiter.length
  while (index < text.length) {
    const char = text[index]
    if (char === '\\') {
      index += 2
      continue
    }
    if (char === '`') {
      const span = codeSpan(text, index)
      if (span !== null) {
        index = span.end
        continue
      }
    }
    if (char === delimiter[0]) {
      let run = 0
      while (text[index + run] === char) run++
      // Only a run of the opener's length closes it; a longer or shorter run is skipped whole.
      if (
        run === delimiter.length &&
        index > at + delimiter.length &&
        flanking(text, index, run, false)
      ) {
        return index
      }
      index += run
      continue
    }
    index++
  }
  return -1
}

export function parseInlineMarkdown(text: string): InlineNode[] {
  const nodes: InlineNode[] = []
  let index = 0
  while (index < text.length) {
    const char = text[index] ?? ''
    if (char === '\\' && PUNCTUATION.test(text[index + 1] ?? '')) {
      push(nodes, text[index + 1] ?? '')
      index += 2
      continue
    }
    if (char === '`') {
      const span = codeSpan(text, index)
      if (span !== null) {
        nodes.push({ kind: 'code', text: span.content })
        index = span.end
        continue
      }
      let run = 0
      while (text[index + run] === '`') run++
      push(nodes, text.slice(index, index + run))
      index += run
      continue
    }
    if (text.startsWith('[[', index)) {
      const link = wikiLink(text, index)
      if (link !== null) {
        nodes.push({ kind: 'wikilink', target: link.target, label: link.label })
        index = link.end
        continue
      }
    }
    if (char === '[') {
      const link = plainLink(text, index)
      if (link !== null) {
        nodes.push({ kind: 'link', children: parseInlineMarkdown(link.words), href: link.href })
        index = link.end
        continue
      }
    }
    if (char === '*' || char === '_') {
      const double = text[index + 1] === char
      let matched = false
      for (const delimiter of double ? [char + char, char] : [char]) {
        if (!flanking(text, index, delimiter.length, true)) continue
        const close = closingDelimiter(text, index, delimiter)
        if (close === -1) continue
        const children = parseInlineMarkdown(text.slice(index + delimiter.length, close))
        nodes.push({ kind: delimiter.length === 2 ? 'strong' : 'em', children })
        index = close + delimiter.length
        matched = true
        break
      }
      if (!matched) {
        push(nodes, char)
        index++
      }
      continue
    }
    push(nodes, char)
    index++
  }
  return nodes
}
