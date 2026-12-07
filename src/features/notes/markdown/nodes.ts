import {
  Extension,
  Mark,
  Node,
  mergeAttributes,
  type JSONContent,
  type MarkdownParseHelpers,
  type MarkdownRendererHelpers,
  type MarkdownToken,
  type RenderContext,
} from '@tiptap/core'
import Blockquote from '@tiptap/extension-blockquote'
import Bold from '@tiptap/extension-bold'
import Code from '@tiptap/extension-code'
import CodeBlock from '@tiptap/extension-code-block'
import Document from '@tiptap/extension-document'
import HardBreak from '@tiptap/extension-hard-break'
import Heading from '@tiptap/extension-heading'
import HorizontalRule from '@tiptap/extension-horizontal-rule'
import Image from '@tiptap/extension-image'
import Italic from '@tiptap/extension-italic'
import Link from '@tiptap/extension-link'
import { BulletList, ListItem, OrderedList, TaskItem, TaskList } from '@tiptap/extension-list'
import Paragraph from '@tiptap/extension-paragraph'
import Strike from '@tiptap/extension-strike'
import { Table, renderTableToMarkdown } from '@tiptap/extension-table'
import {
  escapeBracketText,
  escapeLineStarts,
  formatDestination,
  formatTitle,
  indentLines,
  isEmptyParagraph,
  isList,
  renderBlocks,
} from './render'
import { shownCharacter } from './forms'
import { TOKEN, formatWikiLink, type WikiLinkParts } from './syntax'

// Private-use character that stands for a line break inside verbatim text while a paragraph is
// rendered, so line-start escaping never touches the inside of a raw span or a code span.
const VERBATIM_BREAK = ''

function attr<T>(node: JSONContent, name: string, fallback: T): T {
  const value = node.attrs?.[name] as T | null | undefined
  return value ?? fallback
}

function textOf(node: JSONContent): string {
  return (node.content ?? []).map((child) => child.text ?? '').join('')
}

// ---------------------------------------------------------------------------------------------
// Verbatim content

/**
 * Text kept exactly as written: inline HTML, footnote references, math, fields, comments, and the
 * escapes and character references that cannot be shown as their character.
 */
export const RawText = Mark.create({
  name: 'rawText',
  code: true,
  inclusive: false,
  priority: 50,
  markdownTokenName: TOKEN.rawInline,
  parseHTML() {
    return [{ tag: 'span[data-raw]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-raw': '' }), 0]
  },
  parseMarkdown: (token, h) => {
    const raw = token.raw ?? ''
    const kind: unknown = token['kind']
    // An escape or a character reference is shown as the character it stands for.
    const character = kind === 'escape' || kind === 'entity' ? shownCharacter(raw) : null
    if (character !== null) {
      return [
        { type: 'text', text: character, marks: [{ type: 'sourceForm', attrs: { source: raw } }] },
      ]
    }
    return h.applyMark('rawText', [{ type: 'text', text: raw }])
  },
  renderMarkdown: (node, h) => h.renderChildren(node),
})

/**
 * A character the file writes in another form than itself: `\[` for `[`, `&lt;` for `<`,
 * `&copy;` for ©. The editor shows the character; `source` keeps the form, and each character of
 * the marked text that is still the one the form stands for is written back in that form. A
 * character typed inside the marked text (which takes the mark) is written as typed text.
 */
