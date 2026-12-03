import { blogStrings } from './strings'

// A post's body as a small tree of allowed elements, from the document the notes' Markdown codec
// parses (handed in by the app): the same tree is drawn by React in the app and written as HTML in
// the exported site. Only the elements and attributes listed here exist; text is always text, so
// raw HTML in a note is shown as written, never interpreted. Links go only to http, https and
// mailto addresses or to what the caller resolves; images only to what the caller resolves.

/** A node of the editor's document, as the codec parses it (Tiptap's JSONContent, structurally). */
export interface DocNode {
  type?: string | undefined
  attrs?: Record<string, unknown> | undefined
  content?: DocNode[] | undefined
  text?: string | undefined
  marks?: { type: string; attrs?: Record<string, unknown> | undefined }[] | undefined
}

export type Tag =
  | 'p'
  | 'h4'
  | 'h5'
  | 'h6'
  | 'blockquote'
  | 'ul'
  | 'ol'
  | 'li'
  | 'pre'
  | 'code'
  | 'hr'
  | 'br'
  | 'table'
  | 'thead'
  | 'tbody'
  | 'tr'
  | 'th'
  | 'td'
  | 'img'
  | 'a'
  | 'strong'
  | 'em'
  | 's'
  | 'span'

export interface HElement {
  tag: Tag
  attrs: Record<string, string>
  children: HNode[]
}

export type HNode = string | HElement

export interface BodyLinks {
  /**
   * Where an image of the note at `from` points (`target` as written in `![[…]]` or in `![](…)`):
   * the address to load it from, or null when it is not one the caller shows.
   */
  image: (target: string, from: string) => string | null
  /** Where a link to another note goes; null leaves the link's text as plain text. */
  note: (target: string, from: string) => string | null
}

const SAFE_SCHEME = /^(?:https?:|mailto:)/iu

function el(tag: Tag, children: HNode[] = [], attrs: Record<string, string> = {}): HElement {
  return { tag, attrs, children }
}

