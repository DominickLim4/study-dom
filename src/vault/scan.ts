/**
 * One reading of the structure of a note body, shared by everything in the vault that must agree
 * on where Markdown is syntax and not text: wikilinks (backlinks, rename) and tasks.
 *
 * Blocks follow CommonMark containers (quotes, list items with their indentation, lazy paragraph
 * lines), fenced and indented code, HTML blocks and Obsidian comment blocks, as the note editor
 * reads them. Inside each paragraph, inline code, HTML comments, Obsidian comments, escapes and
 * wikilinks are found in order: whichever starts first wins, and none reaches past its paragraph.
 *
 * Everything runs in time proportional to the body's length (times the nesting depth, which is
 * capped), whatever it holds.
 */

export interface WikiLink {
  /** The link as written, '!' of an embed included: `body.slice(start, end) === raw`. */
  raw: string
  /** File name or path, spaces around it trimmed; '' for a link to a heading of the same note. */
  target: string
  heading?: string
  alias?: string
  embed: boolean
  start: number
  end: number
}

export interface ParsedLink {
  link: WikiLink
  /** Where the trimmed target text sits in the body: the only span a rename rewrites. */
  targetStart: number
  targetEnd: number
}

/**
 * A stretch of the body whose text is not read for links or task fields: fenced code, inline code,
 * an HTML comment, an Obsidian comment, or a wikilink (read only as a link).
 */
export interface Span {
  kind: 'fence' | 'code' | 'html-comment' | 'comment' | 'wikilink'
  start: number
  end: number
}

export interface Range {
  start: number
  end: number
}

/** A list item whose first line starts its content with a task box. */
export interface TaskItem {
  /** Index of the line in the body, 0 for the first; LF, CRLF and a lone CR each end a line. */
  line: number
  lineStart: number
  /** End of the line, its line break excluded. */
  lineEnd: number
  /** Offset of the box's '['. */
  box: number
  /** How many task items enclose this one. */
  depth: number
}

/** A fenced code block, from the start of the opening line to the start of the first line after. */
export interface Fence extends Range {
  /** Quotes and list items around the fence; 0 at the top level of the body. */
  depth: number
  /** Columns of spaces before the opening fence, inside its containers (0 to 3). */
  indent: number
  /** The info string after the opening fence, trimmed: '' for none, 'py', 'quiz'… */
  info: string
  /** Start of the line after the opening one (the end of the body when there is none). */
  contentStart: number
  /** Start of the closing line; where the block stopped when it was never closed. */
  contentEnd: number
  /** False when the block ran to the end of the body or of its container without a closing fence. */
  closed: boolean
}

export interface BodyScan {
  links: ParsedLink[]
  /** In body order, never overlapping. */
  spans: Span[]
  tasks: TaskItem[]
  /** Fenced code blocks, in body order. */
  fences: Fence[]
}

/** Containers nested deeper than this are read as text, so hostile nesting stays linear. */
export const MAX_NESTING = 100
/** Longer lines are not checked for a bare HTML tag (an HTML block of CommonMark's kind 7). */
const MAX_TAG_LINE = 4000

