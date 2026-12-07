import {
  Lexer,
  Marked,
  Tokenizer,
  type Token,
  type TokenizerExtension,
  type Tokens,
  type TokensList,
} from 'marked'

/**
 * Token types produced by the note lexer on top of CommonMark + GFM.
 *
 * - `rawInline`: source text the editor keeps verbatim (escapes, entities, inline HTML, footnote
 *   references, math, callout markers, bracketed fields). It becomes text with the `rawText` mark.
 * - `rawBlock`: a block kept verbatim (HTML blocks, footnote definitions, math blocks, link
 *   reference definitions).
 * - `wikiLink`: `[[target#heading|alias]]` and `![[embed]]`.
 * - `noteList`: marked's own CommonMark list token, renamed so the codec parses it instead of the
 *   editor library's line-based list handling.
 */
export const TOKEN = {
  rawInline: 'rawInline',
  rawBlock: 'rawBlock',
  wikiLink: 'wikiLink',
  noteList: 'noteList',
} as const

export interface WikiLinkParts {
  embed: boolean
  target: string
  heading: string | null
  alias: string | null
}

const WIKILINK = /^(!?)\[\[([^[\]\n]+?)\]\]/

/** Splits the inside of `[[...]]` at the first `|` (alias) and the first `#` before it. */
export function splitWikiLink(inner: string, embed: boolean): WikiLinkParts {
  const bar = inner.indexOf('|')
  const path = bar === -1 ? inner : inner.slice(0, bar)
  const alias = bar === -1 ? null : inner.slice(bar + 1)
  const hash = path.indexOf('#')
  return {
    embed,
    target: hash === -1 ? path : path.slice(0, hash),
    heading: hash === -1 ? null : path.slice(hash + 1),
    alias,
  }
}

export function formatWikiLink(parts: WikiLinkParts): string {
  const heading = parts.heading === null ? '' : `#${parts.heading}`
  const alias = parts.alias === null ? '' : `|${parts.alias}`
  return `${parts.embed ? '!' : ''}[[${parts.target}${heading}${alias}]]`
}

/**
 * Verbatim syntaxes the editor offers no other way to write. When typed as plain text in the
 * editor they are saved as written instead of escaped. Escapes, entities and HTML typed in the
 * editor stay literal text.
 */
export const TYPED_VERBATIM_KINDS = new Set([
  'obsidianComment',
  'footnoteRef',
  'calloutMarker',
  'bracketField',
  'mathDisplay',
  'math',
])

interface RawPattern {
  name: string
  /** Characters that can start the syntax; used to cut plain text runs. */
  starts: string[]
  pattern: RegExp
}

// Order matters only between patterns sharing a first character; each is anchored.
const RAW_INLINE_PATTERNS: RawPattern[] = [
  // Obsidian comment: %%…%%, which may span lines inside a paragraph.
  { name: 'obsidianComment', starts: ['%%'], pattern: /^%%[\s\S]*?%%/ },
  { name: 'footnoteRef', starts: ['[^'], pattern: /^\[\^[^\]\s]+\]/ },
  { name: 'calloutMarker', starts: ['[!'], pattern: /^\[![A-Za-z][\w-]*\][+-]?/ },
  // Dataview-style inline field: [key:: value]
  { name: 'bracketField', starts: ['['], pattern: /^\[[^[\]\n:]+::[^[\]\n]*\]/ },
  { name: 'mathDisplay', starts: ['$$'], pattern: /^\$\$(?:[^$\\]|\\[\s\S]|\$(?!\$))+?\$\$/ },
  // Inline math: no space just inside the dollars, so prices like "R$ 10" stay text. Kept
  // generous on purpose: verbatim text is never altered, so a false match costs nothing.
  {
    name: 'math',
    starts: ['$'],
    pattern: /^\$(?=[^\s$])(?:[^$\\\n]|\\.)*?[^\s\\$]\$|^\$[^\s$\\]\$/,
  },
  {
    name: 'entity',
    starts: ['&'],
    pattern: /^&(?:#\d{1,7}|#[xX][\da-fA-F]{1,6}|[A-Za-z][A-Za-z\d]{1,31});/,
  },
]

