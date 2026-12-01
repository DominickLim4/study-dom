import type { JSONContent } from '@tiptap/core'
import { MarkdownManager } from '@tiptap/markdown'
import type { Marked } from 'marked'
import { noteSchemaExtensions } from './extensions'
import {
  autolinkHref,
  imageMarkdown,
  resetLinkSerial,
  wikiLinkParts,
  withEmphasisStyle,
  type AutolinkKind,
  type EmphasisStyle,
} from './nodes'
import {
  ALTERNATE_BULLET,
  ALTERNATE_DELIMITER,
  continuesList,
  escapeText,
  fitsTightItem,
  isList,
  trimBlankLines,
} from './render'
import { semanticKey, withoutEmptyParagraphs } from './semantic'
import { TOKEN, TYPED_VERBATIM_KINDS, createNoteMarked, formatWikiLink } from './syntax'

type MarkedOption = NonNullable<
  NonNullable<ConstructorParameters<typeof MarkdownManager>[0]>['marked']
>

interface Codec {
  manager: MarkdownManager
  marked: Marked
}

let codec: Codec | null = null

function getCodec(): Codec {
  if (codec) return codec
  // A private marked instance: MarkdownManager registers its tokenizers on the instance it
  // receives, so sharing the library default would accumulate them across instances.
  const marked = createNoteMarked()
  const manager = new MarkdownManager({
    marked: marked as unknown as MarkedOption,
    extensions: noteSchemaExtensions(),
  })
  overrideTextEncoding(manager)
  codec = { manager, marked }
  return codec
}

interface ManagerInternals {
  encodeTextForMarkdown: (text: string, node: JSONContent, parentNode?: JSONContent) => string
}

/**
 * The library escapes every `* _ [ ] ~ \` and encodes every `& < >` in plain text, which rewrites
 * ordinary prose (`a < b` becomes `a &lt; b`). Text is escaped only where it could become syntax
 * instead. The hook is an internal method, so its presence is checked on startup and the corpus
 * tests pin its behaviour.
 */
function overrideTextEncoding(manager: MarkdownManager): void {
  const internals = manager as unknown as ManagerInternals
  if (typeof internals.encodeTextForMarkdown !== 'function') {
    throw new Error('MarkdownManager no longer exposes encodeTextForMarkdown; review the codec.')
  }
  internals.encodeTextForMarkdown = (text, node, parentNode) => {
    if (parentNode?.type === 'codeBlock' || parentNode?.type === 'rawBlock') return text
    const marks = node.marks ?? []
    const verbatim = marks.some(
      (mark) =>
        mark.type === 'code' ||
        mark.type === 'rawText' ||
        (mark.type === 'link' && mark.attrs?.['autolink'] != null),
    )
    if (verbatim) return text
    return escapeText(
      text,
      marks.some((mark) => mark.type === 'link'),
    )
  }
}

/** Parses a note body (the text after the frontmatter) into an editor document. */
export function parseMarkdown(body: string): JSONContent {
  const { manager } = getCodec()
  resetLinkSerial()
  return withoutEmptyParagraphs(manager.parse(body))
}

/** Serializes an editor document into a note body: LF line breaks and one final line break. */
export function serializeMarkdown(doc: JSONContent): string {
  return withoutFrontmatterLookalike(serializeDocument(doc))
}

function serializeDocument(doc: JSONContent): string {
  const prepared = prepareForSerialize(doc)
  const render = (style: EmphasisStyle) =>
    withEmphasisStyle(style, () => {
      const markdown = trimBlankLines(getCodec().manager.renderNodes(prepared, prepared))
      return markdown === '' ? '' : `${markdown}\n`
    })
  const markdown = render('asterisks')
  if (!hasNestedEmphasis(prepared)) return markdown
  // Bold and italic overlap: check the result reads back as the document, and otherwise use the
  // underscore delimiters marked reads correctly.
  let target: string
  try {
    target = semanticKey(doc)
  } catch {
    return markdown
  }
  if (semanticKey(parseMarkdown(markdown)) === target) return markdown
  for (const style of ['underscoreBold', 'underscoreItalic'] as const) {
    const alternative = render(style)
    if (semanticKey(parseMarkdown(alternative)) === target) return alternative
  }
  return markdown
}