export const SourceForm = Mark.create({
  name: 'sourceForm',
  inclusive: false,
  priority: 50,
  addAttributes() {
    return {
      source: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-source') ?? '',
        renderHTML: (attributes) => ({ 'data-source': String(attributes['source'] ?? '') }),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-source]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
  renderMarkdown: (node, h) => h.renderChildren(node),
})

/** A block kept exactly as written: HTML blocks, footnote definitions, math, link definitions. */
export const RawBlock = Node.create({
  name: 'rawBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  addAttributes() {
    // A %% comment block or a link definition written with no blank line around it in the source.
    return {
      joinedBefore: { default: false, rendered: false },
      joinedAfter: { default: false, rendered: false },
    }
  },
  parseHTML() {
    return [{ tag: 'pre[data-raw]', preserveWhitespace: 'full' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['pre', mergeAttributes(HTMLAttributes, { 'data-raw': '' }), ['code', 0]]
  },
  markdownTokenName: TOKEN.rawBlock,
  parseMarkdown: (token, h) => rawBlockNode(token, h),
  renderMarkdown: (node) => textOf(node),
})

function rawBlockNode(token: MarkdownToken, h: MarkdownParseHelpers): JSONContent {
  const text = (token.raw ?? '').replace(/\n+$/, '')
  const kind: unknown = token['kind']
  const attrs =
    kind === 'comment' || kind === 'definition'
      ? { joinedBefore: token['joinedBefore'] === true, joinedAfter: token['joinedAfter'] === true }
      : undefined
  return h.createNode('rawBlock', attrs, text === '' ? [] : [h.createTextNode(text)])
}

/** HTML blocks become raw blocks instead of being reinterpreted. */
export const VerbatimBlocks = Extension.create({
  name: 'verbatimHtmlBlocks',
  markdownTokenName: 'html',
  parseMarkdown: (token, h) => rawBlockNode(token, h),
})

// ---------------------------------------------------------------------------------------------
// Wiki links and embeds

export const WikiLink = Node.create({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      target: { default: '', rendered: false },
      heading: { default: null, rendered: false },
      alias: { default: null, rendered: false },
      embed: { default: false, rendered: false },
    }
  },
  parseHTML() {
    return [
      {
        tag: 'span[data-wikilink]',
        getAttrs: (element) => ({
          target: element.getAttribute('data-target') ?? '',
          heading: element.getAttribute('data-heading'),
          alias: element.getAttribute('data-alias'),
          embed: element.hasAttribute('data-embed'),
        }),
      },
    ]
  },
  renderHTML({ node, HTMLAttributes }) {
    const parts = wikiLinkParts(node.attrs)
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-wikilink': '',
        'data-target': parts.target,
        ...(parts.heading === null ? {} : { 'data-heading': parts.heading }),
        ...(parts.alias === null ? {} : { 'data-alias': parts.alias }),
        ...(parts.embed ? { 'data-embed': '' } : {}),
      }),
      parts.alias ?? (parts.heading === null ? parts.target : `${parts.target}#${parts.heading}`),
    ]
  },
  renderText({ node }) {
    return formatWikiLink(wikiLinkParts(node.attrs))
  },
  markdownTokenName: TOKEN.wikiLink,
  parseMarkdown: (token, h) =>
    h.createNode('wikiLink', {
      target: token['target'] as string,
      heading: token['heading'] as string | null,
      alias: token['alias'] as string | null,
      embed: token['embed'] === true,
    }),
  renderMarkdown: (node) => formatWikiLink(wikiLinkParts(node.attrs)),
})

export function wikiLinkParts(attrs: Record<string, unknown> | undefined): WikiLinkParts {
  return {
    target: typeof attrs?.['target'] === 'string' ? attrs['target'] : '',
    heading: typeof attrs?.['heading'] === 'string' ? attrs['heading'] : null,
    alias: typeof attrs?.['alias'] === 'string' ? attrs['alias'] : null,
    embed: attrs?.['embed'] === true,
  }
}

// ---------------------------------------------------------------------------------------------
// Blocks

function blockContainerRender(node: JSONContent, h: MarkdownRendererHelpers): string {
  return renderBlocks(node.content ?? [], h, 0, false)
}

export const NoteDocument = Document.extend({
  renderMarkdown: (node, h) => blockContainerRender(node, h),
})

function protectVerbatimBreaks(content: JSONContent[]): JSONContent[] {
  return content.map((child) => {
    const verbatim = (child.marks ?? []).some((m) => m.type === 'rawText' || m.type === 'code')
    return verbatim && child.text?.includes('\n')
      ? { ...child, text: child.text.replaceAll('\n', VERBATIM_BREAK) }
      : child
  })
}

function renderInline(node: JSONContent, h: MarkdownRendererHelpers): string {
  return h.renderChildren(protectVerbatimBreaks(node.content ?? []))
}

const restoreBreaks = (text: string) => text.replaceAll(VERBATIM_BREAK, '\n')