function earliestStart(src: string, starts: string[]): number | undefined {
  let best: number | undefined
  for (const start of starts) {
    const index = src.indexOf(start)
    if (index !== -1 && (best === undefined || index < best)) best = index
  }
  return best
}

const wikiLinkExtension: TokenizerExtension = {
  name: TOKEN.wikiLink,
  level: 'inline',
  start: (src) => earliestStart(src, ['[[', '![[']),
  tokenizer(src) {
    const match = WIKILINK.exec(src)
    if (!match) return undefined
    const parts = splitWikiLink(match[2] ?? '', match[1] === '!')
    return { type: TOKEN.wikiLink, raw: match[0], ...parts }
  },
}

const rawInlineExtensions: TokenizerExtension[] = RAW_INLINE_PATTERNS.map(
  ({ name, starts, pattern }) => ({
    name,
    level: 'inline',
    start: (src: string) => earliestStart(src, starts),
    tokenizer(src: string) {
      const match = pattern.exec(src)
      if (!match) return undefined
      return { type: TOKEN.rawInline, raw: match[0], text: match[0], kind: name }
    },
  }),
)

// Footnote definitions: a run of definition lines with their lazy continuation lines, plus
// indented continuation paragraphs after blank lines. The whole run is kept verbatim, so
// consecutive definitions stay on consecutive lines.
const FOOTNOTE_DEF_START = /^ {0,3}\[\^[^\]\s]+\]:/
const INDENTED = /^(?: {4}|\t)/

function footnoteDefinitionLength(src: string): number {
  if (!FOOTNOTE_DEF_START.test(src)) return 0
  const lines = src.split('\n')
  const isBlank = (index: number) => (lines[index] ?? '').trim() === ''
  let end = 0 // offset just after the last consumed line, without its line break
  let offset = 0 // offset of the start of line `i`
  let i = 0
  while (i < lines.length) {
    // A comment block after a definition is its own block, as after a paragraph.
    if (i > 0 && commentBlockLength(src.slice(offset)) > 0) break
    if (!isBlank(i)) {
      const line = lines[i] ?? ''
      end = offset + line.length
      offset += line.length + 1
      i++
      continue
    }
    let j = i
    let afterBlanks = offset
    while (j < lines.length && isBlank(j)) {
      afterBlanks += (lines[j] ?? '').length + 1
      j++
    }
    if (j >= lines.length || !INDENTED.test(lines[j] ?? '')) break
    offset = afterBlanks
    i = j
  }
  return end
}

/**
 * Inside list items marked lexes line by line, so a block extension could cut a paragraph that a
 * CommonMark reader continues (lazy continuation). Verbatim blocks only start after a finished
 * block.
 */
function continuesParagraph(tokens: { type: string; raw: string }[]): boolean {
  const last = tokens[tokens.length - 1]
  return (
    last !== undefined &&
    (last.type === 'paragraph' || last.type === 'text') &&
    !/\n[ \t]*\n$/.test(last.raw)
  )
}

const footnoteDefinitionExtension: TokenizerExtension = {
  name: 'footnoteDefinition',
  level: 'block',
  tokenizer(src, tokens) {
    if (continuesParagraph(tokens)) return undefined
    const length = footnoteDefinitionLength(src)
    if (length === 0) return undefined
    const raw = src.slice(0, length) + (src[length] === '\n' ? '\n' : '')
    return { type: TOKEN.rawBlock, raw, text: src.slice(0, length) }
  },
}

// Obsidian comment blocks: a line that opens `%%` without closing it on the same line, through the
// line holding the next `%%`, whatever lies between (lists, code, blank lines, wikilinks). Kept
// verbatim. Obsidian hides the whole span, so the block also ends a paragraph, a list, a quote or
// a table that a CommonMark reader would continue into it.
const COMMENT_OPENER = /^ {0,3}%%/

