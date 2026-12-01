import { getSchema, type JSONContent } from '@tiptap/core'
import type { Schema } from '@tiptap/pm/model'
import type { Marked } from 'marked'
import { noteSchemaExtensions } from './extensions'
import { isEmptyParagraph } from './render'
import { TOKEN, TYPED_VERBATIM_KINDS, createNoteMarked } from './syntax'

// What a document says, independent of how its Markdown was written. Used to check that written
// Markdown reads back as the document it came from.

let schema: Schema | null = null
let lexer: Marked | null = null

export function noteSchema(): Schema {
  schema ??= getSchema(noteSchemaExtensions())
  return schema
}

const FIRST_PARAGRAPH_REQUIRED = new Set(['listItem', 'taskItem'])
const BLOCK_CONTAINERS = new Set(['doc', 'blockquote', 'listItem', 'taskItem'])

/**
 * Blank lines carry no meaning in Markdown, so the codec never turns them into empty paragraphs,
 * and empty paragraphs are not written back. Containers keep the content the schema requires.
 */
export function withoutEmptyParagraphs(node: JSONContent): JSONContent {
  if (!node.content) return node
  let content = node.content.map(withoutEmptyParagraphs)
  const type = node.type ?? ''
  if (BLOCK_CONTAINERS.has(type)) {
    content = content.filter(
      (child, index) =>
        !isEmptyParagraph(child) || (index === 0 && FIRST_PARAGRAPH_REQUIRED.has(type)),
    )
    if (content.length === 0) content = [{ type: 'paragraph', content: [] }]
  }
  return { ...node, content }
}

/** Splits verbatim text into the verbatim tokens it is made of (kind null for plain pieces). */
export function verbatimPieces(text: string): { raw: string; kind: string | null }[] {
  lexer ??= createNoteMarked()
  return new lexer.Lexer(lexer.defaults).inlineTokens(text).map((token) => {
    const kind = (token as { kind?: unknown }).kind
    if (token.type !== TOKEN.rawInline) return { raw: token.raw, kind: null }
    return { raw: token.raw, kind: typeof kind === 'string' ? kind : 'verbatim' }
  })
}

// Attributes that record how something was written, not what it is.
const PRESENTATION_ATTRIBUTES = new Set([
  'bullet',
  'delimiter',
  'tight',
  'setext',
  'fence',
  'marker',
  'style',
  'autolink',
  'reference',
  'serial',
  'joinedBefore',
  'joinedAfter',
])

const ENTITY_CHARACTERS: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
}

/**
 * Schema defaults filled in, presentation attributes dropped, escapes and the basic entities
 * reduced to their characters, whitespace CommonMark ignores dropped, empty paragraphs removed.
 * Two documents with the same key read the same.
 */
export function semanticKey(doc: JSONContent): string {
  const normalized = noteSchema().nodeFromJSON(withoutEmptyParagraphs(doc)).toJSON() as JSONContent
  return JSON.stringify(semanticNode(normalized))
}

function withoutPresentation(attrs: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(attrs).filter(([key]) => !PRESENTATION_ATTRIBUTES.has(key)),
  )
}

function markKeys(marks: JSONContent['marks']): NonNullable<JSONContent['marks']> {
  return (marks ?? []).map((mark) => ({
    type: mark.type,
    ...(mark.attrs ? { attrs: withoutPresentation(mark.attrs) } : {}),
  }))
}

function textOf(node: JSONContent): string {
  return (node.content ?? []).map((child) => child.text ?? '').join('')
}

function semanticNode(node: JSONContent): JSONContent {
  if (node.type === 'rawBlock' && /^ {0,3}\$\$/.test(textOf(node))) {
    // A $$ block reads the same whether it stands alone or as a paragraph of verbatim math.
    return { type: 'paragraph', content: [{ type: 'text', text: textOf(node) }] }
  }
  const result: JSONContent = node.type === undefined ? {} : { type: node.type }
  if (node.attrs) result.attrs = withoutPresentation(node.attrs)
  const marks = markKeys(node.marks)
  if (marks.length > 0) result.marks = marks
  if (node.content) {
    const literal = node.type === 'codeBlock' || node.type === 'rawBlock'
    const content = mergeText(
      node.content.flatMap((child) => {
        if (child.type !== 'text') return [semanticNode(child)]
        return literal ? [{ type: 'text', text: child.text ?? '' }] : semanticText(child)
      }),
    )
    result.content =
      node.type === 'paragraph' || node.type === 'heading' ? trimEdges(content) : content
  }
  return result
}

/**
 * Text as a reader sees it. Verbatim text is split into its tokens: an escape or a basic entity
 * the serializer wrote for a plain character counts as that character, and math, footnote
 * references, callout markers and fields count as plain text (typed or verbatim, the characters
 * are the same). Spaces and repeated breaks around a line break inside a paragraph are not
 * content in CommonMark (marked can leave a doubled break there).
 */
function semanticText(node: JSONContent): JSONContent[] {
  const text = node.text ?? ''
  // The form a character was written in is presentation: the character is the content.
  const marks = markKeys(node.marks).filter((mark) => mark.type !== 'sourceForm')
  const withMarks = (value: string, list: typeof marks): JSONContent =>
    list.length > 0 ? { type: 'text', text: value, marks: list } : { type: 'text', text: value }
  if (marks.some((mark) => mark.type === 'code')) return [withMarks(text, marks)]
  if (!marks.some((mark) => mark.type === 'rawText')) {
    return [withMarks(text.replace(/[ \t]*\n[ \t\n]*/g, '\n'), marks)]
  }
  const plainMarks = marks.filter((mark) => mark.type !== 'rawText')
  return verbatimPieces(text).map(({ raw, kind }) => {
    if (kind === 'escape') return withMarks(raw.slice(1), plainMarks)
    const character = kind === 'entity' ? ENTITY_CHARACTERS[raw] : undefined
    if (character !== undefined) return withMarks(character, plainMarks)
    if (kind !== null && TYPED_VERBATIM_KINDS.has(kind)) return withMarks(raw, plainMarks)
    return withMarks(raw, marks)
  })
}

/** Whitespace at the start and end of a paragraph is not content in CommonMark. */
function trimEdges(content: JSONContent[]): JSONContent[] {
  const result = [...content]
  const plain = (node: JSONContent | undefined): node is JSONContent =>
    node?.type === 'text' &&
    !(node.marks ?? []).some((mark) => mark.type === 'rawText' || mark.type === 'code')
  const first = result[0]
  if (plain(first)) result[0] = { ...first, text: (first.text ?? '').replace(/^\s+/, '') }
  const last = result[result.length - 1]
  if (plain(last)) {
    result[result.length - 1] = { ...last, text: (last.text ?? '').replace(/\s+$/, '') }
  }
  return result.filter((node) => node.type !== 'text' || node.text !== '')
}

function mergeText(content: JSONContent[]): JSONContent[] {
  const merged: JSONContent[] = []
  for (const node of content) {
    const last = merged[merged.length - 1]
    if (
      last?.type === 'text' &&
      node.type === 'text' &&
      JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])
    ) {
      merged[merged.length - 1] = { ...last, text: (last.text ?? '') + (node.text ?? '') }
    } else {
      merged.push(node)
    }
  }
  return merged
}
