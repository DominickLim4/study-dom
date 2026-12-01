import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from './codec'
import { openNote, saveWithReport } from './preserve'
import { normalizeHtml, renderHtml } from './testing/roundtrip'

// Characters in prose: what is written for text the user typed, and what is shown for escapes and
// character references read from a file.

const paragraph = (...content: JSONContent[]): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content }],
})
const text = (value: string): JSONContent => ({ type: 'text', text: value })
const inlineOf = (markdown: string) => parseMarkdown(markdown).content?.[0]?.content ?? []
const shown = (markdown: string) =>
  inlineOf(markdown)
    .map((node) => node.text ?? '')
    .join('')

describe('typed text is written with only the escapes reading it back needs', () => {
  // [typed, written to the file]; reopening shows the typed text in every case.
  const cases: [string, string][] = [
    // Brackets: only where a link, image or wikilink could start.
    ['o vetor array[0] guarda', 'o vetor array[0] guarda'],
    ['lista [1, 2, 3] e mapa {a: [x]}', 'lista [1, 2, 3] e mapa {a: [x]}'],
    ['Ver [[Outra nota', 'Ver [[Outra nota'],
    ['a]] b', 'a]] b'],
    ['[a](b) e ![i](x.png)', '\\[a](b) e !\\[i](x.png)'],
    ['[[Nota]]', '[\\[Nota]]'],
    // `<` only before what reads as an HTML tag or comment; `&` only before an entity.
    ['custa R$ 10 e a < b e a<b', 'custa R$ 10 e a < b e a<b'],
    ['Vec<String> e List<int>', 'Vec\\<String> e List\\<int>'],
    ['<!-- não --> e <b>x</b>', '\\<!-- não --> e \\<b>x\\</b>'],
    ['R&D e x -> y e &amp e AT & T', 'R&D e x -> y e &amp e AT & T'],
    ['&copy; e &#35; escritos', '\\&copy; e \\&#35; escritos'],
    // Emphasis and code: one escape per pair is enough.
    ['use snake_case e 2 * 3 * 4', 'use snake_case e 2 * 3 * 4'],
    ['*x* e **y** e _z_ e ~~w~~', '*x\\* e **y\\*\\* e \\_z_ e ~~w\\~\\~'],
    ['um ` solto', 'um ` solto'],
    ['`v`', '\\`v`'],
    // Block syntax only at the start of a line.
    ['# nem título e #tag', '\\# nem título e #tag'],
    ['1. não é lista', '1\\. não é lista'],
    ['2) nem isto', '2\\) nem isto'],
    ['- nem isto', '\\- nem isto'],
    ['> nem citação', '\\> nem citação'],
    ['---', '\\---'],
    // Backslash: doubled only before punctuation (a backslash ending the paragraph is text).
    ['C:\\Users\\nota', 'C:\\Users\\nota'],
    ['a\\*b e fim \\', 'a\\\\*b e fim \\'],
    // Never syntax in a paragraph.
    ['^ { } ( ) = ! | + %', '^ { } ( ) = ! | + %'],
  ]

  it.each(cases)('%j', (typed, written) => {
    const markdown = serializeMarkdown(paragraph(text(typed)))
    expect(markdown).toBe(`${written}\n`)
    expect(shown(markdown)).toBe(typed)
  })

  it('keeps an escape a link reference definition in the same note needs', () => {
    const doc = parseMarkdown('[a]: https://example.com\n')
    const typed = paragraph(text('ver [a] aqui'))
    const markdown = serializeMarkdown({
      type: 'doc',
      content: [...(typed.content ?? []), ...(doc.content ?? [])],
    })
    expect(markdown).toBe('ver \\[a] aqui\n\n[a]: https://example.com\n')
  })

  it('writes what GitHub and Obsidian read as the same text', () => {
    for (const [typed] of cases) {
      const markdown = serializeMarkdown(paragraph(text(typed)))
      const html = normalizeHtml(renderHtml(markdown))
      expect(html).not.toMatch(/<(?:a|em|strong|del|code|h\d|ul|ol|blockquote|hr)\b/)
    }
  })

  it('writes a typed URL as a link that ends where it did', () => {
    expect(serializeMarkdown(paragraph(text('ver https://example.com/a_b.')))).toBe(
      'ver https://example.com/a_b.\n',
    )
    // The text after it would extend a bare URL (an escape's backslash would join the address).
    expect(serializeMarkdown(paragraph(text('https://example.com/a_b<b>')))).toBe(
      '<https://example.com/a_b>\\<b>\n',
    )
    expect(
      serializeMarkdown(
        paragraph(
          text('a '),
          { type: 'text', text: 'https://example.com/a_b', marks: [{ type: 'bold' }] },
          { type: 'text', text: '<b>', marks: [{ type: 'bold' }] },
        ),
      ),
    ).toBe('a **<https://example.com/a_b>\\<b>**\n')
  })
})