/** Length of the comment block at the start of `src` (without its last line break), or 0. */
function commentBlockLength(src: string): number {
  if (!COMMENT_OPENER.test(src)) return 0
  const firstLineEnd = src.indexOf('\n')
  if (firstLineEnd === -1) return 0
  const opening = src.indexOf('%%')
  // Closed on its own line: an inline comment in a paragraph.
  if (src.slice(opening + 2, firstLineEnd).includes('%%')) return 0
  const closing = src.indexOf('%%', firstLineEnd + 1)
  if (closing === -1) return 0
  const lineEnd = src.indexOf('\n', closing)
  return lineEnd === -1 ? src.length : lineEnd
}

/** How far a comment opener may be indented: 1 after a list (more is the item's), 3 elsewhere. */
type OpenerIndent = 1 | 3

/** Offset of the first line after the first that opens a comment block, or -1. */
function scanCommentOpener(src: string, maxIndent: OpenerIndent): number {
  for (const match of src.matchAll(new RegExp(`\\n {0,${String(maxIndent)}}%%`, 'g'))) {
    const at = match.index + 1
    if (commentBlockLength(src.slice(at)) > 0) return at
  }
  return -1
}

/** The lines of a text that open a comment block, as offsets of their starts, in order. */
interface CommentOpeners {
  /** Openers indented by at most one space. */
  readonly indent1: readonly number[]
  /** Openers indented by at most three spaces (all of them). */
  readonly indent3: readonly number[]
}

/**
 * Every line of `text` after the first that opens a comment block, found in one pass: the same
 * lines scanCommentOpener finds, since whether a line opens a block depends only on the text from
 * that line on.
 */
function commentOpenersOf(text: string): CommentOpeners {
  const indent1: number[] = []
  const indent3: number[] = []
  for (let at = text.indexOf('%%'); at !== -1; at = text.indexOf('%%', at + 1)) {
    let start = at
    while (start > 0 && at - start < 4 && text.charCodeAt(start - 1) === 0x20) start--
    // Only spaces, at most three, between a line break and the %%.
    if (start === 0 || at - start > 3 || text.charCodeAt(start - 1) !== 0x0a) continue
    if (commentBlockLength(text.slice(start)) === 0) continue
    indent3.push(start)
    if (at - start <= 1) indent1.push(start)
  }
  return { indent1, indent3 }
}

/** The first of `sorted` that is at least `from`, or undefined. */
function firstFrom(sorted: readonly number[], from: number): number | undefined {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((sorted[middle] ?? Infinity) < from) low = middle + 1
    else high = middle
  }
  return sorted[low]
}

/** A text a NoteLexer is reading block by block; its comment openers are found on first use. */
interface Reading {
  /** The lexer reading it; only its tokenizers read the rest of this text. */
  readonly lexer: object
  readonly text: string
  openers: CommentOpeners | null
}

/**
 * The texts being read, innermost last: a quote's or a list item's content is read while the text
 * holding it is. Lexing is synchronous, so the innermost entry is the reading whose tokenizers run.
 */
const readings: Reading[] = []

/**
 * Lexes note bodies, remembering which text each of its block passes reads. marked hands every
 * block tokenizer the rest of that text; looking for the next comment opener in the rest at every
 * block made a note's reading quadratic in its length (over a second for 300 KB). The openers of
 * each text are found once instead, and a tokenizer looks up the first one in the rest.
 */
class NoteLexer<ParserOutput = string, RendererOutput = string> extends Lexer<
  ParserOutput,
  RendererOutput