const FRONTMATTER_OPENING = /^(\uFEFF?)---\n/
const FRONTMATTER_CLOSING = /(?:^|\n)---\r?(?:\n|$)/

/**
 * A body never starts like a frontmatter block. A first line '---' with a later line '---' is
 * read as frontmatter by the vault (and by Obsidian) when the file has none, which would turn the
 * text between them into metadata. The first line is then written so it reads the same without
 * looking like a delimiter: a thematic break as '***', text (after a byte order mark) escaped as
 * '\---'. Bodies that do not start that way are returned unchanged.
 *
 * Applied to every body, whether or not its note has frontmatter: the codec only sees the body,
 * the cost is one line in a rare case, and a body that could be misread stays a hazard for any
 * reader that sees it alone (a note whose frontmatter is later removed, a copy of the body).
 */
export function withoutFrontmatterLookalike(markdown: string): string {
  const opening = FRONTMATTER_OPENING.exec(markdown)
  if (!opening) return markdown
  const rest = markdown.slice(opening[0].length)
  if (!FRONTMATTER_CLOSING.test(rest)) return markdown
  const bom = opening[1] ?? ''
  const rule = lexTopLevel(markdown)[0]?.type === 'hr'
  return `${bom}${rule ? '***' : '\\---'}\n${rest}`
}

function hasNestedEmphasis(node: JSONContent): boolean {
  if (node.type === 'text') {
    const types = new Set((node.marks ?? []).map((mark) => mark.type))
    return types.has('bold') && types.has('italic')
  }
  return (node.content ?? []).some(hasNestedEmphasis)
}

/** Top-level blocks of a body as the codec reads them; their texts concatenate to the body. */
export function lexTopLevel(body: string): { type: string; raw: string; kind: string | null }[] {
  return getCodec()
    .marked.lexer(body)
    .map((token) => {
      const kind = (token as { kind?: unknown }).kind
      return { type: token.type, raw: token.raw, kind: typeof kind === 'string' ? kind : null }
    })
}

/** Sibling blocks as serializing sees them: adjacent lists get distinct markers and spacing. */
export function prepareSiblings(content: JSONContent[]): JSONContent[] {
  return alignListSpacing(assignListMarkers(content))
}

// ---------------------------------------------------------------------------------------------
// Document clean-up shared by parsing and serializing

function prepareForSerialize(doc: JSONContent): JSONContent {
  return transformBlocks(withoutEmptyParagraphs(doc))
}

const TEXTBLOCKS = new Set(['paragraph', 'heading'])

function transformBlocks(node: JSONContent): JSONContent {
  if (TEXTBLOCKS.has(node.type ?? ''))
    return { ...node, content: prepareInline(node.content ?? []) }
  if (!node.content) return node
  const content: JSONContent[] = []
  for (const child of node.content) {
    if (child.type === 'rawBlock' && !isVerbatimBlock(textOf(child))) {
      content.push(...rawBlockAsParagraphs(textOf(child)))
    } else {
      content.push(transformBlocks(child))
    }
  }
  const result = { ...node, content: alignListSpacing(assignListMarkers(content)) }
  if (isList(result) && result.attrs?.['tight'] !== false && !content.every(fitsTightItem)) {
    result.attrs = { ...result.attrs, tight: false }
  }
  return result
}

/** Lists written as one Markdown list (bullet and task halves) share one spacing. */
function alignListSpacing(content: JSONContent[]): JSONContent[] {
  const result = [...content]
  let start = 0
  while (start < result.length) {
    let end = start + 1
    for (; end < result.length; end++) {
      const before = result[end - 1]
      const after = result[end]
      if (!before || !after || !continuesList(before, after)) break
    }
    const group = result.slice(start, end)
    if (group.length > 1 && group.some((list) => list.attrs?.['tight'] === false)) {
      for (let i = start; i < end; i++) {
        const list = result[i]
        if (list) result[i] = { ...list, attrs: { ...list.attrs, tight: false } }
      }
    }
    start = end
  }
  return result
}

function textOf(node: JSONContent): string {
  return (node.content ?? []).map((child) => child.text ?? '').join('')
}

function rawBlockAsParagraphs(text: string): JSONContent[] {
  return text
    .split(/\n[ \t]*\n/)
    .filter((chunk) => chunk.trim() !== '')
    .map((chunk) => ({ type: 'paragraph', content: [{ type: 'text', text: chunk }] }))
}

