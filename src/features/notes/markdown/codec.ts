import type { JSONContent } from '@tiptap/core'
import { MarkdownManager } from '@tiptap/markdown'
import { Marked, type Token, type Tokens } from 'marked'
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
import { characterOf } from './forms'
import {
  ALTERNATE_BULLET,
  ALTERNATE_DELIMITER,
  continuesList,
  escapeSegments,
  escapeText,
  fitsTightItem,
  isList,
  trimBlankLines,
  type EscapeSegment,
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
    if (verbatim || node[WRITTEN] === true) return text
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
  return withoutFrontmatterLookalike(serializeDocument(doc, null))
}

/**
 * Serializes some blocks of a document on their own, with the document's link definitions in
 * view (text that would read as a reference to one of them keeps its escapes).
 */
export function serializeBlocks(blocks: JSONContent[], context: JSONContent): string {
  return serializeDocument({ type: 'doc', content: blocks }, linkDefinitions(context))
}

function serializeDocument(doc: JSONContent, definitions: string[] | null): string {
  const prepared = prepareForSerialize(doc, definitions)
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

function prepareForSerialize(doc: JSONContent, definitions: string[] | null): JSONContent {
  const pruned = withoutEmptyParagraphs(doc)
  return transformBlocks(pruned, definitions ?? linkDefinitions(pruned))
}

const TEXTBLOCKS = new Set(['paragraph', 'heading'])
const LINK_DEFINITION = /^ {0,3}\[(?!\^)[^\]]+\]:/

/** The link reference definitions of a document: references in text resolve against them. */
function linkDefinitions(node: JSONContent): string[] {
  if (node.type === 'rawBlock') {
    const text = textOf(node)
    return LINK_DEFINITION.test(text) ? [text] : []
  }
  return (node.content ?? []).flatMap(linkDefinitions)
}