function textOf(node: DocNode): string {
  if (typeof node.text === 'string') return node.text
  return (node.content ?? []).map(textOf).join('')
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/** A link target as written: `a%20b.png` is the file `a b.png`. */
function decoded(target: string): string {
  try {
    return decodeURI(target)
  } catch {
    return target
  }
}

function isExternal(href: string): boolean {
  return SAFE_SCHEME.test(href.trim())
}

/** One text node with its marks, outermost first (link, then strong, em, s, code). */
function inlineText(node: DocNode, from: string, links: BodyLinks): HNode {
  let out: HNode = node.text ?? ''
  const marks = node.marks ?? []
  const has = (type: string) => marks.some((mark) => mark.type === type)
  if (has('code')) out = el('code', [out])
  if (has('strike')) out = el('s', [out])
  if (has('italic')) out = el('em', [out])
  if (has('bold')) out = el('strong', [out])
  const link = marks.find((mark) => mark.type === 'link')
  if (link !== undefined) {
    const href = str(link.attrs?.['href'])?.trim() ?? ''
    if (isExternal(href)) {
      out = el('a', [out], { href, rel: 'noopener noreferrer' })
    } else if (href !== '' && !/^[a-z][a-z0-9+.-]*:/iu.test(href) && !href.startsWith('#')) {
      const internal = links.note(decoded(href), from)
      if (internal !== null) out = el('a', [out], { href: internal })
    }
  }
  return out
}

function wikiLink(node: DocNode, from: string, links: BodyLinks): HNode {
  const target = str(node.attrs?.['target']) ?? ''
  const alias = str(node.attrs?.['alias'])
  const heading = str(node.attrs?.['heading'])
  if (node.attrs?.['embed'] === true) {
    const src = links.image(target, from)
    if (src !== null) return el('img', [], { src, alt: alias ?? '', loading: 'lazy' })
    return alias ?? target
  }
  const label = alias ?? (heading === null ? target : `${target} › ${heading}`)
  const href = links.note(target, from)
  return href === null ? label : el('a', [label], { href })
}

function image(node: DocNode, from: string, links: BodyLinks): HNode {
  const src = str(node.attrs?.['src'])?.trim() ?? ''
  const alt = str(node.attrs?.['alt']) ?? ''
  if (isExternal(src)) {
    // Never loaded: an image from another site would be a request the reader did not ask for.
    return el('a', [blogStrings.site.externalImage(alt)], { href: src, rel: 'noopener noreferrer' })
  }
  const local =
    /^[a-z][a-z0-9+.-]*:/iu.test(src) || src === '' ? null : links.image(decoded(src), from)
  return local === null ? alt : el('img', [], { src: local, alt, loading: 'lazy' })
}

function inline(nodes: DocNode[] | undefined, from: string, links: BodyLinks): HNode[] {
  const out: HNode[] = []
  for (const node of nodes ?? []) {
    switch (node.type) {
      case 'text':
        out.push(inlineText(node, from, links))
        break
      case 'hardBreak':
        out.push(el('br'))
        break
      case 'wikiLink':
        out.push(wikiLink(node, from, links))
        break
      case 'image':
        out.push(image(node, from, links))
        break
      default:
        out.push(textOf(node))
    }
  }
  return out
}

/** The blog's name is h1, a day h2 and a post's title h3: a body's headings start at h4. */
const HEADINGS: readonly Tag[] = ['h4', 'h5', 'h6']

function block(node: DocNode, from: string, links: BodyLinks): HNode | null {
  const children = () => blocks(node.content, from, links)
  switch (node.type) {
    case 'paragraph': {
      const content = inline(node.content, from, links)
      return content.length === 0 ? null : el('p', content)
    }
    case 'heading': {
      const level = typeof node.attrs?.['level'] === 'number' ? node.attrs['level'] : 1
      const tag = HEADINGS[Math.min(Math.max(level, 1), 3) - 1] ?? 'h6'
      return el(tag, inline(node.content, from, links))
    }
    case 'blockquote':
      return el('blockquote', children())
    case 'bulletList':
    case 'taskList':
      return el('ul', children(), node.type === 'taskList' ? { class: 'tasks' } : {})
    case 'orderedList': {
      const start = node.attrs?.['start']
      return el(
        'ol',
        children(),
        typeof start === 'number' && Number.isInteger(start) && start !== 1
          ? { start: String(start) }
          : {},
      )
    }
    case 'listItem':
      return el('li', children())
    case 'taskItem': {
      const done = node.attrs?.['checked'] === true
      return el(
        'li',
        [
          el('span', [done ? '☑' : '☐'], {
            class: 'task-box',
            title: done ? blogStrings.site.taskDone : blogStrings.site.taskOpen,
          }),
          ...children(),
        ],
        { class: done ? 'task done' : 'task' },
      )
    }
    case 'codeBlock': {
      const language = str(node.attrs?.['language'])?.toLowerCase() ?? ''
      const safe = /^[a-z0-9+#-]{1,30}$/u.test(language) ? { class: `language-${language}` } : {}
      return el('pre', [el('code', [textOf(node)], safe)])
    }
    case 'rawBlock':
      // HTML, math, footnotes: shown as the text the note has, never as markup.
      return el('pre', [el('code', [textOf(node)])], { class: 'raw' })
    case 'horizontalRule':
      return el('hr')
    case 'table': {
      const rows = (node.content ?? []).map((row) => block(row, from, links))
      const [head, ...body] = rows.filter((row): row is HNode => row !== null)
      if (head === undefined) return null
      return el('table', [el('thead', [head]), ...(body.length === 0 ? [] : [el('tbody', body)])])
    }
    case 'tableRow':
      return el('tr', children())
    case 'tableHeader':
    case 'tableCell': {
      const cell = node.type === 'tableHeader' ? 'th' : 'td'
      // A cell holds paragraphs; one paragraph is written without its <p>.
      const content = node.content ?? []
      const only = content.length === 1 && content[0]?.type === 'paragraph' ? content[0] : null
      return el(cell, only === null ? children() : inline(only.content, from, links))
    }
    default: {
      const text = textOf(node)
      return text === '' ? null : el('p', [text])
    }
  }
}

function blocks(nodes: DocNode[] | undefined, from: string, links: BodyLinks): HNode[] {
  const out: HNode[] = []
  for (const node of nodes ?? []) {
    const made = block(node, from, links)
    if (made !== null) out.push(made)
  }
  return out
}

/** The body of the note at `from` (its parsed document) as allowed elements. */
export function bodyTree(doc: DocNode, from: string, links: BodyLinks): HNode[] {
  return blocks(doc.content, from, links)
}

// ---- HTML -----------------------------------------------------------------------------------

const VOID = new Set<Tag>(['br', 'hr', 'img'])

/** Text for HTML content or a quoted attribute: every character that could start markup escaped. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const ATTRIBUTE = /^[a-z][a-z-]*$/u

export function toHtml(nodes: readonly HNode[]): string {
  let out = ''
  for (const node of nodes) {
    if (typeof node === 'string') {
      out += escapeHtml(node)
      continue
    }
    let attrs = ''
    for (const [name, value] of Object.entries(node.attrs)) {
      if (!ATTRIBUTE.test(name) || name.startsWith('on')) continue
      attrs += ` ${name}="${escapeHtml(value)}"`
    }
    out += `<${node.tag}${attrs}>`
    if (!VOID.has(node.tag)) out += `${toHtml(node.children)}</${node.tag}>`
  }
  return out
}

/** The plain text of a tree (for a summary or a test). */
export function plainText(nodes: readonly HNode[]): string {
  return nodes.map((node) => (typeof node === 'string' ? node : plainText(node.children))).join('')
}
