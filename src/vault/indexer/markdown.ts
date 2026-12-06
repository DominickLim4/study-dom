import { scanBody, type WikiLink } from '@/vault/scan'
import type { NoteHeading, TextRange } from './types'

/** The longest backlink context, ellipses included. */
export const CONTEXT_MAX_LENGTH = 200
const MAX_TAG_LENGTH = 100
/** Beyond these counts a note's extra headings and links are left out of the index. */
export const MAX_HEADINGS = 1000
export const MAX_LINKS = 5000
export const MAX_TAGS = 1000

export interface AnalyzedLink {
  target: string
  heading?: string
  embed: boolean
  context: string
  mention: TextRange
  /** 0-based line of the body the link starts on. */
  line: number
}

export interface BodyAnalysis {
  /** The body as plain text: one line per line that has words, code block content included. */
  text: string
  headings: NoteHeading[]
  /** Inline #tags without '#', in order, the first spelling of each (case-insensitively). */
  tags: string[]
  links: AnalyzedLink[]
}

const tagBody = /[\p{L}\p{N}\p{M}_/-]+/uy
const tagOnly = /^[\p{L}\p{N}\p{M}_/-]+$/u
const digitsOnly = /^\d+$/u
const atxHeading = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/u
const closingHashes = /(?:^|[ \t]+)#+[ \t]*$/u
const quoteMarker = /^[ \t]{0,3}>[ \t]?/u
const listMarker = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+/u
const taskBox = /^\[[ xX]\][ \t]+/u
const calloutMarker = /^\[![\w-]+\][+-]?[ \t]*/u
const thematicBreak = /^[ \t]{0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/u
const tableSeparator = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/u
const fenceLine = /^(?:[ \t]*>)*[ \t]*(?:`{3,}|~{3,})[ \t]*$/u
const htmlTag = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/uy
const autolink = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/uy
const asciiPunctuation = /^[!-/:-@[-`{-~]$/u
const wordChar = /[\p{L}\p{N}]/u
const space = /\s/u
const spaces = /\s+/gu
/** Characters that never start Markdown syntax the scanner handles. */
const plainText = /[^\\`<[\]!*~=_#|]+/uy
/** Longer Markdown link texts or destinations are read as plain text. */
const MAX_LINK_SPAN = 2000

export function isValidTag(tag: string): boolean {
  return tag.length <= MAX_TAG_LENGTH && tagOnly.test(tag) && !digitsOnly.test(tag)
}

/** Adds tags not seen yet (compared ignoring case), keeping the first spelling, up to MAX_TAGS. */
export function addTags(into: string[], seen: Set<string>, tags: Iterable<string>): void {
  for (const tag of tags) {
    if (into.length >= MAX_TAGS) return
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    into.push(tag)
  }
}

/** Builds plain text, collapsing runs of whitespace into one space and dropping leading space. */
class TextBuilder {
  private readonly parts: string[] = []
  private length = 0
  private endsWithSpace = true

  add(chunk: string): void {
    if (chunk === '') return
    let collapsed = chunk.replace(spaces, ' ')
    if (this.endsWithSpace && collapsed.startsWith(' ')) collapsed = collapsed.slice(1)
    if (collapsed === '') return
    this.parts.push(collapsed)
    this.length += collapsed.length
    this.endsWithSpace = collapsed.endsWith(' ')
  }

  /** Where the next non-space character will land. */
  get position(): number {
    return this.length
  }

  finish(): string {
    const text = this.parts.join('')
    return this.endsWithSpace && text.endsWith(' ') ? text.slice(0, -1) : text
  }
}

interface LinkSpan {
  link: WikiLink
  /** Offsets within the text being converted. */
  start: number
  end: number
  index: number
}

interface InlineResult {
  text: string
  mentions: Map<number, TextRange>
  /** A comment opened on this line and not closed on it. */
  commentOpen: boolean
}

function linkDisplay(link: WikiLink): string {
  const alias = link.alias?.trim()
  if (alias !== undefined && alias !== '') return alias
  if (link.target === '') return link.heading ?? ''
  return link.heading === undefined || link.heading === ''
    ? link.target
    : `${link.target} > ${link.heading}`
}

function runLength(text: string, start: number, char: string): number {
  let end = start
  while (text[end] === char) end++
  return end - start
}

/** First value in an ascending list that is at least `from`, or -1. */
function firstFrom(sorted: readonly number[], from: number): number {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((sorted[middle] ?? 0) < from) low = middle + 1
    else high = middle
  }
  return sorted[low] ?? -1
}

/**
 * Lookups on one line, each built once on first use, so that scanning a line costs time in
 * proportion to its length whatever it holds (a line of a million '[' included).
 */
class LineIndex {
  private brackets: Map<number, number> | undefined
  private positions = new Map<string, number[]>()
  private runs: Map<number, number[]> | undefined
  private readonly runCursor = new Map<number, number>()

  constructor(private readonly line: string) {}

  /** The ']' that closes the '[' at `open` (escapes skipped), or -1. */
  closingBracket(open: number): number {
    if (this.brackets === undefined) {
      const brackets = new Map<number, number>()
      const stack: number[] = []
      for (let index = 0; index < this.line.length; index++) {
        const char = this.line[index]
        if (char === '\\') index++
        else if (char === '[') stack.push(index)
        else if (char === ']') {
          const opening = stack.pop()
          if (opening !== undefined) brackets.set(opening, index)
        }
      }
      this.brackets = brackets
    }
    return this.brackets.get(open) ?? -1
  }

  /** The first `char` at or after `from`, or -1. */
  next(char: string, from: number): number {
    let list = this.positions.get(char)
    if (list === undefined) {
      list = []
      for (let at = this.line.indexOf(char); at !== -1; at = this.line.indexOf(char, at + 1)) {
        list.push(at)
      }
      this.positions.set(char, list)
    }
    return firstFrom(list, from)
  }

  /** Start of the first run of exactly `length` backticks after `after`, or -1. */
  closingRun(after: number, length: number): number {
    if (this.runs === undefined) {
      const runs = new Map<number, number[]>()
      for (let at = this.line.indexOf('`'); at !== -1;) {
        const run = runLength(this.line, at, '`')
        const list = runs.get(run)
        if (list === undefined) runs.set(run, [at])
        else list.push(at)
        at = this.line.indexOf('`', at + run)
      }
      this.runs = runs
    }
    const list = this.runs.get(length) ?? []
    // The scan only moves forward, so each list is walked once.
    let cursor = this.runCursor.get(length) ?? 0
    while (cursor < list.length && (list[cursor] ?? 0) <= after) cursor++
    this.runCursor.set(length, cursor)
    return list[cursor] ?? -1
  }

  /**
   * `[text](destination)` or `[text][label]` opening at `open`: where the text ends (its ']')
   * and where the whole link ends, or null. Very long links are taken as plain text.
   */
  bracketLink(open: number): { textEnd: number; end: number } | null {
    const close = this.closingBracket(open)
    if (close === -1 || close - open > MAX_LINK_SPAN) return null
    const after = this.line[close + 1]
    if (after !== '(' && after !== '[') return null
    const end = this.next(after === '(' ? ')' : ']', close + 2)
    return end === -1 || end - close > MAX_LINK_SPAN ? null : { textEnd: close, end: end + 1 }
  }
}