/** Adjacent lists of the same kind and marker would merge into one when read back. */
function assignListMarkers(content: JSONContent[]): JSONContent[] {
  let previous: JSONContent | null = null
  return content.map((node) => {
    let result = node
    if (previous && previous.type === node.type) {
      const key = node.type === 'orderedList' ? 'delimiter' : 'bullet'
      const table = node.type === 'orderedList' ? ALTERNATE_DELIMITER : ALTERNATE_BULLET
      const mine = node.attrs?.[key] as string | undefined
      const theirs = previous.attrs?.[key] as string | undefined
      if (
        (node.type === 'bulletList' || node.type === 'taskList' || node.type === 'orderedList') &&
        (mine ?? defaultMarker(node)) === (theirs ?? defaultMarker(previous))
      ) {
        const alternate = table[mine ?? defaultMarker(node)] ?? defaultMarker(node)
        result = { ...node, attrs: { ...node.attrs, [key]: alternate } }
      }
    }
    previous = result
    return result
  })
}

function defaultMarker(node: JSONContent): string {
  return node.type === 'orderedList' ? '.' : '-'
}

function prepareInline(content: JSONContent[]): JSONContent[] {
  const result = content.flatMap(upgradeTypedVerbatim).map((node): JSONContent => {
    // The library drops the marks of inline atoms (`**[[Nota]]**` loses its bold), so atoms are
    // written as verbatim text that carries the same marks.
    if (node.type === 'wikiLink') {
      const text = formatWikiLink(wikiLinkParts(node.attrs))
      const marks = node.marks ?? []
      return isWikiLinkText(text)
        ? { type: 'text', text, marks: [...marks, { type: 'rawText' }] }
        : { type: 'text', text, marks }
    }
    if (node.type === 'image') {
      return {
        type: 'text',
        text: imageMarkdown(node),
        marks: [...(node.marks ?? []), { type: 'rawText' }],
      }
    }
    if (node.type !== 'text') return node
    const marks = node.marks ?? []
    if (marks.some((mark) => mark.type === 'code')) {
      // The library moves spaces at the edges of a code span outside it; the span is written
      // here instead, with the padding CommonMark strips on reading.
      return {
        type: 'text',
        text: codeSpan(node.text ?? ''),
        marks: [...marks.filter((mark) => mark.type !== 'code'), { type: 'rawText' }],
      }
    }
    const raw = marks.some((mark) => mark.type === 'rawText')
    if (raw && !isVerbatimInline(node.text ?? '')) {
      return { ...node, marks: marks.filter((mark) => mark.type !== 'rawText') }
    }
    return node
  })
  while (result.length > 0 && result[result.length - 1]?.type === 'hardBreak') result.pop()
  return validateAutolinks(result)
}