describe('escapes and character references read from a file', () => {
  // [as written, as shown]
  const characters: [string, string][] = [
    ['\\[', '['],
    ['\\]', ']'],
    ['\\<', '<'],
    ['\\*', '*'],
    ['\\_', '_'],
    ['\\\\', '\\'],
    ['\\#', '#'],
    ['\\&', '&'],
    ['&lt;', '<'],
    ['&gt;', '>'],
    ['&amp;', '&'],
    ['&quot;', '"'],
    ['&apos;', "'"],
    ['&copy;', '©'],
    ['&euro;', '€'],
    ['&#35;', '#'],
    ['&#x27;', "'"],
    ['&#X1F600;', '😀'],
  ]

  it.each(characters)('shows %s as %s and writes it back as written', (written, character) => {
    const markdown = `a ${written} b\n`
    expect(shown(markdown)).toBe(`a ${character} b`)
    expect(serializeMarkdown(parseMarkdown(markdown))).toBe(markdown)
  })

  // Shown as written: a plain character could not honestly stand for them.
  const raw: [string, string][] = [
    ['&nbsp;', 'a no-break space looks like a space'],
    ['&#32;', 'a space written so it is not dropped'],
    ['&#9;', 'a tab (a control character)'],
    ['&#0;', 'read as U+FFFD, not as the number written'],
    ['&#xD800;', 'a lone surrogate, read as U+FFFD'],
    ['&#x110000;', 'past Unicode, read as U+FFFD'],
    ['&shy;', 'a soft hyphen is invisible'],
    ['&zwj;', 'a zero-width joiner is invisible'],
    ['&#x200B;', 'a zero-width space is invisible'],
    ['&#x301;', 'a combining mark would fuse with the character before it'],
    ['&check;', 'a name outside the HTML 4 table'],
    ['&foo;', 'not a character reference'],
  ]

  it.each(raw)('shows %s as written: %s', (written) => {
    const markdown = `a ${written} b\n`
    expect(shown(markdown)).toBe(`a ${written} b`)
    expect(inlineOf(markdown)[1]?.marks).toEqual([{ type: 'rawText' }])
    expect(serializeMarkdown(parseMarkdown(markdown))).toBe(markdown)
  })

  it('keeps the form of a character while it is still there, after edits around it', () => {
    const doc = parseMarkdown('a \\[b\\] &lt;c&gt; d\n')
    const [first, open, b, close, ...rest] = doc.content?.[0]?.content ?? []
    const edited = paragraph(
      { ...first, text: 'novo a ' },
      open ?? {},
      { ...b, text: 'bX' },
      close ?? {},
      ...rest,
    )
    expect(serializeMarkdown(edited)).toBe('novo a \\[bX\\] &lt;c&gt; d\n')
  })

  it('writes a character typed inside a remembered run as typed text', () => {
    const doc = parseMarkdown('&lt;&lt;\n')
    const [run] = doc.content?.[0]?.content ?? []
    expect(run?.text).toBe('<<')
    expect(serializeMarkdown(paragraph({ ...run, text: '<x<' }))).toBe('&lt;x&lt;\n')
    // A remembered form the character no longer matches is dropped.
    expect(serializeMarkdown(paragraph({ ...run, text: 'xy' }))).toBe('xy\n')
  })

  it('writes the character itself once it is inside code', () => {
    const [, open] = inlineOf('a \\[ b\n')
    const code = { ...open, marks: [...(open?.marks ?? []), { type: 'code' }] }
    expect(serializeMarkdown(paragraph(text('a '), code))).toBe('a `[`\n')
  })

  it('saves an edit in another block without touching the escapes', () => {
    const body = 'Colchetes \\[não é link\\](nem isto) e &copy;.\n\nOutro.\n'
    const opened = openNote(body)
    const content = [...(opened.doc.content ?? [])]
    content[1] = paragraph(text('Outro, editado.')).content?.[0] ?? {}
    const report = saveWithReport({ ...opened.doc, content }, opened.snapshot)
    expect(report.markdown).toBe(
      'Colchetes \\[não é link\\](nem isto) e &copy;.\n\nOutro, editado.\n',
    )
  })

  it('reads an escaped character as the same text in an independent reader', () => {
    const markdown = 'a \\[b\\] &lt;c&gt; &copy;\n'
    expect(normalizeHtml(renderHtml(serializeMarkdown(parseMarkdown(markdown))))).toBe(
      normalizeHtml(renderHtml(markdown)),
    )
  })
})