export const NoteParagraph = Paragraph.extend({
  // Every paragraph stays a paragraph (no image unwrapping, no `&nbsp;` placeholder).
  parseMarkdown: (token, h) =>
    h.createNode('paragraph', undefined, h.parseInline(token.tokens ?? [])),
  renderMarkdown: (node, h, ctx: RenderContext) => {
    // A blank line would end the paragraph. marked can leave one inside paragraph text (a
    // definition-like line continued inside a list item); it renders as a single line break.
    const markdown = renderInline(node, h).replace(/\n[ \t]*(?:\n[ \t]*)+/g, '\n')
    const inCell = ctx.parentType === 'tableCell' || ctx.parentType === 'tableHeader'
    return restoreBreaks(inCell ? markdown : escapeLineStarts(markdown))
  },
})

export const NoteHeading = Heading.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      setext: { default: null, rendered: false },
    }
  },
  parseMarkdown: (token, h) => {
    const raw = (token.raw ?? '').replace(/\n+$/, '')
    const setext = /^ {0,3}#/.test(raw) ? null : (raw.split('\n').pop() ?? '').trim()
    const level = typeof token.depth === 'number' ? token.depth : 1
    return h.createNode('heading', { level, setext }, h.parseInline(token.tokens ?? []))
  },
  renderMarkdown: (node, h) => {
    const level = attr<number>(node, 'level', 1)
    const underline = attr<string | null>(node, 'setext', null)
    const setextChar = level === 1 ? '=' : level === 2 ? '-' : null
    if (underline !== null && setextChar !== null && underline.startsWith(setextChar)) {
      return `${restoreBreaks(escapeLineStarts(renderInline(node, h)))}\n${underline}`
    }
    const content = restoreBreaks(renderInline(node, h))
      .replace(/[ \t]*\n[ \t]*/g, ' ')
      .trim()
      .replace(/(^|[ \t])(#+[ \t]*)$/, '$1\\$2')
    return content === '' ? '#'.repeat(level) : `${'#'.repeat(level)} ${content}`
  },
})

export const NoteBlockquote = Blockquote.extend({
  renderMarkdown: (node, h) =>
    blockContainerRender(node, h)
      .split('\n')
      .map((line) => (line === '' ? '>' : `> ${line}`))
      .join('\n'),
})

export const NoteCodeBlock = CodeBlock.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      fence: { default: '```', rendered: false },
    }
  },
  parseMarkdown: (token, h) => {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(token.raw ?? '')?.[1] ?? null
    const language =
      typeof token['lang'] === 'string' && token['lang'] !== '' ? token['lang'] : null
    const text = token.text ?? ''
    return h.createNode(
      'codeBlock',
      { language, fence },
      text === '' ? [] : [h.createTextNode(text)],
    )
  },
  renderMarkdown: (node, _h, ctx) => renderCodeBlock(node, ctx),
})

function renderCodeBlock(node: JSONContent, ctx: RenderContext): string {
  const text = textOf(node)
  const language = attr(node, 'language', '')
  // null means "indented"; only a missing attribute falls back to a backtick fence.
  const fenceAttr =
    node.attrs?.['fence'] === undefined ? '```' : (node.attrs['fence'] as string | null)
  if (fenceAttr === null && canIndent(text, ctx)) return indentLines(text, 4).replace(/^$/gm, '')
  let char = fenceAttr?.startsWith('~') ? '~' : '`'
  if (char === '`' && language.includes('`')) char = '~'
  let longestInside = 0
  for (const match of text.matchAll(new RegExp(`^ {0,3}(\\${char}+)`, 'gm'))) {
    longestInside = Math.max(longestInside, match[1]?.length ?? 0)
  }
  const length = Math.max(3, fenceAttr?.startsWith(char) ? fenceAttr.length : 3, longestInside + 1)
  const fence = char.repeat(length)
  return `${fence}${language}\n${text}${text === '' ? '' : '\n'}${fence}`
}

