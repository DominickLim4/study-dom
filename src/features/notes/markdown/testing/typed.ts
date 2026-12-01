import type { JSONContent } from '@tiptap/core'
import { parseMarkdown, serializeMarkdown } from '@/features/notes/markdown/codec'

// Typed-text round trips, for the tests. Nothing here ships in the app bundle.
//
// What the user typed is what the user sees after the note is saved and opened again:
// text(parse(serialize(doc))) is the typed text, in every place text can sit, for text full of
// characters that mean something in Markdown. Typed syntax stays text: it gains no formatting.
//
// One thing CommonMark cannot keep is whitespace at the very start or end of a text block (a
// paragraph, a heading, a cell); it is not content there, so those edges are compared trimmed.
// Tabs are not generated: marked turns a tab inside a list item into spaces, whatever is written.
// Link text is not a position here: marked drops the escapes of `[` and `]` inside link text
// before reading it, so typed `[a](b)` there reads back as a link inside the link.

/** Deterministic PRNG so a failure is reproducible from the seed. */
function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const PIECES = [
  ...'[]()<>&*_~`#+-=|!\\$%^{}:;/."\''.split(''),
  ...'[]<>&*_\\'.split(''),
  ' ',
  ' ',
  '  ',
  'a',
  'b',
  'x',
  'ação',
  '0',
  '1.',
  '2)',
  '[[',
  ']]',
  '%%',
  '<!--',
  '-->',
  '&copy;',
  '&#35;',
  '&amp;',
  '&lt;',
  '&nbsp;',
  'https://example.com/a_b',
  '[ ]',
  '[x]',
  '[^1]',
  '[!note]',
  '[due:: x]',
  '$x$',
  '**',
  '__',
  '~~',
  '``',
  '<b>',
  '</b>',
  '\u00A0',
  '\u200B',
]

/** Text a person could type, heavy in characters that mean something in Markdown. */
export function typedStrings(count: number, seed: number): string[] {
  const next = random(seed)
  const pick = () => PIECES[Math.floor(next() * PIECES.length)] ?? ''
  const strings: string[] = []
  while (strings.length < count) {
    const typed = Array.from({ length: 1 + Math.floor(next() * 10) }, pick).join('')
    // Whitespace alone is an empty block, not typed text.
    if (typed.trim() !== '') strings.push(typed)
  }
  return strings
}

export const FIXED = [
  'o vetor array[0] guarda',
  'Ver [[Outra nota',
  'lista [1, 2, 3] e mapa {a: [x]}',
  'custa R$ 10 e a < b',
  'use snake_case e 2 * 3 * 4',
  'Vec<String> e List<int>',
  'a &amp b e &copy; literal',
  '*x* e **y** e _z_ e ~~w~~ e `v`',
  '[texto](https://example.com) e ![alt](img.png)',
  '<!-- não é comentário --> e <kbd>K</kbd>',
  '1. não é lista',
  '- nem isto',
  '# nem título',
  '> nem citação',
  '---',
  'termina com barra \\',
  'C:\\Users\\nota',
  'dois  espaços e\u00A0não separável',
  'Título ##',
  '[[Nota]] e ![[x.png]] escritos como texto',
  'https://example.com/a_b',
  '#tag e @due(2026-12-05)',
]

const text = (value: string, marks: string[] = []): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks.length > 0 ? { marks: marks.map((type) => ({ type })) } : {}),
})
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })
const typedNode = (value: string): JSONContent[] => (value === '' ? [] : [text(value)])

export interface Position {
  /** The document with `typed` placed in it. */
  build: (typed: string) => JSONContent
  /** Text around the typed text in the same text block, as shown. */
  before?: string
  after?: string
  /** Marks the typed text carries (and must still carry, and only these). */
  marks?: string[]
  /** Marks the surrounding text carries, allowed on that text. */
  around?: string[]
}