> {
  override blockTokens(src: string, tokens?: Token[], lastParagraphClipped?: boolean): Token[]
  override blockTokens(src: string, tokens?: TokensList, lastParagraphClipped?: boolean): TokensList
  override blockTokens(
    src: string,
    tokens?: Token[] | TokensList,
    lastParagraphClipped?: boolean,
  ): Token[] | TokensList {
    // In pedantic mode marked rewrites the text before reading it; the tokenizers then scan.
    const text = this.options.pedantic === true ? '' : src
    readings.push({ lexer: this, text, openers: null })
    try {
      return super.blockTokens(src, tokens as Token[], lastParagraphClipped)
    } finally {
      readings.pop()
    }
  }
}

/** The reader of the texts a tokenizer of the library makes itself: no lexer. */
const OWN_TEXTS = {}

/**
 * Runs a tokenizer of the library that may call the codec's tokenizers again on a text of its own
 * (marked's quote tokenizer does, on the quote rebuilt with a lazy line): no lexer reads the rest
 * of the text meanwhile, so those calls scan. Texts read by nested passes are still looked up.
 */
function withOwnTexts<T>(run: () => T): T {
  readings.push({ lexer: OWN_TEXTS, text: '', openers: null })
  try {
    return run()
  } finally {
    readings.pop()
  }
}

/**
 * For tests: the text plain scans for comment openers looked through, and, when `checkRest` is
 * set, a check at full cost that every text looked up is the rest of the text being read (a marked
 * version that reads otherwise would make the lookups wrong, not only slow).
 */
export const commentOpenerLookups = { scans: 0, scannedLength: 0, checkRest: false }

/**
 * Offset of the first line after the first of `src` that opens a comment block, or -1. `src` is
 * the rest of the text the innermost NoteLexer pass reads when `lexer` is that pass's lexer; its
 * openers are then looked up. Otherwise (another lexer, a text of its own) `src` is scanned.
 */
function nextCommentOpener(lexer: Lexer, src: string, maxIndent: OpenerIndent): number {
  const reading = readings[readings.length - 1]
  const offset = reading === undefined ? -1 : reading.text.length - src.length
  if (
    reading?.lexer !== lexer ||
    offset < 0 ||
    // Cheap checks that `src` is the end of the text (it always is, the way marked reads).
    (src !== '' &&
      (reading.text.charCodeAt(offset) !== src.charCodeAt(0) ||
        reading.text.charCodeAt(reading.text.length - 1) !== src.charCodeAt(src.length - 1)))
  ) {
    commentOpenerLookups.scans++
    commentOpenerLookups.scannedLength += src.length
    return scanCommentOpener(src, maxIndent)
  }
  if (commentOpenerLookups.checkRest && !reading.text.endsWith(src)) {
    throw new Error('A comment opener was looked up for a text that is not the rest being read.')
  }
  reading.openers ??= commentOpenersOf(reading.text)
  const openers = maxIndent === 1 ? reading.openers.indent1 : reading.openers.indent3
  // The opener must follow a line break inside `src`.
  const at = firstFrom(openers, offset + 1)
  return at === undefined ? -1 : at - offset
}

/** `src` up to a comment block that a list, quote or table would otherwise take in lazily. */
function beforeCommentBlock(lexer: Lexer, src: string, maxIndent: OpenerIndent): string {
  const at = nextCommentOpener(lexer, src, maxIndent)
  return at === -1 ? src : src.slice(0, at)
}

const commentBlockExtension: TokenizerExtension = {
  name: 'obsidianCommentBlock',
  level: 'block',
  // Lets the block end a paragraph, as Obsidian reads it.
  start(src) {
    const at = nextCommentOpener(this.lexer, src, 3)
    return at === -1 ? undefined : at
  },
  tokenizer(src, tokens) {
    const length = commentBlockLength(src)
    if (length === 0) return undefined
    const raw = src.slice(0, length) + (src[length] === '\n' ? '\n' : '')
    const rest = src.slice(raw.length)
    const previous = tokens[tokens.length - 1]
    return {
      type: TOKEN.rawBlock,
      raw,
      text: src.slice(0, length),
      kind: 'comment',
      // Whether the source had no blank line before or after the block; written back the same.
      joinedBefore:
        previous !== undefined && previous.type !== 'space' && !/\n[ \t]*\n$/.test(previous.raw),
      joinedAfter: rest !== '' && !/^[ \t]*(?:\n|$)/.test(rest),
    }
  },
}