function canIndent(text: string, ctx: RenderContext): boolean {
  const lines = text.split('\n')
  const blank = (line: string | undefined) => (line ?? '').trim() === ''
  if (blank(lines[0]) || blank(lines[lines.length - 1])) return false
  if (ctx.parentType !== 'doc' && ctx.parentType !== 'blockquote') return false
  const previous = ctx.previousNode
  // A list or a footnote definition would take an indented line in as its continuation.
  return !isList(previous) && !isFootnoteDefinition(previous)
}

function isFootnoteDefinition(node: JSONContent | null | undefined): boolean {
  return node?.type === 'rawBlock' && /^ {0,3}\[\^[^\]\s]+\]:/.test(textOf(node))
}

export const NoteHorizontalRule = HorizontalRule.extend({
  addAttributes() {
    return { ...this.parent?.(), marker: { default: '---', rendered: false } }
  },
  parseMarkdown: (token, h) => h.createNode('horizontalRule', { marker: (token.raw ?? '').trim() }),
  renderMarkdown: (node) => attr(node, 'marker', '---'),
})

export const NoteHardBreak = HardBreak.extend({
  addAttributes() {
    return { ...this.parent?.(), style: { default: 'spaces', rendered: false } }
  },
  parseMarkdown: (token, h) =>
    h.createNode('hardBreak', { style: token.raw?.startsWith('\\') ? 'backslash' : 'spaces' }),
  renderMarkdown: (node, _h, ctx) => {
    if (ctx.parentType === 'heading') return '<br>'
    return attr<string>(node, 'style', 'spaces') === 'backslash' ? '\\\n' : '  \n'
  },
})

export function imageMarkdown(node: JSONContent): string {
  const alt = escapeBracketText(attr(node, 'alt', ''))
  const src = formatDestination(attr(node, 'src', ''))
  const title = attr<string | null>(node, 'title', null)
  return `![${alt}](${src}${title ? ` ${formatTitle(title)}` : ''})`
}

export const NoteImage = Image.extend({
  renderMarkdown: (node) => imageMarkdown(node),
}).configure({ inline: true })

// GFM keeps the whitespace inside a cell, but the library's table writer turns every run of it
// (no-break spaces included) into one space while it pads the columns. Interior whitespace other
// than a single space is held as private-use placeholders of the same width meanwhile. Whitespace
// at the edges of a cell is not content in GFM and is left to the writer.
const CELL_WHITESPACE =
  '\t\u000B\u000C\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u202F\u205F\u3000\uFEFF '
const HELD_BASE = 0xe010

function holdCellWhitespace(markdown: string): string {
  return markdown.replace(
    /(\S)([^\S\n\r\u2028\u2029]+)(?=\S)/g,
    (_whole, before: string, run: string) =>
      run === ' '
        ? before + run
        : before +
          run.replace(/./g, (ch) => {
            const index = CELL_WHITESPACE.indexOf(ch)
            return index === -1 ? ch : String.fromCharCode(HELD_BASE + index)
          }),
  )
}

function releaseCellWhitespace(markdown: string): string {
  let result = markdown
  for (let index = 0; index < CELL_WHITESPACE.length; index++) {
    result = result.replaceAll(
      String.fromCharCode(HELD_BASE + index),
      CELL_WHITESPACE.charAt(index),
    )
  }
  return result
}

const LIBRARY_TABLE_TOKENIZER = Table.config.markdownTokenizer
const TABLE_DELIMITER_ROW = /^[ \t|:]*-[ \t|:-]*$/

/**
 * Where a table may start, as the library's table tokenizer tells it: 0 when the first line has a
 * pipe and the second is a delimiter row, else -1. The library splits the whole rest of the text
 * into lines to look at those two, at every paragraph, which made reading a long note quadratic in
 * its length; this reads the first two lines only.
 */
export function tableStart(src: string): number {
  const firstEnd = src.indexOf('\n')
  if (firstEnd === -1) return -1
  const secondEnd = src.indexOf('\n', firstEnd + 1)
  const delimiter = src.slice(firstEnd + 1, secondEnd === -1 ? src.length : secondEnd)
  if (!TABLE_DELIMITER_ROW.test(delimiter) || !delimiter.includes('|')) return -1
  return src.slice(0, firstEnd).includes('|') ? 0 : -1
}