const BOM = String.fromCharCode(0xfeff)
const lineBreak = /[\r\n]/gu
/** Characters that never start inline syntax the scanner handles. */
const plainText = /[^\\[`<%]+/uy
const asciiPunctuation = /^[!-/:-@[-`{-~]$/u

const HTML_BLOCK_TAGS =
  'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul'
const rawTextTag = /^<(script|pre|style|textarea)(?:[ \t>]|$)/iu
const blockTag = new RegExp(`^</?(?:${HTML_BLOCK_TAGS})(?:[ \\t>]|/>|$)`, 'iu')
const attribute = `[ \\t]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \\t]*=[ \\t]*(?:[^ \\t"'=<>\`]+|'[^']*'|"[^"]*"))?`
const openTag = new RegExp(`^<[A-Za-z][A-Za-z0-9-]*(?:${attribute})*[ \\t]*/?>[ \\t]*$`, 'u')
const closeTag = /^<\/[A-Za-z][A-Za-z0-9-]*[ \t]*>[ \t]*$/u

type Container =
  { kind: 'quote' } | { kind: 'item'; required: number; hasContent: boolean; task: boolean }

/** The open leaf block; `depth` is how many containers held it when it opened. */
type Leaf =
  | { kind: 'none' }
  | { kind: 'paragraph'; depth: number; start: number; end: number }
  | {
      kind: 'fence'
      depth: number
      start: number
      char: string
      length: number
      indent: number
      info: string
      contentStart: number
    }
  | { kind: 'indented'; depth: number; start: number; end: number }
  /** `until`: the text that ends it (lower case), or null when a blank line does. */
  | { kind: 'html'; depth: number; start: number; end: number; until: string | null }
  | { kind: 'html-comment'; depth: number; start: number }
  /** An Obsidian comment block; `close` is the offset of the '%%' that ends it. */
  | { kind: 'comment'; depth: number; start: number; close: number }

const NO_LEAF: Leaf = { kind: 'none' }

interface Position {
  offset: number
  /** Visual column, tabs to multiples of 4. Inside a partly consumed tab, `offset` is the tab. */
  column: number
}

interface Indent extends Position {
  /** Columns of spaces and tabs from the position it was measured at. */
  columns: number
}

function isSpaceOrTab(char: string | undefined): boolean {
  return char === ' ' || char === '\t'
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9'
}

/** First value in an ascending list that is at least `from`, or -1. */
function firstAtLeast(sorted: readonly number[], from: number): number {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((sorted[middle] ?? 0) < from) low = middle + 1
    else high = middle
  }
  return sorted[low] ?? -1
}

function runLength(text: string, start: number, char: string): number {
  let end = start
  while (text[end] === char) end++
  return end - start
}

/** The link whose '[[' is at `open`, or null if none starts there before `limit`. */
function linkAt(body: string, open: number, embed: boolean, limit: number): ParsedLink | null {
  const contentStart = open + 2
  let close = contentStart
  for (;;) {
    if (close >= limit) return null
    const char = body[close]
    if (char === '\n' || char === '\r') return null
    if (body.startsWith(']]', close)) break
    // A later opening starts the real link; the scan reaches it next.
    if (body.startsWith('[[', close)) return null
    close++
  }

  const content = body.slice(contentStart, close)
  const pipe = content.indexOf('|')
  // Inside a table the pipe is written escaped: '[[Nota\|apelido]]'. A name cannot hold '\'.
  const targetPartEnd =
    pipe === -1 ? content.length : pipe > 0 && content[pipe - 1] === '\\' ? pipe - 1 : pipe
  const targetPart = content.slice(0, targetPartEnd)
  const hash = targetPart.indexOf('#')
  const rawTarget = hash === -1 ? targetPart : targetPart.slice(0, hash)
  const target = rawTarget.trim()
  const heading = hash === -1 ? undefined : targetPart.slice(hash + 1).trim()
  if (target === '' && (heading === undefined || heading === '')) return null

  const start = embed ? open - 1 : open
  const end = close + 2
  const link: WikiLink = { raw: body.slice(start, end), target, embed, start, end }
  if (heading !== undefined) link.heading = heading
  if (pipe !== -1) link.alias = content.slice(pipe + 1)
  const targetStart = contentStart + rawTarget.length - rawTarget.trimStart().length
  return { link, targetStart, targetEnd: targetStart + target.length }
}

/** Where the closing delimiters of inline spans are; built once per text, on first need. */
class Delimiters {
  /** Starts of maximal backtick runs, by run length. */
  readonly ticks = new Map<number, number[]>()
  /** Every offset where '%%' starts (overlapping: '%%%' has two). */
  readonly percents: number[] = []
  /** Every offset where '-->' starts. */
  readonly commentEnds: number[] = []

  constructor(text: string) {
    for (let at = text.indexOf('`'); at !== -1;) {
      const run = runLength(text, at, '`')
      const list = this.ticks.get(run)
      if (list === undefined) this.ticks.set(run, [at])
      else list.push(at)
      at = text.indexOf('`', at + run)
    }
    for (let at = text.indexOf('%%'); at !== -1; at = text.indexOf('%%', at + 1)) {
      this.percents.push(at)
    }
    for (let at = text.indexOf('-->'); at !== -1; at = text.indexOf('-->', at + 1)) {
      this.commentEnds.push(at)
    }
  }
}

class Scanner {
  private delimiters: Delimiters | undefined
  private readonly links: ParsedLink[] = []
  private readonly spans: Span[] = []
  private readonly tasks: TaskItem[] = []
  private readonly fences: Fence[] = []
  private readonly stack: Container[] = []
  private leaf: Leaf = NO_LEAF
  /** How many leading containers a blank line matches; null when the stack changed since. */
  private blankMatch: number | null = null
  private line = 0
  private lineStart = 0
  private lineEnd = 0
  /** Start of the next line; past the end of the body on the last line. */
  private next = 0

  constructor(private readonly body: string) {}

  scan(): BodyScan {
    const body = this.body
    let start = body.startsWith(BOM) ? 1 : 0
    for (let line = 0; ; line++) {
      lineBreak.lastIndex = start
      const found = lineBreak.exec(body)
      const end = found === null ? body.length : found.index
      this.line = line
      this.lineStart = start
      this.lineEnd = end
      this.next =
        found === null ? body.length + 1 : body.startsWith('\r\n', end) ? end + 2 : end + 1
      this.processLine()
      if (found === null) break
      start = this.next
    }
    this.lineStart = body.length
    this.closeContainers(0)
    this.closeLeaf()
    return { links: this.links, spans: this.spans, tasks: this.tasks, fences: this.fences }
  }

  /** Scans `[start, end)` of the text as the inline content of one paragraph. */
  inline(start: number, end: number): Span[] {
    this.inlineBlock(start, end)
    return this.spans
  }

  // ---- positions ----------------------------------------------------------------------------

  private indent(position: Position): Indent {
    let { offset, column } = position
    while (offset < this.lineEnd) {
      const char = this.body[offset]
      if (char === ' ') column++
      else if (char === '\t') column = (Math.floor(column / 4) + 1) * 4
      else break
      offset++
    }
    return { offset, column, columns: column - position.column }
  }

  /** Consumes `columns` columns of spaces and tabs, splitting a tab if needed. */
  private advance(position: Position, columns: number): Position {
    let { offset, column } = position
    let left = columns
    while (left > 0 && offset < this.lineEnd) {
      const char = this.body[offset]
      if (char === ' ') {
        offset++
        column++
        left--
      } else if (char === '\t') {
        const stop = (Math.floor(column / 4) + 1) * 4
        if (stop - column <= left) {
          left -= stop - column
          column = stop
          offset++
        } else {
          column += left
          left = 0
        }
      } else {
        break
      }
    }
    return { offset, column }
  }

  /** Past a quote's '>' at `at` and the one space or tab column after it, if any. */
  private afterQuote(at: Indent): Position {
    const position = { offset: at.offset + 1, column: at.column + 1 }
    return isSpaceOrTab(this.body[position.offset]) && position.offset < this.lineEnd
      ? this.advance(position, 1)
      : position
  }

  private isBlankFrom(offset: number): boolean {
    for (let at = offset; at < this.lineEnd; at++) if (!isSpaceOrTab(this.body[at])) return false
    return true
  }

  private get table(): Delimiters {
    this.delimiters ??= new Delimiters(this.body)
    return this.delimiters
  }

  // ---- lines --------------------------------------------------------------------------------

  private processLine(): void {
    const body = this.body
    const stack = this.stack
    let position: Position = { offset: this.lineStart, column: 0 }
    let matched = 0
    let indent = this.indent(position)
    // A blank line matches the same leading items as the last one did, until the stack changes.
    if (indent.offset >= this.lineEnd) matched = this.blankMatched()
    while (matched < stack.length) {
      const container = stack[matched]
      if (container === undefined) break
      if (container.kind === 'quote') {
        if (indent.columns > 3 || indent.offset >= this.lineEnd || body[indent.offset] !== '>')
          break
        position = this.afterQuote(indent)
        indent = this.indent(position)
      } else if (indent.offset >= this.lineEnd) {
        // A blank line stays in an item, unless the item has had nothing yet but its marker.
        if (!container.hasContent) break
      } else if (indent.columns >= container.required) {
        position = this.advance(position, container.required)
        // Still inside the same run of spaces: it ends where it did.
        indent = { ...indent, columns: indent.columns - container.required }
      } else {
        break
      }
      matched++
    }
    const allMatched = matched === stack.length
    const blank = indent.offset >= this.lineEnd
    if (!blank) {
      for (let index = 0; index < matched; index++) {
        const container = stack[index]
        if (container?.kind === 'item' && !container.hasContent) {
          container.hasContent = true
          this.blankMatch = null
        }
      }
    }

    if (allMatched && this.continueLeaf(position, indent, blank)) return
    this.startBlocks(position, matched, allMatched)
  }

  /** Feeds the line to an open fence, comment or HTML block; true when it took the line. */
  private continueLeaf(position: Position, indent: Indent, blank: boolean): boolean {
    const leaf = this.leaf
    switch (leaf.kind) {
      case 'fence':
        if (indent.columns <= 3 && this.closesFence(indent.offset, leaf.char, leaf.length)) {
          this.fences.push(this.fence(leaf, Math.min(this.next, this.body.length), true))
          this.spans.push({ kind: 'fence', start: leaf.start, end: this.lineEnd })
          this.leaf = NO_LEAF
        }
        return true
      case 'comment':
        if (leaf.close < this.lineEnd) {
          this.spans.push({ kind: 'comment', start: leaf.start, end: this.lineEnd })
          this.leaf = NO_LEAF
        }
        return true
      case 'html-comment': {
        const close = firstAtLeast(this.table.commentEnds, position.offset)
        if (close !== -1 && close + 3 <= this.lineEnd) {
          this.spans.push({ kind: 'html-comment', start: leaf.start, end: close + 3 })
          this.leaf = NO_LEAF
          // CommonMark keeps the rest of that line in the HTML block; links there are still read.
          this.inlineBlock(close + 3, this.lineEnd)
        }
        return true
      }
      case 'html':
        if (leaf.until === null) {
          // Blocks of kinds 6 and 7 end at a blank line, and, as the editor reads them, where an
          // Obsidian comment block starts.
          if (blank || this.commentBlockClose(position, indent.offset) !== -1) {
            this.closeLeaf()
            return false
          }
          leaf.end = this.lineEnd
          return true
        }
        leaf.end = this.lineEnd
        if (this.lineHas(leaf.until, position.offset)) this.closeLeaf()
        return true
      case 'indented':
        if (blank) return true
        if (indent.columns >= 4) {
          leaf.end = this.lineEnd
          return true
        }
        this.closeLeaf()
        return false
      default:
        return false
    }
  }

  private startBlocks(start: Position, matched: number, allMatched: boolean): void {
    const body = this.body
    const stack = this.stack
    let position = start
    // Whether a block start here would interrupt a paragraph that the line otherwise continues.
    let interrupting = allMatched && this.leaf.kind === 'paragraph'
    // Paragraphs, and comment blocks as the editor reads them, go on over lazy lines.
    let maybeLazy = this.leaf.kind === 'paragraph' || this.leaf.kind === 'comment'
    // An object, so that the closure's assignment is seen after it runs.
    const containers = { closed: false }
    const closeUnmatched = () => {
      if (containers.closed) return
      containers.closed = true
      this.closeContainers(matched)
    }
    const openLeaf = (leaf: Leaf) => {
      closeUnmatched()
      this.closeLeaf()
      // The containers left open hold the leaf: an item kept open by a blank line and not matched
      // by this line (a fence at the margin after a list) is closed by now.
      this.leaf = leaf.kind === 'none' ? leaf : { ...leaf, depth: stack.length }
    }

    for (;;) {
      const indent = this.indent(position)
      const at = indent.offset
      if (at >= this.lineEnd) break
      if (indent.columns >= 4) {
        // Indented code cannot interrupt a paragraph: the line continues it instead.
        if (maybeLazy) break
        openLeaf({ kind: 'indented', depth: stack.length, start: at, end: this.lineEnd })
        return
      }
      const char = body[at]
      const canNest = stack.length < MAX_NESTING
      if (char === '>' && canNest) {
        closeUnmatched()
        this.closeLeaf()
        stack.push({ kind: 'quote' })
        this.blankMatch = null
        position = this.afterQuote(indent)
        interrupting = false
        maybeLazy = false
        continue
      }
      if (char === '%') {
        // A comment block going on over a lazy line ends there rather than open another one.
        if (this.leaf.kind === 'comment' && this.leaf.close < this.lineEnd) break
        const close = this.commentBlockClose(position, at)
        if (close !== -1) {
          openLeaf({ kind: 'comment', depth: stack.length, start: at, close })
          return
        }
      }
      if (char === '#' && this.isAtxHeading(at)) {
        openLeaf(NO_LEAF)
        this.inlineBlock(at, this.lineEnd)
        return
      }
      if (char === '`' || char === '~') {
        const fence = this.fenceOpening(at)
        if (fence !== null) {
          openLeaf({
            kind: 'fence',
            depth: stack.length,
            start: this.lineStart,
            ...fence,
            indent: indent.columns,
            info: body.slice(at + fence.length, this.lineEnd).trim(),
            contentStart: Math.min(this.next, body.length),
          })
          return
        }
      }
      if (char === '<' && this.startHtml(at, interrupting, openLeaf)) return
      if (interrupting && (char === '=' || char === '-') && this.isSetextUnderline(at)) {
        // The paragraph becomes a heading; the underline itself holds nothing to read.
        this.closeLeaf()
        return
      }
      if ((char === '*' || char === '-' || char === '_') && this.isThematicBreak(at)) {
        openLeaf(NO_LEAF)
        return
      }
      const marker = canNest ? this.listMarker(at) : null
      if (marker !== null) {
        const after: Position = {
          offset: at + marker.length,
          column: indent.column + marker.length,
        }
        const rest = this.indent(after)
        const empty = rest.offset >= this.lineEnd
        // A list item interrupts a paragraph only if it has content and, when ordered, starts at 1.
        if (!(interrupting && (empty || (marker.ordered && marker.start !== 1)))) {
          closeUnmatched()
          this.closeLeaf()
          // Content starts 1 to 4 columns after the marker; with 5 or more, it is indented code.
          const padding = empty || rest.columns > 4 ? 1 : rest.columns
          const content = empty ? after : this.advance(after, padding)
          const task = !empty && this.isTaskBox(content.offset)
          if (task) {
            let depth = 0
            for (const container of stack) if (container.kind === 'item' && container.task) depth++
            this.tasks.push({
              line: this.line,
              lineStart: this.lineStart,
              lineEnd: this.lineEnd,
              box: content.offset,
              depth,
            })
          }
          this.blankMatch = null
          stack.push({
            kind: 'item',
            required: indent.columns + marker.length + padding,
            hasContent: !empty,
            task,
          })
          position = content
          interrupting = false
          maybeLazy = false
          continue
        }
      }
      break
    }

    const indent = this.indent(position)
    const blank = indent.offset >= this.lineEnd
    if (!allMatched && !blank) {
      // A lazy continuation line: the paragraph or comment goes on and its containers stay open.
      const leaf = this.leaf
      if (leaf.kind === 'paragraph') {
        leaf.end = this.lineEnd
        return
      }
      if (leaf.kind === 'comment') {
        if (leaf.close < this.lineEnd) {
          this.spans.push({ kind: 'comment', start: leaf.start, end: this.lineEnd })
          this.leaf = NO_LEAF
        }
        return
      }
    }
    closeUnmatched()
    if (blank) {
      if (this.leaf.kind === 'paragraph') this.closeLeaf()
      return
    }
    if (this.leaf.kind === 'paragraph') {
      this.leaf.end = this.lineEnd
      return
    }
    this.closeLeaf()
    this.leaf = { kind: 'paragraph', depth: stack.length, start: indent.offset, end: this.lineEnd }
  }

  private closeContainers(keep: number): void {
    if (this.leaf.kind !== 'none' && this.leaf.depth > keep) this.closeLeaf()
    if (this.stack.length > keep) {
      this.stack.length = keep
      this.blankMatch = null
    }
  }

  /** Leading items that have content: a blank line stays in those and leaves at the first other. */
  private blankMatched(): number {
    if (this.blankMatch === null) {
      let count = 0
      for (const container of this.stack) {
        if (container.kind !== 'item' || !container.hasContent) break
        count++
      }
      this.blankMatch = count
    }
    return this.blankMatch
  }

  /** Ends the open leaf at the start of the current line (or at the end of the body). */
  private closeLeaf(): void {
    const leaf = this.leaf
    this.leaf = NO_LEAF
    switch (leaf.kind) {
      case 'paragraph':
      case 'indented':
      case 'html':
        // Indented code and HTML blocks are read like paragraphs for links, as they always were.
        this.inlineBlock(leaf.start, leaf.end)
        return
      case 'fence':
        this.fences.push(this.fence(leaf, this.lineStart, false))
        this.spans.push({ kind: 'fence', start: leaf.start, end: this.lineStart })
        return
      case 'html-comment':
      case 'comment':
        this.spans.push({ kind: leaf.kind, start: leaf.start, end: this.lineStart })
        return
      case 'none':
        return
    }
  }

  /** The record of a fenced block that ends at `end`; its closing line, if any, is the current one. */
  private fence(leaf: Extract<Leaf, { kind: 'fence' }>, end: number, closed: boolean): Fence {
    return {
      start: leaf.start,
      end,
      depth: leaf.depth,
      indent: leaf.indent,
      info: leaf.info,
      contentStart: leaf.contentStart,
      contentEnd: Math.max(leaf.contentStart, Math.min(this.lineStart, this.body.length)),
      closed,
    }
  }

  // ---- block starts -------------------------------------------------------------------------

  /**
   * The offset of the '%%' that closes an Obsidian comment block opening at `at`, or -1. As the
   * editor reads it: '%%' after up to three spaces, not closed on its own line, and closed by the
   * next '%%' anywhere after that line.
   */
  private commentBlockClose(position: Position, at: number): number {
    if (this.body[at + 1] !== '%' || at + 1 >= this.lineEnd) return -1
    if (at - position.offset > 3 || this.body.slice(position.offset, at).includes('\t')) return -1
    const percents = this.table.percents
    const sameLine = firstAtLeast(percents, at + 2)
    if (sameLine !== -1 && sameLine < this.lineEnd) return -1
    return firstAtLeast(percents, this.next)
  }

  private isAtxHeading(at: number): boolean {
    const hashes = runLength(this.body, at, '#')
    const after = at + hashes
    return hashes <= 6 && (after >= this.lineEnd || isSpaceOrTab(this.body[after]))
  }

  private fenceOpening(at: number): { char: string; length: number } | null {
    const char = this.body[at] ?? ''
    const length = runLength(this.body, at, char)
    if (length < 3) return null
    if (char === '`') {
      for (let index = at + length; index < this.lineEnd; index++) {
        if (this.body[index] === '`') return null
      }
    }
    return { char, length }
  }

  private closesFence(at: number, char: string, length: number): boolean {
    if (this.body[at] !== char) return false
    const run = runLength(this.body, at, char)
    return run >= length && this.isBlankFrom(at + run)
  }

  /** Opens an HTML block starting at `at`, if one does; kind 7 cannot interrupt a paragraph. */
  private startHtml(at: number, interrupting: boolean, openLeaf: (leaf: Leaf) => void): boolean {
    const body = this.body
    const depth = this.stack.length
    if (body.startsWith('<!--', at)) {
      const close = firstAtLeast(this.table.commentEnds, at + 2)
      if (close !== -1 && close + 3 <= this.lineEnd) {
        openLeaf(NO_LEAF)
        this.spans.push({ kind: 'html-comment', start: at, end: close + 3 })
        this.inlineBlock(close + 3, this.lineEnd)
      } else {
        openLeaf({ kind: 'html-comment', depth, start: at })
      }
      return true
    }
    const line = body.slice(at, this.lineEnd)
    let until: string | null | undefined
    const rawText = rawTextTag.exec(line)
    if (rawText !== null) until = `</${(rawText[1] ?? '').toLowerCase()}>`
    else if (line.startsWith('<?')) until = '?>'
    else if (line.startsWith('<![CDATA[')) until = ']]>'
    else if (/^<![A-Za-z]/u.test(line)) until = '>'
    else if (blockTag.test(line)) until = null
    else if (
      !interrupting &&
      line.length <= MAX_TAG_LINE &&
      !/^<(?:script|pre|style|textarea)\b/iu.test(line) &&
      (openTag.test(line) || closeTag.test(line))
    ) {
      until = null
    }
    if (until === undefined) return false
    openLeaf({ kind: 'html', depth, start: at, end: this.lineEnd, until })
    // Kinds 1 to 5 may end on the line they start.
    if (until !== null && this.lineHas(until, at + 2)) this.closeLeaf()
    return true
  }

  private lineHas(lowerNeedle: string, from: number): boolean {
    if (from >= this.lineEnd) return false
    return this.body.slice(from, this.lineEnd).toLowerCase().includes(lowerNeedle)
  }

  private isSetextUnderline(at: number): boolean {
    const char = this.body[at] ?? ''
    return this.isBlankFrom(at + runLength(this.body, at, char))
  }

  private isThematicBreak(at: number): boolean {
    const char = this.body[at]
    let count = 0
    for (let index = at; index < this.lineEnd; index++) {
      const current = this.body[index]
      if (current === char) count++
      else if (!isSpaceOrTab(current)) return false
    }
    return count >= 3
  }

  private listMarker(at: number): { length: number; ordered: boolean; start: number } | null {
    const body = this.body
    const char = body[at]
    let length: number
    let ordered = false
    let start = 0
    if (char === '-' || char === '+' || char === '*') {
      length = 1
    } else {
      let end = at
      while (end - at < 10 && isDigit(body[end])) end++
      const digits = end - at
      if (digits < 1 || digits > 9 || (body[end] !== '.' && body[end] !== ')')) return null
      length = digits + 1
      ordered = true
      start = Number(body.slice(at, end))
    }
    const after = at + length
    return after >= this.lineEnd || isSpaceOrTab(body[after]) ? { length, ordered, start } : null
  }

  /** '[ ]', '[x]' or '[X]' at `at`, followed by a space, a tab or the end of the line. */
  private isTaskBox(at: number): boolean {
    const body = this.body
    if (body[at] !== '[' || body[at + 2] !== ']' || at + 2 >= this.lineEnd) return false
    const mark = body[at + 1]
    if (mark !== ' ' && mark !== 'x' && mark !== 'X') return false
    return at + 3 >= this.lineEnd || isSpaceOrTab(body[at + 3])
  }

  // ---- inline -------------------------------------------------------------------------------

  /** Inline code, HTML comments, Obsidian comments, escapes and wikilinks within `[start, end)`. */
  private inlineBlock(start: number, end: number): void {
    const body = this.body
    let index = start
    /** Where the last backslash escape ended: a '!' escaped there does not make an embed. */
    let escapeEnd = -1
    while (index < end) {
      plainText.lastIndex = index
      if (plainText.test(body)) {
        index = plainText.lastIndex
        if (index >= end) break
      }
      const char = body[index]
      if (char === '\\') {
        index += index + 1 < end && asciiPunctuation.test(body[index + 1] ?? '') ? 2 : 1
        escapeEnd = index
      } else if (char === '`') {
        const run = runLength(body, index, '`')
        const close = firstAtLeast(this.table.ticks.get(run) ?? [], index + run)
        if (close !== -1 && close + run <= end) {
          this.spans.push({ kind: 'code', start: index, end: close + run })
          index = close + run
        } else {
          index += run
        }
      } else if (char === '<' && body.startsWith('<!--', index)) {
        index = this.closeSpan('html-comment', index, this.table.commentEnds, 3, end)
      } else if (char === '%' && body[index + 1] === '%' && index + 1 < end) {
        index = this.closeSpan('comment', index, this.table.percents, 2, end)
      } else if (char === '[' && body.startsWith('[[', index) && !body.startsWith('[[[', index)) {
        const embed = index > start && body[index - 1] === '!' && escapeEnd !== index
        const parsed = linkAt(body, index, embed, end)
        if (parsed === null) {
          index += 2
        } else {
          this.links.push(parsed)
          this.spans.push({ kind: 'wikilink', start: parsed.link.start, end: parsed.link.end })
          index = parsed.link.end
        }
      } else {
        index++
      }
    }
  }

  /** Records a span from `open` to its closing delimiter before `end`; returns where to go on. */
  private closeSpan(
    kind: 'html-comment' | 'comment',
    open: number,
    closers: readonly number[],
    closerLength: number,
    end: number,
  ): number {
    const close = firstAtLeast(closers, open + 2)
    if (close === -1 || close + closerLength > end) return open + 1
    this.spans.push({ kind, start: open, end: close + closerLength })
    return close + closerLength
  }
}

/** Reads the structure of a note body (without frontmatter). A leading byte order mark is skipped. */
export function scanBody(body: string): BodyScan {
  return new Scanner(body).scan()
}

/** The spans of `text.slice(start, end)` read alone, as the inline content of one paragraph. */
export function inlineSpans(text: string, start = 0, end = text.length): Span[] {
  return new Scanner(text).inline(start, end)
}