/**
 * Converts one line of Markdown (block markers already removed) to plain text. Wikilinks become
 * their display text, other links their text, code spans their content; emphasis, HTML tags,
 * comments and footnote references go. Tags found in plain text are appended to `tags`.
 */
function convertInline(line: string, spans: LinkSpan[], tags: string[]): InlineResult {
  const out = new TextBuilder()
  const mentions = new Map<number, TextRange>()
  const lookup = new LineIndex(line)
  /** Where a Markdown link's text ends -> where the link ends: its destination is skipped. */
  const skips = new Map<number, number>()
  let span = 0
  let index = 0
  while (index < line.length) {
    const skipTo = skips.get(index)
    if (skipTo !== undefined) {
      index = skipTo
      continue
    }
    const next = spans[span]
    if (next !== undefined && next.start <= index) {
      if (next.start === index) {
        const start = out.position
        out.add(linkDisplay(next.link))
        mentions.set(next.index, { start, end: out.position })
        index = next.end
      }
      span++
      continue
    }
    const char = line[index] ?? ''
    const following = line[index + 1] ?? ''
    if (char === '\\' && asciiPunctuation.test(following)) {
      out.add(following)
      index += 2
    } else if (char === '`') {
      const run = runLength(line, index, '`')
      const close = lookup.closingRun(index + run - 1, run)
      if (close === -1) {
        index += run
      } else {
        out.add(line.slice(index + run, close))
        index = close + run
      }
    } else if (line.startsWith('<!--', index)) {
      const close = line.indexOf('-->', index + 4)
      if (close === -1) return { text: out.finish(), mentions, commentOpen: true }
      index = close + 3
    } else if (char === '<') {
      autolink.lastIndex = index
      const auto = autolink.exec(line)
      htmlTag.lastIndex = index
      const tag = auto === null ? htmlTag.exec(line) : null
      if (auto !== null) {
        out.add(auto[1] ?? '')
        index += auto[0].length
      } else if (tag !== null) {
        out.add(' ')
        index += tag[0].length
      } else {
        out.add(char)
        index++
      }
    } else if (char === '[' || (char === '!' && following === '[')) {
      const open = char === '!' ? index + 1 : index
      if (char === '[' && following === '^') {
        const close = lookup.next(']', index)
        if (close !== -1 && close - index <= MAX_LINK_SPAN) {
          index = close + 1
          continue
        }
      }
      const link = lookup.bracketLink(open)
      if (link === null) {
        out.add(char)
        index++
      } else {
        skips.set(link.textEnd, link.end)
        index = open + 1
      }
    } else if (
      char === '*' ||
      (char === '~' && following === '~') ||
      (char === '=' && following === '=')
    ) {
      index += runLength(line, index, char)
    } else if (char === '_') {
      const run = runLength(line, index, '_')
      const before = line[index - 1] ?? ''
      const after = line[index + run] ?? ''
      if (wordChar.test(before) && wordChar.test(after)) out.add(line.slice(index, index + run))
      index += run
    } else if (char === '#' && (index === 0 || space.test(line[index - 1] ?? ''))) {
      tagBody.lastIndex = index + 1
      const body = tagBody.exec(line)?.[0]
      if (body !== undefined && isValidTag(body)) tags.push(body)
      const length = body === undefined ? 1 : body.length + 1
      out.add(line.slice(index, index + length))
      index += length
    } else if (char === '|') {
      out.add(' ')
      index++
    } else {
      // Ordinary text up to the next character that may start some syntax, in one step.
      plainText.lastIndex = index
      const plain = plainText.exec(line)?.[0] ?? char
      out.add(plain)
      index += plain.length
    }
  }
  return { text: out.finish(), mentions, commentOpen: false }
}