export const NoteTable = Table.extend({
  ...(LIBRARY_TABLE_TOKENIZER
    ? { markdownTokenizer: { ...LIBRARY_TABLE_TOKENIZER, start: tableStart } }
    : {}),
  renderMarkdown: (node, h) => {
    const holding: MarkdownRendererHelpers = {
      ...h,
      renderChildren: (nodes, separator) => holdCellWhitespace(h.renderChildren(nodes, separator)),
    }
    return releaseCellWhitespace(renderTableToMarkdown(node, holding))
  },
})

// ---------------------------------------------------------------------------------------------
// Marks

type MarkJSON = NonNullable<JSONContent['marks']>[number]

/**
 * Applies a mark to parsed inline content, inline atoms included. The library's own mark
 * application skips atoms, so `**[[Nota]]**` would lose its bold.
 */
export function markAll(content: JSONContent[], mark: MarkJSON): JSONContent[] {
  return content.map((node) => {
    const marks = node.marks ?? []
    if (marks.some((existing) => existing.type === mark.type)) return node
    return { ...node, marks: [...marks, mark] }
  })
}

/**
 * Delimiters for bold and italic. marked misreads some nestings written with `*` only
 * (`**a *b*c**` reads as `*<em>a <em>b</em>c</em>*`); the same text written with `__` for bold or
 * `_` for italic reads correctly. The serializer tries the alternatives when its output does not
 * read back as the document.
 */
export type EmphasisStyle = 'asterisks' | 'underscoreBold' | 'underscoreItalic'

let emphasisStyle: EmphasisStyle = 'asterisks'

export function withEmphasisStyle<T>(style: EmphasisStyle, render: () => T): T {
  const previous = emphasisStyle
  emphasisStyle = style
  try {
    return render()
  } finally {
    emphasisStyle = previous
  }
}

export const NoteBold = Bold.extend({
  parseMarkdown: (token, h) => markAll(h.parseInline(token.tokens ?? []), { type: 'bold' }),
  renderMarkdown: (node, h) => {
    const delimiter = emphasisStyle === 'underscoreBold' ? '__' : '**'
    return `${delimiter}${h.renderChildren(node)}${delimiter}`
  },
})

export const NoteItalic = Italic.extend({
  parseMarkdown: (token, h) => markAll(h.parseInline(token.tokens ?? []), { type: 'italic' }),
  renderMarkdown: (node, h) => {
    const delimiter = emphasisStyle === 'underscoreItalic' ? '_' : '*'
    return `${delimiter}${h.renderChildren(node)}${delimiter}`
  },
})

export const NoteStrike = Strike.extend({
  parseMarkdown: (token, h) => markAll(h.parseInline(token.tokens ?? []), { type: 'strike' }),
})

/** Code may sit inside bold, italic or a link, as Markdown allows (`**`x`**`). */
export const NoteCode = Code.extend({ excludes: 'code' })

// ---------------------------------------------------------------------------------------------
// Links

export type AutolinkKind = 'angle' | 'bare'

/** The destination a CommonMark/GFM reader derives from autolink text. */
export function autolinkHref(text: string, kind: AutolinkKind): string {
  const email = /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(text)
  if (email) return `mailto:${text}`
  if (kind === 'bare' && /^www\./i.test(text)) return `http://${text}`
  return text
}

// Two adjacent links with the same attributes would merge into one link (marks are sets on text),
// so each link read from Markdown carries its position in the document.
let linkSerial = 0

export function resetLinkSerial(): void {
  linkSerial = 0
}