/** Tags that open a CommonMark HTML block of kind 6, which may interrupt a paragraph. */
export const HTML_BLOCK_TAGS =
  'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul'

// $$ on its own opening line, closed by a line ending in $$, and followed by a blank line, the
// end, or a line that starts a block able to interrupt a paragraph. It neither interrupts nor is
// continued by a paragraph (no `start`), matching how a CommonMark reader groups the same lines;
// otherwise the lines stay paragraph text with inline verbatim math. A line of `-` or `=` is left
// out (after paragraph text it is a setext underline), and so are HTML tags that cannot interrupt
// a paragraph (kind 7, like <span>).
const INTERRUPTING_START = [
  ' {0,3}(?:',
  '#{1,6}(?:[ \\t]|$)|>|[-+*][ \\t]+\\S|1[.)][ \\t]+\\S|```|~~~',
  '|<(?:!--|\\?|![A-Za-z]|!\\[CDATA\\[|(?:script|pre|style|textarea)(?:[\\s>]|$)',
  `|/?(?:${HTML_BLOCK_TAGS})(?:[\\s/>]|$))`,
  '|(?:[*_][ \\t]*){3,}(?:\\n|$)',
  // An Obsidian comment block: an unclosed %% line with a %% later.
  '|%%(?![^\\n]*%%)[^\\n]*\\n[\\s\\S]*%%',
  // A GFM table: a row with a pipe, then a delimiter row.
  '|[^\\n]*\\|[^\\n]*\\n[ \\t]*\\|?[ \\t]*:?-+:?[ \\t]*(?:\\|[ \\t]*:?-+:?[ \\t]*)*\\|?[ \\t]*(?:\\n|$)',
  ')',
].join('')
const MATH_BLOCK = new RegExp(
  `^ {0,3}\\$\\$[^\\n]*\\n(?:[\\s\\S]*?\\n)?[^\\n]*\\$\\$[ \\t]*(?:\\n(?=[ \\t]*(?:\\n|$)|${INTERRUPTING_START})|$)`,
)

const mathBlockExtension: TokenizerExtension = {
  name: 'mathBlock',
  level: 'block',
  tokenizer(src, tokens) {
    if (continuesParagraph(tokens)) return undefined
    const match = MATH_BLOCK.exec(src)
    if (!match) return undefined
    return { type: TOKEN.rawBlock, raw: match[0], text: match[0].replace(/\n$/, '') }
  },
}

const base = new Tokenizer()

/**
 * Link reference definitions stay as written. marked keeps only the first definition of a label
 * and silently drops later ones from the token stream, which would delete their text on save;
 * every definition is kept here, and the first still resolves references (CommonMark's rule).
 */
const definitionExtension: TokenizerExtension = {
  name: 'linkDefinition',
  level: 'block',
  tokenizer(src, tokens) {
    if (continuesParagraph(tokens)) return undefined
    const tokenizer = (this.lexer as unknown as { tokenizer: Tokenizer }).tokenizer
    const definition = base.def.call(tokenizer, src)
    if (!definition) return undefined
    const links = this.lexer.tokens.links
    links[definition.tag] ??= { href: definition.href, title: definition.title }
    const rest = src.slice(definition.raw.length)
    return {
      type: TOKEN.rawBlock,
      raw: definition.raw,
      text: definition.raw.replace(/\n+$/, ''),
      kind: 'definition',
      // marked includes the blank lines after a definition in its text.
      joinedAfter:
        !/\n[ \t]*\n$/.test(definition.raw) && rest !== '' && !/^[ \t]*(?:\n|$)/.test(rest),
    }
  },
}