/** A code span that reads back as exactly `content`. */
export function codeSpan(content: string): string {
  const runs = new Set((content.match(/`+/g) ?? []).map((run) => run.length))
  let length = 1
  while (runs.has(length)) length++
  const fence = '`'.repeat(length)
  const pad =
    content.startsWith('`') ||
    content.endsWith('`') ||
    (content.startsWith(' ') && content.endsWith(' ') && content.trim() !== '')
  return pad ? `${fence} ${content} ${fence}` : `${fence}${content}${fence}`
}

/**
 * Plain text that spells a verbatim syntax the editor has no other way to produce (math, footnote
 * references, callout markers, bracketed fields) is written as typed rather than escaped.
 */
function upgradeTypedVerbatim(node: JSONContent): JSONContent[] {
  const text = node.text ?? ''
  const marks = node.marks ?? []
  if (node.type !== 'text' || !/[$[%]/.test(text)) return [node]
  if (
    marks.some((mark) => mark.type === 'code' || mark.type === 'rawText' || mark.type === 'link')
  ) {
    return [node]
  }
  const { marked } = getCodec()
  const tokens = new marked.Lexer(marked.defaults).inlineTokens(text)
  const pieces: JSONContent[] = []
  let offset = 0
  let plainStart = 0
  for (const token of tokens) {
    const kind = (token as { kind?: unknown }).kind
    if (
      token.type === TOKEN.rawInline &&
      typeof kind === 'string' &&
      TYPED_VERBATIM_KINDS.has(kind)
    ) {
      if (offset > plainStart) pieces.push({ ...node, text: text.slice(plainStart, offset) })
      pieces.push({ ...node, text: token.raw, marks: [...marks, { type: 'rawText' }] })
      plainStart = offset + token.raw.length
    }
    offset += token.raw.length
  }
  if (offset !== text.length || pieces.length === 0) return [node]
  if (plainStart < text.length) pieces.push({ ...node, text: text.slice(plainStart) })
  return pieces
}

/** An autolink is written in its short form only while its text still produces its address. */
function validateAutolinks(content: JSONContent[]): JSONContent[] {
  const result = content.map((node) => ({ ...node }))
  let start = 0
  while (start < result.length) {
    const link = linkMark(result[start])
    if (link?.attrs?.['autolink'] == null) {
      start++
      continue
    }
    let end = start
    let text = ''
    while (end < result.length && sameMark(linkMark(result[end]), link)) {
      text += result[end]?.type === 'text' ? (result[end]?.text ?? '') : '￼'
      end++
    }
    const kind = link.attrs['autolink'] as AutolinkKind
    const valid =
      !/[\s<>￼]/.test(text) && text !== '' && autolinkHref(text, kind) === link.attrs['href']
    // A bare URL ends where the text around it lets it end. It stays bare while its neighbours
    // are written exactly as they read (an escaping backslash right after it would be taken into
    // the URL); otherwise the angle form keeps the same address and text.
    const after = result[end]
    const afterText = after?.type === 'text' ? (after.text ?? '') : null
    const bareStillBounded =
      after === undefined ||
      (afterText !== null &&
        (afterText === '' ||
          isVerbatimContext(after) ||
          escapeText(afterText).startsWith(afterText.charAt(0))))
    const replacement: AutolinkKind | null = !valid
      ? null
      : kind === 'bare' && !bareStillBounded
        ? 'angle'
        : kind
    if (replacement !== kind) {
      for (let i = start; i < end; i++) {
        const node = result[i]
        if (!node) continue
        node.marks = (node.marks ?? []).map((mark) =>
          mark.type === 'link'
            ? { ...mark, attrs: { ...mark.attrs, autolink: replacement } }
            : mark,
        )
      }
    }
    start = end
  }
  return result
}

/** Verbatim text is written without delimiters, so it touches a bare URL exactly as it did. */
function isVerbatimContext(node: JSONContent): boolean {
  const marks = node.marks ?? []
  return marks.length === 1 && marks[0]?.type === 'rawText'
}

type MarkJSON = NonNullable<JSONContent['marks']>[number]

function linkMark(node: JSONContent | undefined): MarkJSON | undefined {
  return node?.marks?.find((mark) => mark.type === 'link')
}

function sameMark(a: MarkJSON | undefined, b: MarkJSON): boolean {
  return a !== undefined && JSON.stringify(a.attrs) === JSON.stringify(b.attrs)
}

// ---------------------------------------------------------------------------------------------
// Verbatim validation: text is written verbatim only while it still reads back the same way

function isVerbatimInline(text: string): boolean {
  if (/^\[[ xX]\] *$/.test(text)) return true // task box kept in ordered lists
  const { marked } = getCodec()
  const tokens = new marked.Lexer(marked.defaults).inlineTokens(text)
  return (
    tokens.length > 0 &&
    tokens.every((token) => token.type === TOKEN.rawInline) &&
    tokens.map((token) => token.raw).join('') === text
  )
}

function isWikiLinkText(text: string): boolean {
  const { marked } = getCodec()
  const tokens = new marked.Lexer(marked.defaults).inlineTokens(text)
  return tokens.length === 1 && tokens[0]?.type === TOKEN.wikiLink && tokens[0].raw === text
}

const VERBATIM_BLOCK_TYPES = new Set(['html', TOKEN.rawBlock])

function isVerbatimBlock(text: string): boolean {
  if (text === '') return false
  const { marked } = getCodec()
  const tokens = marked.lexer(text).filter((token) => token.type !== 'space')
  const [only] = tokens
  return (
    tokens.length === 1 &&
    only !== undefined &&
    VERBATIM_BLOCK_TYPES.has(only.type) &&
    only.raw.replace(/\n+$/, '') === text
  )
}