const sentenceMark = /[.!?…]/u

/** Start of the sentence holding `before`, looking back at most `reach` characters. */
function sentenceStart(text: string, before: number, reach: number): number {
  const limit = Math.max(0, before - reach)
  for (let index = before - 1; index > limit; index--) {
    if (space.test(text[index] ?? '') && sentenceMark.test(text[index - 1] ?? '')) {
      return index + 1
    }
  }
  return limit
}

/** End of the sentence holding `after`, looking ahead at most `reach` characters. */
function sentenceEnd(text: string, after: number, reach: number): number {
  const limit = Math.min(text.length, after + reach)
  for (let index = after; index < limit; index++) {
    if (
      sentenceMark.test(text[index] ?? '') &&
      (index + 1 === text.length || space.test(text[index + 1] ?? ''))
    ) {
      return index + 1
    }
  }
  return limit
}

/**
 * The context of a mention within a line of plain text: the line if short enough, else its
 * sentence, else a window around the mention cut at spaces. Cuts are marked with '…'.
 */
export function boundContext(
  text: string,
  mention: TextRange,
): { context: string; mention: TextRange } {
  if (text.length <= CONTEXT_MAX_LENGTH) return { context: text, mention }
  const budget = CONTEXT_MAX_LENGTH - 2
  // A sentence that does not end within reach is too long to show whole anyway.
  let from = sentenceStart(text, mention.start, CONTEXT_MAX_LENGTH)
  let to = sentenceEnd(text, mention.end, CONTEXT_MAX_LENGTH)
  if (to - from > budget) {
    const sentenceFrom = from
    const sentenceTo = to
    from = Math.max(sentenceFrom, mention.start - 60)
    if (from > sentenceFrom) {
      const cut = text.slice(from, mention.start).search(space)
      if (cut !== -1) from += cut + 1
    }
    to = Math.min(sentenceTo, from + budget)
    if (to < mention.end) {
      to = Math.min(sentenceTo, mention.end, from + budget)
      if (to < mention.end) {
        from = Math.max(sentenceFrom, mention.start)
        to = Math.min(sentenceTo, from + budget)
      }
    }
    if (to < sentenceTo && to > mention.end) {
      const cut = text.slice(mention.end, to).lastIndexOf(' ')
      if (cut > 0) to = mention.end + cut
    }
  }
  const prefix = from > 0 ? '…' : ''
  const suffix = to < text.length ? '…' : ''
  const shift = prefix.length - from
  const body = text.slice(from, to)
  return {
    context: prefix + body + suffix,
    mention: {
      start: Math.max(prefix.length, mention.start + shift),
      end: Math.min(prefix.length + body.length, mention.end + shift),
    },
  }
}

interface LineInfo {
  start: number
  end: number
}

function splitLines(body: string): LineInfo[] {
  const result: LineInfo[] = []
  let start = 0
  for (;;) {
    const newline = body.indexOf('\n', start)
    const end = newline === -1 ? body.length : newline
    result.push({ start, end: body[end - 1] === '\r' ? end - 1 : end })
    if (newline === -1) return result
    start = newline + 1
  }
}

