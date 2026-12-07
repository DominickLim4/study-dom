import { Lexer, type Token, type Tokenizer } from 'marked'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lexTopLevel, parseMarkdown, serializeMarkdown } from './codec'
import { commentOpenerLookups, createNoteMarked } from './syntax'
import { blockPairs, randomDocuments } from './testing/generators'
import { bodyOf, loadCorpus } from './testing/roundtrip'

// Obsidian %% comment blocks end a list, a quote, a table or a paragraph that a CommonMark reader
// would continue into them. The codec's lexer finds where they open once per text it reads (see
// NoteLexer); here it must read every text exactly as a plain scan at every block does.

const CASES: Record<string, string> = {
  'at the very start': '%%\nc\n%%\ntexto\n',
  'after a paragraph line': 'Texto.\n%%\nc com [[Nota]]\n%%\nDepois.\n',
  'after a list': '- um\n- dois\n%%\nc\n- item\n%%\n',
  'after a list, opener indented by one space': '- um\n %%\n c\n %%\n',
  'inside a list item, indented by two spaces': '- um\n  %%\n  c\n  %%\n- dois\n',
  'after a list, opener indented by three spaces': '- um\n   %%\n c\n %%\n',
  'indented by four spaces: code, not a comment': 'texto\n\n    %%\n    c\n    %%\n',
  'inside a nested list': '- a\n  - b\n    %%\n    c\n    %%\n  - d\n',
  'after an ordered list': '1. um\n2. dois\n%%\nc\n%%\n',
  'after a lazy continuation line of a list item': '- item\ncontinuação\n%%\nc\n%%\n',
  'after a quote': '> citação\n%%\nc\n%%\n',
  'after a quote, opener indented': '> citação\n  %%\nc\n%%\n',
  'inside a quote': '> a\n> %%\n> c com [[Nota]]\n> %%\n> b\n',
  'after a quote inside a list item': '- item\n  > citação\n  %%\n  c\n  %%\n',
  'after a table': '| a | b |\n| --- | --- |\n| 1 | 2 |\n%%\nc\n%%\n',
  'after a table, opener indented': '| a | b |\n| --- | --- |\n| 1 | 2 |\n   %%\nc\n%%\n',
  'after a table inside a list item':
    '- item\n\n  | a | b |\n  | --- | --- |\n  | 1 | 2 |\n  %%\n  c\n  %%\n',
  'inline comment in a table cell': '| a %%[[b]]%% | c |\n| --- | --- |\n| 1 | 2 %%x%% |\n',
  'after an HTML block': '<div>\nx\n</div>\n%%\nc\n\nd\n%%\n',
  'inside an HTML comment': '<!--\n%%\nc\n%%\n-->\n',
  'after a footnote definition': '[^1]: nota\n%%\nc\n%%\n',
  'after a math block': '$$\nx\n$$\n%%\nc\n%%\n',
  'starting after several blocks':
    '# T\n\npara\n\n- a\n\n> q\n\n| a |\n| - |\n| 1 |\n\npara longo\ncom duas linhas\n%%\ncomentário que começa depois\n%%\nfim\n',
  'two comment blocks in a row': 'a\n%%\nb\n%%\n%%\nc\n%%\n',
  'an opener closed on its own line, then a block': 'texto\n%%inline%%\nmais\n%%\nc\n%%\n',
  'an unclosed %% line, then a block': 'texto\n%%sem fechar\n\n%%\nc\n%%\n',
  'an opener with no closing anywhere': '- a\n%%\nnunca fecha\n',
  'three percent signs': 'a\n%%%\nb\n%%\n',
  'closing on a line with text': 'a\n%%\nb\nfim %% depois\n',
  'a tab before the opener': 'a\n\t%%\nc\n%%\n',
  'CRLF line breaks': 'a\r\n- b\r\n%%\r\nc\r\n%%\r\n',
  // marked reads a lazy line of a nested quote by calling the quote tokenizer again on the quote's
  // text rebuilt without its markers: a text that is not the rest of the one being read.
  'a nested quote with lazy %% lines': '>> a\n> %%\n> >y\n%%',
  'a nested quote with lazy %% lines in a list item': '- item\n\n  >> a\n  > %%\n  > >y\n  %%\n',
}