export const NoteLink = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      autolink: { default: null, rendered: false },
      reference: { default: null, rendered: false },
      serial: { default: null, rendered: false },
    }
  },
  parseMarkdown: (token, h) => {
    linkSerial++
    const raw = token.raw ?? ''
    const autolink = raw.startsWith('<') ? 'angle' : raw.startsWith('[') ? null : 'bare'
    let reference: string | null = null
    if (raw.startsWith('[') && !raw.endsWith(')')) {
      reference = /\]\[([^[\]]*)\]$/.exec(raw) ? `[${/\]\[([^[\]]*)\]$/.exec(raw)?.[1] ?? ''}]` : ''
    }
    // Autolink text is the address as written; the parsed inner text would decode entities.
    const content =
      autolink === null
        ? h.parseInline(token.tokens ?? [])
        : [{ type: 'text', text: autolink === 'angle' ? raw.slice(1, -1) : raw }]
    return markAll(content, {
      type: 'link',
      attrs: {
        href: token['href'] as string,
        title: (token['title'] as string | null | undefined) ?? null,
        autolink,
        reference,
        serial: linkSerial,
      },
    })
  },
  renderMarkdown: (node, h) => {
    const text = h.renderChildren(node)
    const autolink = attr<AutolinkKind | null>(node, 'autolink', null)
    if (autolink === 'angle') return `<${text}>`
    if (autolink === 'bare') return text
    const reference = attr<string | null>(node, 'reference', null)
    if (reference !== null) return `[${text}]${reference}`
    const title = attr<string | null>(node, 'title', null)
    return `[${text}](${formatDestination(attr(node, 'href', ''))}${title ? ` ${formatTitle(title)}` : ''})`
  },
}).configure({ openOnClick: false, autolink: false, linkOnPaste: false })

// ---------------------------------------------------------------------------------------------
// Lists, parsed by CommonMark rules (marked) instead of the library's line-based tokenizers

const noTokenizer = (name: string) => ({
  name,
  level: 'block' as const,
  start: () => -1,
  tokenize: () => undefined,
})

interface ListItemToken extends MarkdownToken {
  task?: boolean
  checked?: boolean
}

function withoutCheckbox(tokens: MarkdownToken[]): {
  tokens: MarkdownToken[]
  checkbox: string | null
} {
  const [first, ...rest] = tokens
  if (first?.type === 'checkbox') return { tokens: rest, checkbox: first.raw ?? null }
  const inner = first?.tokens?.[0]
  if (first && inner?.type === 'checkbox') {
    return {
      tokens: [{ ...first, tokens: first.tokens?.slice(1) ?? [] }, ...rest],
      checkbox: inner.raw ?? null,
    }
  }
  return { tokens, checkbox: null }
}

function itemContent(tokens: MarkdownToken[], h: MarkdownParseHelpers): JSONContent[] {
  const content: JSONContent[] = []
  for (const token of tokens) {
    if (token.type === 'space') continue
    if (token.type === 'text') {
      const inline = token.tokens ?? [
        { type: 'text', raw: token.raw ?? '', text: token.text ?? '' },
      ]
      content.push({ type: 'paragraph', content: h.parseInline(inline) })
    } else {
      content.push(...h.parseChildren([token]))
    }
  }
  if (content[0]?.type !== 'paragraph') content.unshift({ type: 'paragraph', content: [] })
  return content
}

function parseNoteList(token: MarkdownToken, h: MarkdownParseHelpers): JSONContent[] {
  const raw = token.raw ?? ''
  const tight = token['loose'] !== true
  const items = (token.items ?? []) as ListItemToken[]
  if (token['ordered'] === true) {
    const delimiter = /^\s*\d{1,9}([.)])/.exec(raw)?.[1] ?? '.'
    const start = typeof token['start'] === 'number' ? token['start'] : 1
    return [
      {
        type: 'orderedList',
        attrs: { start, delimiter, tight },
        content: items.map((item) => {
          const { tokens, checkbox } = withoutCheckbox(item.tokens ?? [])
          const content = itemContent(tokens, h)
          const first = content[0]
          if (checkbox !== null && first) {
            // Ordered task items have no schema node; the box stays as written.
            first.content = [
              { type: 'text', text: checkbox, marks: [{ type: 'rawText' }] },
              ...(first.content ?? []),
            ]
          }
          return { type: 'listItem', content }
        }),
      },
    ]
  }
  const bullet = /^\s*([-+*])/.exec(raw)?.[1] ?? '-'
  const lists: JSONContent[] = []
  for (const item of items) {
    const isTask = item.task === true
    const { tokens } = isTask ? withoutCheckbox(item.tokens ?? []) : { tokens: item.tokens ?? [] }
    const node: JSONContent = isTask
      ? {
          type: 'taskItem',
          attrs: { checked: item.checked === true },
          content: itemContent(tokens, h),
        }
      : { type: 'listItem', content: itemContent(tokens, h) }
    const listType = isTask ? 'taskList' : 'bulletList'
    const current = lists[lists.length - 1]
    if (current?.type === listType) current.content?.push(node)
    else lists.push({ type: listType, attrs: { bullet, tight }, content: [node] })
  }
  return lists
}