function transformBlocks(node: JSONContent, definitions: string[]): JSONContent {
  if (TEXTBLOCKS.has(node.type ?? '')) {
    return { ...node, content: prepareInline(node.content ?? [], definitions) }
  }
  if (!node.content) return node
  const content: JSONContent[] = []
  for (const [index, original] of node.content.entries()) {
    // marked recognises a task box only before text that starts with a character other than
    // whitespace, no-break space included; such space at the start is not content.
    const child =
      node.type === 'taskItem' && index === 0 && original.type === 'paragraph'
        ? { ...original, content: withoutLeadingSpace(original.content ?? [], /^\s+/) }
        : original
    if (child.type === 'rawBlock' && !isVerbatimBlock(textOf(child))) {
      content.push(...rawBlockAsParagraphs(textOf(child)))
    } else {
      content.push(transformBlocks(child, definitions))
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

function prepareInline(content: JSONContent[], definitions: string[]): JSONContent[] {
  const linked = withoutLeadingSpace(content).flatMap(linkTypedUrls)
  const result = linked
    .flatMap(writtenForms)
    .flatMap(upgradeTypedVerbatim)
    .map((node): JSONContent => {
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
  return chooseEscapes(linked, validateAutolinks(result), definitions)
}

/**
 * Whitespace at the start of a text block is not content in CommonMark. Left in front of
 * formatted text, the library would keep it as a character reference (`&#32;**b**`), which reads
 * back as visible text.
 */
function withoutLeadingSpace(content: JSONContent[], space = /^[ \t\n]+/): JSONContent[] {
  const result = [...content]
  while (result[0]?.type === 'text' && (result[0].marks ?? []).length === 0) {
    const text = (result[0].text ?? '').replace(space, '')
    if (text !== '') {
      result[0] = { ...result[0], text }
      break
    }
    result.shift()
  }
  return result
}

/**
 * A URL or an email address typed as text reads back as a link (GFM links them where they stand),
 * so it is written as that link. Nothing can be escaped inside a bare one (the backslash would
 * become part of the address); as a link, the serializer writes it bare where it ends where it
 * did, and between angle brackets where the text after it would extend it.
 */
function linkTypedUrls(node: JSONContent): JSONContent[] {
  const text = node.text ?? ''
  if (!isPlainText(node) || !/[:.@]/.test(text)) return [node]
  if ((node.marks ?? []).some((mark) => mark.type === 'link' || mark.type === 'sourceForm')) {
    return [node]
  }
  const { marked } = getCodec()
  const ranges: [number, number, string][] = []
  let cursor = 0
  const visit = (tokens: Token[]) => {
    for (const token of tokens) {
      if (token.type === 'link' && !/^[[<]/.test(token.raw)) {
        const at = text.indexOf(token.raw, cursor)
        if (at === -1) return
        ranges.push([at, at + token.raw.length, (token as Tokens.Link).href])
        cursor = at + token.raw.length
      } else if ('tokens' in token && Array.isArray(token.tokens)) {
        visit(token.tokens)
      }
    }
  }
  visit(new marked.Lexer(marked.defaults).inlineTokens(text))
  if (ranges.length === 0) return [node]
  const pieces: JSONContent[] = []
  let at = 0
  for (const [from, to, href] of ranges) {
    if (from > at) pieces.push({ ...node, text: text.slice(at, from) })
    const link = { type: 'link', attrs: { href, autolink: 'bare' } }
    pieces.push({ ...node, text: text.slice(from, to), marks: [...(node.marks ?? []), link] })
    at = to
  }
  if (at < text.length) pieces.push({ ...node, text: text.slice(at) })
  return pieces
}

/**
 * Text carrying the form it was written in (`sourceForm`) is written back in that form, character
 * by character, while the character is still the one the form stands for; any other character in
 * it (typed inside it) is ordinary text. Inside code, or in an autolink's address, the character
 * itself is what is written.
 */
function writtenForms(node: JSONContent): JSONContent[] {
  const marks = node.marks ?? []
  const form = marks.find((mark) => mark.type === 'sourceForm')
  if (node.type !== 'text' || form === undefined) return [node]
  const others = marks.filter((mark) => mark !== form)
  const literal = others.some(
    (mark) =>
      mark.type === 'code' ||
      mark.type === 'rawText' ||
      (mark.type === 'link' && mark.attrs?.['autolink'] != null),
  )
  const source = typeof form.attrs?.['source'] === 'string' ? form.attrs['source'] : ''
  const character = characterOf(source)
  if (literal || character === null) return [{ ...node, marks: others }]
  const pieces: JSONContent[] = []
  for (const unit of node.text ?? '') {
    const written = unit === character
    const last = pieces[pieces.length - 1]
    if (last && (last.marks ?? []).some((mark) => mark.type === 'rawText') === written) {
      last.text = (last.text ?? '') + (written ? source : unit)
    } else {
      pieces.push({
        type: 'text',
        text: written ? source : unit,
        marks: written ? [...others, { type: 'rawText' }] : others,
      })
    }
  }
  return pieces
}

// ---------------------------------------------------------------------------------------------
// Escaping: as few escapes as reading back requires

/**
 * Property of a text node the codec has already written as Markdown (escapes chosen). A property,
 * not a mark: an extra mark would change where the library opens and closes emphasis.
 */
const WRITTEN = 'codecWritten'

/** More optional escapes than this in one text block, and all of them are kept. */
const MAX_ESCAPE_TRIALS = 48

const reference = new Marked({ gfm: true, async: false })

function isPlainText(node: JSONContent): boolean {
  return (
    node.type === 'text' &&
    (node.text ?? '') !== '' &&
    !(node.marks ?? []).some(
      (mark) =>
        mark.type === 'code' ||
        mark.type === 'rawText' ||
        (mark.type === 'link' && mark.attrs?.['autolink'] != null),
    )
  )
}

/**
 * Writes one text block in its plainest form that still reads the same. Each character of plain
 * text that could be syntax has a conservative escape (`escapeSegments`), and each bare URL a
 * conservative form (between angle brackets, or as a full link when angle brackets would change
 * its address). Such a choice is left plain when the block, written that way, reads back as the
 * same content in the codec's parser and means the same to an independent CommonMark + GFM reader
 * (no new link, image, emphasis, code, HTML or reference). Everything plain is tried first, which
 * is enough for nearly all text; otherwise each choice is tried on its own, in order, keeping the
 * ones that matter.
 */
function chooseEscapes(
  original: JSONContent[],
  prepared: JSONContent[],
  definitions: string[],
): JSONContent[] {
  const plans: (EscapeSegment[] | null)[] = prepared.map((node) =>
    isPlainText(node)
      ? escapeSegments(
          node.text ?? '',
          (node.marks ?? []).some((mark) => mark.type === 'link'),
        )
      : null,
  )
  const optional: string[] = []
  // Bare URLs by the index of their first node: their extent and their conservative form.
  const urls = new Map<number, { end: number; key: string; angle: JSONContent | null }>()
  for (let index = 0; index < prepared.length;) {
    const link = linkMark(prepared[index])
    if (link?.attrs?.['autolink'] !== 'bare') {
      plans[index]?.forEach((segment, at) => {
        if (segment.escaped !== segment.text) optional.push(`${String(index)}:${String(at)}`)
      })
      index++
      continue
    }
    let end = index
    let text = ''
    while (end < prepared.length && sameMark(linkMark(prepared[end]), link)) {
      text += prepared[end]?.text ?? ''
      end++
    }
    // Angle brackets go inside the formatting the URL carries (`**<https://a.b>**`), so it is
    // read with the same nesting as the bare form; that needs one formatting for the whole URL.
    const others = (node: JSONContent | undefined) =>
      (node?.marks ?? []).filter((mark) => mark.type !== 'link')
    const formatting = others(prepared[index])
    const uniform = prepared
      .slice(index, end)
      .every((node) => JSON.stringify(others(node)) === JSON.stringify(formatting))
    const angle =
      uniform && isAutolinkText(text, 'angle', link.attrs['href'])
        ? { type: 'text', text: `<${text}>`, marks: [...formatting, { type: 'rawText' }] }
        : null
    const key = `url:${String(index)}`
    urls.set(index, { end, key, angle })
    optional.push(key)
    index = end
  }
  const build = (plain: ReadonlySet<string>): JSONContent[] => {
    const nodes: JSONContent[] = []
    for (let nodeIndex = 0; nodeIndex < prepared.length; nodeIndex++) {
      const node = prepared[nodeIndex] ?? {}
      const url = urls.get(nodeIndex)
      if (url && !plain.has(url.key)) {
        // Conservative form of a bare URL: angle brackets, or a full link when they would
        // change its address.
        if (url.angle) nodes.push(url.angle)
        else {
          const run = prepared.slice(nodeIndex, url.end)
          setAutolink(run, 0, run.length, null)
          nodes.push(...run)
        }
        nodeIndex = url.end - 1
        continue
      }
      const segments = plans[nodeIndex]
      if (!segments) {
        nodes.push(node)
        continue
      }
      const text = segments
        .map((segment, index) =>
          plain.has(`${String(nodeIndex)}:${String(index)}`) ? segment.text : segment.escaped,
        )
        .join('')
      nodes.push({ ...node, text, [WRITTEN]: true })
    }
    return nodes
  }
  const everything = new Set(optional)
  if (optional.length === 0) return build(everything)
  const conservative = build(new Set())
  const readsTheSame = verifier(original, conservative, definitions)
  const plainest = build(everything)
  if (readsTheSame(plainest)) return plainest
  if (optional.length > MAX_ESCAPE_TRIALS) return conservative
  const plainChoices = new Set<string>()
  for (const key of optional) {
    plainChoices.add(key)
    if (!readsTheSame(build(plainChoices))) plainChoices.delete(key)
  }
  return build(plainChoices)
}

/** Writes inline content as one paragraph, the way the serializer would. */
function paragraphMarkdown(content: JSONContent[]): string {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content }] }
  return trimBlankLines(getCodec().manager.renderNodes(doc, doc))
}

function verifier(
  original: JSONContent[],
  conservative: JSONContent[],
  definitions: string[],
): (candidate: JSONContent[]) => boolean {
  const suffix = definitions.length === 0 ? '' : `\n\n${definitions.join('\n\n')}\n`
  const expected = semanticKey({ type: 'doc', content: [{ type: 'paragraph', content: original }] })
  const independent = (markdown: string) => reference.parse(markdown + suffix, { async: false })
  const target = independent(paragraphMarkdown(conservative))
  return (candidate) => {
    const markdown = paragraphMarkdown(candidate)
    const blocks = parseMarkdown(markdown + suffix).content ?? []
    const [first] = blocks
    if (first?.type !== 'paragraph' || blocks.length !== 1 + definitions.length) return false
    if (semanticKey({ type: 'doc', content: [first] }) !== expected) return false
    return independent(markdown) === target
  }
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
    marks.some(
      (mark) =>
        mark.type === 'code' ||
        mark.type === 'rawText' ||
        mark.type === 'sourceForm' ||
        mark.type === 'link',
    )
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
    // Where a bare URL ends depends on the text after it; whether it can stay bare is decided
    // with the escapes (see `chooseEscapes`).
    if (!isAutolinkText(text, kind, link.attrs['href'])) setAutolink(result, start, end, null)
    start = end
  }
  return result
}

function isAutolinkText(text: string, kind: AutolinkKind, href: unknown): boolean {
  return !/[\s<>￼]/.test(text) && text !== '' && autolinkHref(text, kind) === href
}

function setAutolink(
  nodes: JSONContent[],
  start: number,
  end: number,
  kind: AutolinkKind | null,
): void {
  for (let i = start; i < end; i++) {
    const node = nodes[i]
    if (!node) continue
    nodes[i] = {
      ...node,
      marks: (node.marks ?? []).map((mark) =>
        mark.type === 'link' ? { ...mark, attrs: { ...mark.attrs, autolink: kind } } : mark,
      ),
    }
  }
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
