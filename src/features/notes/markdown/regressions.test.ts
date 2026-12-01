import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from './codec'
import { roundTripProblems } from './testing/check'

// One minimal input per defect found in the stock Tiptap 3.35.1 Markdown round trip (with
// marked 17). Each name says what the stock setup did; the test pins what the codec does now.
const UNCHANGED: [string, string][] = [
  ['stock closed a fence early when the code contained a fence', '````md\n```js\nx\n```\n````\n'],
  ['stock flattened a heading that opens a list item', '- # Título\n'],
  ['stock deleted link reference definitions', '[ref]: https://example.com\n'],
  [
    'marked dropped a repeated link definition',
    '[a][ref]\n\n[ref]: https://a.example\n\n[ref]: https://b.example\n',
  ],
  ['stock read a footnote definition as a link definition', 'nota[^1]\n\n[^1]: Definição.\n'],
  ['stock dropped the backslash of \\# and turned the line into a heading', '\\# não é título\n'],
  ['stock dropped the backslash of 1\\. and made a list', '1\\. não é lista\n'],
  ['stock rewrote &copy; as &amp;copy;', 'Entidade &copy; e &nbsp; e &#x27;.\n'],
  [
    'stock escaped inline HTML in Node and dropped tags in the browser',
    'Tecla <kbd>K</kbd> e <!-- nota -->.\n',
  ],
  ['stock escaped wikilinks', '[[Nota]] [[Nota|apelido]] [[Nota#Título]] ![[a.excalidraw]]\n'],
  ['stock escaped Dataview fields', '- [ ] estudar [due:: 2026-12-05]\n'],
  ['stock escaped footnote references and callouts', '> [!note] Título\n> texto[^1]\n'],
  ['stock doubled backslashes and escaped underscores inside math', 'Soma $\\sum_{i=0}^{n} i$.\n'],
  ['stock merged a * list into the - list above it', '- a\n\n* b\n'],
  ['stock merged a 1) list into the 1. list above it', '1. a\n\n1) b\n'],
  ['stock moved a nested ordered list up one level', '1. um\n   - misto\n     1. dentro\n'],
  ['stock turned ordered task boxes into escaped text', '1. [ ] tarefa\n2. [x] feita\n'],
  ['stock made a mixed task and bullet list loose', '- item\n- [ ] tarefa\n- item\n'],
  ['stock lost bold around a wikilink', '**[[Nota]]** e *[[Outra]]*\n'],
  ['stock produced an invalid document for bold code', '**negrito `código`**\n'],
  ['stock produced an invalid document for an image inside text', 'veja ![ícone](i.png) aqui\n'],
  ['stock rewrote a < b as a &lt; b', 'a < b, c > d, x -> y, R&D\n'],
  ['stock escaped every underscore', 'nome_de_variavel e fim_ e 5 * 3\n'],
  ['stock rewrote autolinks as [url](url)', '<https://example.com> e https://example.com/a_b\n'],
  ['stock merged two adjacent links to the same address', '[a](https://x.y)[b](https://x.y)\n'],
  [
    'stock deleted the cells beyond the header of a table',
    '| a | b |\n| --- | --- |\n| 1 | 2 | 3 |\n',
  ],
]

const NORMALIZED: [string, string, string][] = [
  [
    'stock deleted a fence indented by 1 to 3 spaces; its indentation is now dropped',
    'antes\n\n  ```js\n  const a = 1\n  ```\n\ndepois\n',
    'antes\n\n```js\nconst a = 1\n```\n\ndepois\n',
  ],
  [
    'multiple blank lines become one instead of visible &nbsp; paragraphs',
    'a\n\n\n\n\n\nb\n',
    'a\n\nb\n',
  ],
  ['a note made only of &nbsp; is kept (stock wrote an empty file)', '&nbsp;', '&nbsp;\n'],
]

describe('stock defects, fixed', () => {
  it.each(UNCHANGED)('%s', (_name, input) => {
    expect(serializeMarkdown(parseMarkdown(input))).toBe(input)
    expect(roundTripProblems(input)).toEqual([])
  })

  it.each(NORMALIZED)('%s', (_name, input, output) => {
    expect(serializeMarkdown(parseMarkdown(input))).toBe(output)
    expect(roundTripProblems(input)).toEqual([])
  })
})

// Obsidian %% comments: verbatim inline and as blocks. The first two inputs are the failures the
// codec had before it knew the syntax: escapes added inside an inline comment, and a comment block
// holding a list rewritten as a paragraph and a list.
const COMMENTS: [string, string][] = [
  ['inline comment content gets no escapes', 'Texto %%comentário com *ênfase* e [x]%% fim.\n'],
  ['a comment block holding a list stays one block', '%%\nbloco de comentário\n- item\n%%\n'],
  [
    'a comment block right after a paragraph line, followed by text',
    'Parágrafo.\n%%\ncom [[Nota]]\n- item\n\n```js\nx\n```\n%%\nDepois, colado.\n',
  ],
  ['a comment block right after a list', '- um\n- dois\n%%\nc\n- item\n%%\n'],
  ['a comment block right after a quote', '> citação\n%%\nc\n%%\n'],
  ['a comment block right after an HTML block', '<div>\nx\n</div>\n%%\nc\n\nd\n%%\n'],
  ['a link definition right after a comment block', '%%\nc\n%%\n[ref]: https://example.com\nfim\n'],
  ['a comment block inside a list item', '- item\n  %%\n  c com [[Nota]]\n  %%\n- outro\n'],
  ['a comment block inside a quote', '> %%\n> c com [[Nota]]\n> %%\n'],
  ['an inline comment spanning lines', 'Texto %%linha um\nlinha dois%% fim.\n'],
  [
    'inline comments in a table cell and a heading',
    '## T %%c%%\n\n| a %%[[b]]%% | c   |\n| ----------- | --- |\n',
  ],
]

function hasWikiLinkNode(node: JSONContent): boolean {
  return node.type === 'wikiLink' || (node.content ?? []).some(hasWikiLinkNode)
}

describe('Obsidian %% comments', () => {
  it.each(COMMENTS)('%s', (_name, input) => {
    expect(serializeMarkdown(parseMarkdown(input))).toBe(input)
    expect(roundTripProblems(input)).toEqual([])
  })

  it('does not read links inside a comment as links', () => {
    expect(hasWikiLinkNode(parseMarkdown('a %%[[Oculta]] e ![[x.png]]%% b\n'))).toBe(false)
    expect(hasWikiLinkNode(parseMarkdown('%%\n- [[Oculta]]\n%%\n'))).toBe(false)
    expect(hasWikiLinkNode(parseMarkdown('[[Visível]]%%[[Oculta]]%%\n'))).toBe(true)
  })

  it('keeps an unclosed %% as ordinary text', () => {
    expect(serializeMarkdown(parseMarkdown('%%sem fechamento\n\n- lista\n'))).toBe(
      '%%sem fechamento\n\n- lista\n',
    )
    expect(roundTripProblems('%%sem fechamento\n- lista\n')).toEqual([])
  })

  it('writes a typed %% comment as typed', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a %%[x] *y*%% b' }] }],
    }
    expect(serializeMarkdown(doc)).toBe('a %%[x] *y*%% b\n')
  })
})