export const POSITIONS: Record<string, Position> = {
  paragraph: { build: (t) => doc(paragraph(...typedNode(t))) },
  'paragraph between words': {
    build: (t) => doc(paragraph(text('início '), ...typedNode(t), text(' fim'))),
    before: 'início ',
    after: ' fim',
  },
  heading: {
    build: (t) => doc({ type: 'heading', attrs: { level: 2 }, content: typedNode(t) }),
  },
  'list item': {
    build: (t) =>
      doc({
        type: 'bulletList',
        content: [{ type: 'listItem', content: [paragraph(...typedNode(t))] }],
      }),
  },
  'task item': {
    build: (t) =>
      doc({
        type: 'taskList',
        content: [
          { type: 'taskItem', attrs: { checked: false }, content: [paragraph(...typedNode(t))] },
        ],
      }),
  },
  blockquote: { build: (t) => doc({ type: 'blockquote', content: [paragraph(...typedNode(t))] }) },
  'table cell': {
    build: (t) =>
      doc({
        type: 'table',
        content: [
          { type: 'tableRow', content: [{ type: 'tableHeader', content: [paragraph(text('h'))] }] },
          {
            type: 'tableRow',
            content: [{ type: 'tableCell', content: [paragraph(...typedNode(t))] }],
          },
        ],
      }),
  },
  bold: {
    build: (t) => doc(paragraph(text('a '), ...(t === '' ? [] : [text(t, ['bold'])]), text(' z'))),
    before: 'a ',
    after: ' z',
    marks: ['bold'],
  },
  italic: {
    build: (t) =>
      doc(paragraph(text('a '), ...(t === '' ? [] : [text(t, ['italic'])]), text(' z'))),
    before: 'a ',
    after: ' z',
    marks: ['italic'],
  },
  strike: {
    build: (t) =>
      doc(paragraph(text('a '), ...(t === '' ? [] : [text(t, ['strike'])]), text(' z'))),
    before: 'a ',
    after: ' z',
    marks: ['strike'],
  },
  'next to wikilinks': {
    build: (t) =>
      doc(
        paragraph({ type: 'wikiLink', attrs: { target: 'A' } }, ...typedNode(t), {
          type: 'wikiLink',
          attrs: { target: 'B' },
        }),
      ),
  },
  'next to code spans': {
    build: (t) => doc(paragraph(text('c1', ['code']), ...typedNode(t), text('c2', ['code']))),
    before: 'c1',
    after: 'c2',
    around: ['code'],
  },
}

/** The first text block of a document, in document order. */
function firstTextblock(node: JSONContent): JSONContent | null {
  if (node.type === 'paragraph' || node.type === 'heading') return node
  for (const child of node.content ?? []) {
    if (child.type === 'tableRow' && child.content?.[0]?.type === 'tableHeader') continue
    const found = firstTextblock(child)
    if (found) return found
  }
  return null
}

const SHOWN_MARKS = new Set(['rawText', 'sourceForm'])

interface Shown {
  text: string
  /** Formatting on the shown text, by character run: verbatim and written-form marks left out. */
  formatting: string[]
}

/** What the editor shows for a text block: its text, and the formatting it carries. */
function shown(block: JSONContent | null): Shown {
  let value = ''
  const formatting: string[] = []
  for (const child of block?.content ?? []) {
    if (child.type !== 'text') continue
    value += child.text ?? ''
    const marks = (child.marks ?? [])
      .filter((mark) => !SHOWN_MARKS.has(mark.type))
      // A URL typed as text is shown as the same text, linked by GFM: not formatting the user lost.
      .filter((mark) => !(mark.type === 'link' && mark.attrs?.['autolink'] != null))
      .map((mark) => mark.type)
      .sort()
    formatting.push(marks.join('+'))
  }
  return { text: value, formatting }
}

const trimEdges = (value: string) => value.replace(/^[\s\u0020]+|[\s\u0020]+$/g, '')

/** Null when the typed text comes back as typed; otherwise what went wrong. */
export function check(position: Position, typed: string): string | null {
  const before = position.before ?? ''
  const after = position.after ?? ''
  const markdown = serializeMarkdown(position.build(typed))
  const block = firstTextblock(parseMarkdown(markdown))
  const result = shown(block)
  const expected = trimEdges(before + typed + after)
  if (trimEdges(result.text) !== expected) {
    return `shown ${JSON.stringify(result.text)} (file ${JSON.stringify(markdown)})`
  }
  // Typed syntax gains no formatting: the context's own marks, and nothing else.
  const allowed = new Set(['', (position.marks ?? []).join('+'), ...(position.around ?? [])])
  const unexpected = result.formatting.filter((marks) => !allowed.has(marks))
  if (unexpected.length > 0) {
    return `formatting ${JSON.stringify(unexpected)} (file ${JSON.stringify(markdown)})`
  }
  return null
}
