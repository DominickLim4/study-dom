import { Marked, Tokenizer, type TokenizerExtension, type Tokens } from 'marked'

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
    return {
      type: TOKEN.rawBlock,
      raw: definition.raw,
      text: definition.raw.replace(/\n+$/, ''),
      kind: 'definition',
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
        const token = base.table.call(this, src)
        if (!token) return false
        if (!hasCellsBeyondHeader(token)) return token
        const block = { type: TOKEN.rawBlock, raw: token.raw, text: token.raw.replace(/\n+$/, '') }
        return block as unknown as Tokens.Table
      },
      // Lists are parsed by CommonMark rules and handed to the codec's own list handler.
      list(this: Tokenizer, src: string) {
        const token = base.list.call(this, src)
        if (token) (token as { type: string }).type = TOKEN.noteList
        return token ?? false
      },
    },
    extensions: [
      footnoteDefinitionExtension,
      definitionExtension,
      mathBlockExtension,
      wikiLinkExtension,
      ...rawInlineExtensions,
    ],
  })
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