/** A marked instance that lexes note bodies. Each call returns an independent instance. */
export function createNoteMarked(): Marked {
  const marked = new Marked({ gfm: true, async: false })
  marked.use({
    tokenizer: {
      // Backslash escapes stay as written instead of becoming the bare character.
      escape(this: Tokenizer, src: string) {
        const token = base.escape.call(this, src)
        return token ? (verbatimToken(token.raw, 'escape') as unknown as Tokens.Escape) : false
      },
      // Inline HTML and comments stay as written; the editor never interprets them.
      tag(this: Tokenizer, src: string) {
        const token = base.tag.call(this, src)
        return token ? (verbatimToken(token.raw, 'html') as unknown as Tokens.Tag) : false
      },
      // GFM ignores cells beyond the header's count, so the text in them would vanish on save.
      // Such a table is kept verbatim instead.
      table(this: Tokenizer, src: string) {
        const token = base.table.call(this, beforeCommentBlock(this.lexer, src, 3))
        if (!token) return false
        if (!hasCellsBeyondHeader(token)) return token
        const block = { type: TOKEN.rawBlock, raw: token.raw, text: token.raw.replace(/\n+$/, '') }
        return block as unknown as Tokens.Table
      },
      // A bare URL ends where a %% comment starts; GFM would otherwise take the comment's opening
      // into the address, and Obsidian hides the comment first.
      url(this: Tokenizer, src: string) {
        const comment = src.indexOf('%%')
        return base.url.call(this, comment > 0 ? src.slice(0, comment) : src) ?? false
      },
      // HTML blocks of kinds 6 and 7 run to a blank line; they stop at a comment block too. Kinds 1
      // to 5 run to their own closing marker, which may enclose a %% line.
      html(this: Tokenizer, src: string) {
        const enclosing =
          /^ {0,3}<(?:!--|\?|![A-Za-z]|!\[CDATA\[|(?:script|pre|style|textarea)(?:[\s>]|$))/i
        const limited = enclosing.test(src) ? src : beforeCommentBlock(this.lexer, src, 3)
        return base.html.call(this, limited) ?? false
      },
      // A comment block right after a quote stays a block of its own (see the comment block).
      blockquote(this: Tokenizer, src: string) {
        const limited = beforeCommentBlock(this.lexer, src, 3)
        // On a lazy line of a nested quote, marked calls this tokenizer (or the list one) again
        // on the quote's text rebuilt without its markers, which is not the rest being read.
        return withOwnTexts(() => base.blockquote.call(this, limited)) ?? false
      },
      // Lists are parsed by CommonMark rules and handed to the codec's own list handler.
      list(this: Tokenizer, src: string) {
        const token = base.list.call(this, beforeCommentBlock(this.lexer, src, 1))
        if (token) (token as { type: string }).type = TOKEN.noteList
        return token ?? false
      },
    },
    extensions: [
      commentBlockExtension,
      footnoteDefinitionExtension,
      definitionExtension,
      mathBlockExtension,
      wikiLinkExtension,
      ...rawInlineExtensions,
    ],
  })
  // Every lexer of this instance is a NoteLexer: the editor library creates its own from `Lexer`.
  marked.Lexer = NoteLexer
  marked.lexer = (src, options) => new NoteLexer(options ?? marked.defaults).lex(src)
  return marked
}

function countCells(line: string): number {
  const trimmed = line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
  return trimmed.split(/(?<!\\)\|/).length
}

function hasCellsBeyondHeader(token: Tokens.Table): boolean {
  const lines = token.raw.replace(/\n+$/, '').split('\n')
  const columns = token.header.length
  return lines.some((line, index) => index !== 1 && countCells(line) > columns)
}

// marked's tokenizer overrides are typed to return the built-in token; the codec's own token
// types travel through the lexer unchanged, hence the casts at each override.
function verbatimToken(
  raw: string,
  kind: string,
): { type: string; raw: string; text: string; kind: string } {
  return { type: TOKEN.rawInline, raw, text: raw, kind }
}