export const NoteLists = Extension.create({
  name: 'noteLists',
  markdownTokenName: TOKEN.noteList,
  parseMarkdown: (token, h) => parseNoteList(token, h),
})

const listAttributes = {
  tight: { default: true, rendered: false },
}

function renderListNode(node: JSONContent, h: MarkdownRendererHelpers): string {
  const tight = attr<boolean>(node, 'tight', true)
  return (node.content ?? [])
    .map((item, index) => h.renderChild?.(item, index) ?? h.renderChildren([item]))
    .join(tight ? '\n' : '\n\n')
}

export const NoteBulletList = BulletList.extend({
  addAttributes() {
    return { ...this.parent?.(), ...listAttributes, bullet: { default: '-', rendered: false } }
  },
  renderMarkdown: (node, h) => renderListNode(node, h),
})

export const NoteOrderedList = OrderedList.extend({
  addAttributes() {
    return { ...this.parent?.(), ...listAttributes, delimiter: { default: '.', rendered: false } }
  },
  markdownTokenizer: noTokenizer('orderedList'),
  renderMarkdown: (node, h) => renderListNode(node, h),
})

export const NoteTaskList = TaskList.extend({
  addAttributes() {
    return { ...this.parent?.(), ...listAttributes, bullet: { default: '-', rendered: false } }
  },
  markdownTokenizer: noTokenizer('taskList'),
  renderMarkdown: (node, h) => renderListNode(node, h),
})

function renderItem(
  item: JSONContent,
  h: MarkdownRendererHelpers,
  marker: string,
  box: string | null,
  tight: boolean,
): string {
  const content = item.content ?? []
  const body = renderBlocks(content, h, 0, tight)
  const head = box === null ? marker : `${marker} ${box}`
  const width = marker.length + 1
  if (body === '') return head
  const first = content[0]
  const second = content[1]
  // An item that opens with a block (code, quote, heading, HTML...) keeps it on the marker line,
  // except a thematic break, which would read as part of the marker.
  const blockOnMarkerLine = box === null && second !== undefined && second.type !== 'horizontalRule'
  if ((!first || isEmptyParagraph(first)) && !blockOnMarkerLine) {
    return `${head}\n${indentLines(body, width)}`
  }
  const [line, ...more] = body.split('\n')
  return `${head} ${line ?? ''}${more.length > 0 ? `\n${indentLines(more.join('\n'), width)}` : ''}`
}

export const NoteListItem = ListItem.extend({
  renderMarkdown: (node, h, ctx) => {
    const parent = ctx.meta?.['parentAttrs'] as Record<string, unknown> | undefined
    const tight = parent?.['tight'] !== false
    if (ctx.parentType === 'orderedList') {
      const start = typeof parent?.['start'] === 'number' ? parent['start'] : 1
      const delimiter = typeof parent?.['delimiter'] === 'string' ? parent['delimiter'] : '.'
      return renderItem(node, h, `${String(start + ctx.index)}${delimiter}`, null, tight)
    }
    const bullet = typeof parent?.['bullet'] === 'string' ? parent['bullet'] : '-'
    return renderItem(node, h, bullet, null, tight)
  },
})

export const NoteTaskItem = TaskItem.extend({
  renderMarkdown: (node, h, ctx) => {
    const parent = ctx.meta?.['parentAttrs'] as Record<string, unknown> | undefined
    const bullet = typeof parent?.['bullet'] === 'string' ? parent['bullet'] : '-'
    const box = node.attrs?.['checked'] === true ? '[x]' : '[ ]'
    return renderItem(node, h, bullet, box, parent?.['tight'] !== false)
  },
}).configure({ nested: true })