/** One long document holding every case, so later blocks are read from deep inside the text. */
const COMBINED = Object.values(CASES).join('\n')

function corpusBodies(): string[] {
  return Object.values(loadCorpus()).map(bodyOf)
}

// Every lookup checks that it was given the rest of the text being read: a marked version that
// reads otherwise fails here instead of quietly reading comments wrong.
beforeAll(() => {
  commentOpenerLookups.checkRest = true
})

afterAll(() => {
  commentOpenerLookups.checkRest = false
})

/** The tokens as plain data (marked also hangs the link definitions on the list). */
function plain(tokens: Token[] & { links?: unknown }): unknown {
  return JSON.parse(JSON.stringify({ tokens, links: tokens.links ?? null })) as unknown
}

describe('comment blocks in lists, quotes and tables', () => {
  // The lexer the codec uses against marked's own Lexer class with the same tokenizers: the latter
  // gets no help finding comment openers and looks for each one in the text it is given.
  const marked = createNoteMarked()
  const reference = (text: string) => new Lexer(marked.defaults).lex(text)

  const documents: [string, string][] = [
    ...Object.entries(CASES),
    ['all cases in one document', COMBINED],
    [
      'all cases, each in a list item',
      Object.values(CASES)
        .map((c) => `- ${c}`)
        .join(''),
    ],
    [
      'all cases, each in a quote',
      Object.values(CASES)
        .map((c) => `> ${c}`)
        .join('\n'),
    ],
    ...corpusBodies().map((body, index): [string, string] => [`corpus #${String(index)}`, body]),
  ]

  it.each(documents)('reads %s as a plain scan does', (_name, text) => {
    expect(plain(marked.lexer(text))).toEqual(plain(reference(text)))
  })

  it('reads generated documents as a plain scan does', () => {
    const cases = [...blockPairs(), ...randomDocuments(300, 20261206)]
    const different = cases
      .filter(({ markdown }) => {
        const expected = JSON.stringify(plain(reference(markdown)))
        return JSON.stringify(plain(marked.lexer(markdown))) !== expected
      })
      .map(({ name }) => name)
    expect(different).toEqual([])
  })

  it.each(Object.entries(CASES))('writes %s as before', (_name, text) => {
    const blocks = lexTopLevel(text.replace(/\r\n/g, '\n')).map(({ type, kind }) =>
      kind === null ? type : `${type}:${kind}`,
    )
    expect({ blocks, written: serializeMarkdown(parseMarkdown(text)) }).toMatchSnapshot()
  })
})

describe('a tokenizer given a text that is not the rest being read', () => {
  // Without a single % in the text being read, a lookup there finds no opener; the text given
  // here has one, so the list would take the comment block in if it were looked up.
  const READ = `${'Um parágrafo sem comentários.\n\n'.repeat(4)}fim\n`
  const GIVEN = '- x\ny\n%%\nz\n%%'

  it('scans that text for comment openers', () => {
    const marked = createNoteMarked()
    let raw: string | null = null
    marked.use({
      extensions: [
        {
          name: 'probe',
          level: 'block',
          tokenizer(src) {
            // The lexer's tokenizer is private in marked's types; the codec reaches it the same way.
            const { tokenizer } = this.lexer as unknown as { tokenizer: Tokenizer }
            if (src === READ) raw = tokenizer.list(GIVEN)?.raw ?? null
            return undefined
          },
        },
      ],
    })
    marked.lexer(READ)
    // The list ends before the comment block (marked trims the line break after it).
    expect(raw).toBe('- x\ny')
  })
})