/** Where each line of `text` starts. */
function lineStartsOf(text: string): number[] {
  const starts = [0]
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
    starts.push(at + 1)
  }
  return starts
}

/** The 0-based line holding `offset`, by binary search over `starts`. */
function lineAt(starts: readonly number[], offset: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if ((starts[middle] ?? 0) <= offset) low = middle
    else high = middle - 1
  }
  return low
}

/** Removes quote, list, task and callout markers; returns how many characters went. */
function blockPrefixLength(line: string): number {
  let rest = line
  for (let match = quoteMarker.exec(rest); match !== null; match = quoteMarker.exec(rest)) {
    rest = rest.slice(match[0].length)
  }
  rest = rest.slice(listMarker.exec(rest)?.[0].length ?? 0)
  rest = rest.slice(taskBox.exec(rest)?.[0].length ?? 0)
  rest = rest.slice(calloutMarker.exec(rest)?.[0].length ?? 0)
  return line.length - rest.length
}

/**
 * Plain text, headings, inline tags and wikilinks (each with the plain text around it) of a
 * Markdown body without frontmatter. Fenced code follows the same rule as wikilinks: its content
 * is text, never headings, tags or links.
 */
export function analyzeBody(input: string): BodyAnalysis {
  const body = input.startsWith('\uFEFF') ? input.slice(1) : input
  // One reading of the body gives code fences and links, by the same rules as everywhere else.
  const scan = scanBody(body)
  const fences = scan.fences
  const allLinks = scan.links.slice(0, MAX_LINKS).map((parsed) => parsed.link)
  const contexts = new Map<number, { context: string; mention: TextRange }>()
  const textLines: string[] = []
  const headings: NoteHeading[] = []
  const foundTags: string[] = []
  let fence = 0
  let link = 0
  let inComment = false

  for (const { start, end } of splitLines(body)) {
    while (fence < fences.length && (fences[fence]?.end ?? 0) <= start) fence++
    const block = fences[fence]
    const line = body.slice(start, end)
    if (block !== undefined && block.start <= start) {
      const newline = body.indexOf('\n', start)
      const lastLine = newline === -1 || newline + 1 >= block.end
      const delimiter = start === block.start || (lastLine && fenceLine.test(line))
      if (!delimiter) {
        const code = new TextBuilder()
        code.add(line)
        if (code.finish() !== '') textLines.push(code.finish())
      }
      continue
    }

    let contentStart = start
    if (inComment) {
      const close = line.indexOf('-->')
      if (close === -1) continue
      contentStart = start + close + 3
    } else {
      if (thematicBreak.test(line) || tableSeparator.test(line)) continue
    }

    let level = 0
    let content = body.slice(contentStart, end)
    const heading = contentStart === start ? atxHeading.exec(line) : null
    if (heading !== null) {
      level = heading[1]?.length ?? 0
      const text = heading[2] ?? ''
      contentStart = end - text.length
      content = text.replace(closingHashes, '').trimEnd()
    } else if (contentStart === start) {
      const prefix = blockPrefixLength(content)
      contentStart += prefix
      content = content.slice(prefix)
    }

    const spans: LinkSpan[] = []
    while (link < allLinks.length && (allLinks[link]?.start ?? 0) < end) {
      const current = allLinks[link]
      if (current !== undefined && current.start >= contentStart) {
        spans.push({
          link: current,
          start: current.start - contentStart,
          end: current.end - contentStart,
          index: link,
        })
      }
      link++
    }

    const tags: string[] = []
    const converted = convertInline(content, spans, tags)
    inComment = converted.commentOpen
    if (level > 0 && converted.text !== '' && headings.length < MAX_HEADINGS) {
      headings.push({ level, text: converted.text })
    }
    for (const tag of tags) foundTags.push(tag)
    if (converted.text !== '') textLines.push(converted.text)
    for (const [index, mention] of converted.mentions) {
      contexts.set(index, boundContext(converted.text, mention))
    }
  }

  const tags: string[] = []
  addTags(tags, new Set(), foundTags)
  const lineStarts = lineStartsOf(body)
  const links = allLinks.map((wikiLink, index): AnalyzedLink => {
    const display = linkDisplay(wikiLink)
    const found = contexts.get(index) ?? boundContext(display, { start: 0, end: display.length })
    const result: AnalyzedLink = {
      target: wikiLink.target,
      embed: wikiLink.embed,
      context: found.context,
      mention: found.mention,
      line: lineAt(lineStarts, wikiLink.start),
    }
    if (wikiLink.heading !== undefined) result.heading = wikiLink.heading
    return result
  })
  return { text: textLines.join('\n'), headings, tags, links }
}
