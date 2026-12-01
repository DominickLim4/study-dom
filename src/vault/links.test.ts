import { describe, expect, it } from 'vitest'
import { createLinkResolver, extractWikiLinks, rewriteWikiLinks, type WikiLink } from './links'
import { compose, seededRandom } from './testing/random'
import { expectLinear } from './testing/scaling'

function targets(body: string): string[] {
  return extractWikiLinks(body).map((link) => link.raw)
}

describe('extractWikiLinks', () => {
  it('reads target, heading, alias and embed, with offsets into the body', () => {
    const body = 'Ver [[A]], [[B|apelido]], [[C#Título]], [[D#Título|x]] e ![[E]].'

    expect(extractWikiLinks(body)).toEqual<WikiLink[]>([
      { raw: '[[A]]', target: 'A', embed: false, start: 4, end: 9 },
      { raw: '[[B|apelido]]', target: 'B', alias: 'apelido', embed: false, start: 11, end: 24 },
      { raw: '[[C#Título]]', target: 'C', heading: 'Título', embed: false, start: 26, end: 38 },
      {
        raw: '[[D#Título|x]]',
        target: 'D',
        heading: 'Título',
        alias: 'x',
        embed: false,
        start: 40,
        end: 54,
      },
      { raw: '![[E]]', target: 'E', embed: true, start: 57, end: 63 },
    ])
  })

  it('keeps paths, extensions, block references and links to the same note', () => {
    const links = extractWikiLinks(
      '[[pasta/A]] [[A.md]] ![[img.png]] [[diagrama.excalidraw]] [[A#^bloco]] [[#Seção]]',
    )
    expect(links.map(({ target, heading }) => [target, heading])).toEqual([
      ['pasta/A', undefined],
      ['A.md', undefined],
      ['img.png', undefined],
      ['diagrama.excalidraw', undefined],
      ['A', '^bloco'],
      ['', 'Seção'],
    ])
  })

  it('trims spaces around the target and the heading, not around the alias', () => {
    expect(extractWikiLinks('[[ A # h | x ]]')).toMatchObject([
      { target: 'A', heading: 'h', alias: ' x ' },
    ])
  })

  it('reads the escaped pipe of a table cell as the alias separator', () => {
    const body = '| nota | link |\n| --- | --- |\n| a | [[Nota\\|apelido]] |\n'

    expect(extractWikiLinks(body)).toMatchObject([
      { raw: '[[Nota\\|apelido]]', target: 'Nota', alias: 'apelido' },
    ])
  })

  it.each([
    ['empty', '[[]]'],
    ['blank', '[[  ]]'],
    ['only an alias', '[[|x]]'],
    ['only a hash', '[[#]]'],
    ['across lines', '[[A\nB]]'],
    ['unclosed', '[[A'],
    ['escaped bracket', '\\[[A]]'],
    ['inline code', '`[[A]]`'],
    ['inline code with two backticks', '``x `[[A]]` y``'],
    ['HTML comment', '<!-- [[A]] -->'],
    ['multiline HTML comment', '<!--\n\n[[A]]\n-->'],
    ['HTML comment block never closed, which runs to the end', '<!--\ntexto\n\n[[A]]'],
    ['inline HTML comment closed on the next line', 'texto <!-- a\n[[A]] -->'],
    ['fenced code', '```\n[[A]]\n```'],
    ['tilde fence', '~~~md\n[[A]]\n~~~'],
    ['fence closed by a longer fence', '```\n[[A]]\n`````'],
    ['unclosed fence', '```\n[[A]]\n\ntexto [[B]]'],
    ['fence in a list item', '- item\n    ```js\n    [[A]]\n    ```'],
    ['fence opened on the list item line', '- ```\n  [[A]]\n  ```'],
    ['fence in a quote', '> ```\n> [[A]]\n> ```'],
    ['CRLF fence', '```\r\n[[A]]\r\n```\r\n'],
  ])('finds no link: %s', (_name, body) => {
    expect(extractWikiLinks(body)).toEqual([])
  })

  it.each([
    ['an escaped backslash before the link', '\\\\[[A]]', '[[A]]'],
    ['an unmatched backtick', '`[[A]] solto', '[[A]]'],
    ['a code span that would cross a blank line', '`a\n\n[[A]] `', '[[A]]'],
    ['the inner one of nested openings', '[[a [[A]]', '[[A]]'],
    ['three brackets', '[[[A]]', '[[A]]'],
    ['a closed comment before it', '<!-- x --> [[A]]', '[[A]]'],
    ['a fence closed before it', '```\nx\n```\n[[A]]', '[[A]]'],
    ['a fence with a backtick in its info string, which is not a fence', '```a`b\n[[A]]', '[[A]]'],
    ['a shorter closing fence, which does not close', '````\nx\n```\n````\n[[A]]', '[[A]]'],
    ['a tilde line inside a backtick fence', '```\n~~~\n```\n[[A]]', '[[A]]'],
    // Changed with the comment rules of the editor: an inline '<!--' that does not close in its
    // paragraph is text. It used to hide everything up to the end of the note.
    ['an inline HTML comment that never closes', 'texto <!-- [[A]]', '[[A]]'],
    ['an inline HTML comment cut by a blank line', 'texto <!-- a\n\n[[A]] -->', '[[A]]'],
    ['a fence in a quote that ends with the quote', '> ```\n> x\n\n[[A]]', '[[A]]'],
    ['a code span that would cross into the next list item', 'a `b\n- [[A]] `', '[[A]]'],
    ['an indented fence after a paragraph, which is paragraph text', 'p\n    ```\n[[A]]', '[[A]]'],
  ])('finds the link after %s', (_name, body, raw) => {
    expect(targets(body)).toEqual([raw])
  })

  describe('Obsidian %% comments, as the editor reads them', () => {
    it.each([
      ['inline', 'a %%[[A]] e ![[x.png]]%% b'],
      ['inline across lines of one paragraph', 'Texto %%linha um\n[[A]] dois%% fim.'],
      ['a block of its own', '%%\n[[A]]\n%%'],
      ['a block that crosses blank lines, lists and fences', '%%\n\n- [[A]]\n\n```\nx\n```\n%%'],
      ['a block indented up to three spaces', '   %%\n[[A]]\n%%'],
      ['a block that ends a paragraph', 'Parágrafo.\n%%\n[[A]]\n%%'],
      ['a block closed in the middle of its last line', '%%\nx\nfim %% [[A]]'],
      ['a block inside a list item', '- item\n  %%\n  [[A]]\n  %%'],
      ['a block inside a quote', '> %%\n> [[A]]\n> %%'],
      ['in a table cell', '| a %%[[A]]%% | b |\n| --- | --- |'],
      ['a block whose closing %% sits inside a fence', '%%\n```\n[[A]]\n%%\n```'],
    ])('hides links in a comment: %s', (_name, body) => {
      expect(targets(body)).toEqual([])
    })

    it.each([
      ['an inline %% that does not close', 'a %% [[A]]', ['[[A]]']],
      ['an inline %% that would cross a blank line', 'a %% b\n\n[[A]] %%', ['[[A]]']],
      ['an inline %% that would cross into the next list item', '- a %%\n- [[A]] %%', ['[[A]]']],
      ['a %% line with nothing to close it', '%%\n[[A]]', ['[[A]]']],
      ['a %% inside inline code, which starts first', '`%%` [[A]] %%', ['[[A]]']],
      ['a %% inside a fence, which starts first', '```\n%%\n```\n[[A]]\n%%', ['[[A]]']],
      ['an escaped %', '\\%%[[A]]%%', ['[[A]]']],
      ['a %% inside a wikilink, which starts first', '[[a%%b]] %% x', ['[[a%%b]]']],
      ['links on both sides', '[[A]]%%[[B]]%%[[C]]', ['[[A]]', '[[C]]']],
      ['an indented %% line, which is not a block opener', '    %%\n[[A]]\n%%', ['[[A]]']],
    ])('finds links next to %s', (_name, body, expected) => {
      expect(targets(body)).toEqual(expected)
    })

    it('hides code spans that start inside a comment', () => {
      expect(targets('%% `x %% [[A]] `')).toEqual(['[[A]]'])
    })
  })

  describe('hostile input', () => {
    // A note is untrusted. Finding its links must take time proportional to its size, which is
    // checked by how the time grows from one input to one eight times larger (see expectLinear),
    // not against a clock that depends on the machine. The scan before these rules grew
    // quadratically on the first case: closing code spans were searched again for every opening.
    const cases: Record<string, (scale: number) => string> = {
      'backtick runs of every length': (scale) =>
        Array.from({ length: 12 * scale }, (_, i) => '`'.repeat(i + 1) + 'x'.repeat(2000)).join(''),
      'closed code spans': (scale) => '`a` '.repeat(12_500 * scale),
      'one huge backtick run': (scale) => '`'.repeat(50_000 * scale),
      'HTML comment blocks that never close': (scale) => '<!--'.repeat(12_500 * scale),
      'unclosed HTML comments in a paragraph': (scale) => 'a <!-- '.repeat(7500 * scale),
      'closed inline HTML comments': (scale) => '<!-- c --> '.repeat(2500 * scale),
      'unclosed %% in one paragraph': (scale) => 'a %% '.repeat(5000 * scale),
      '%% lines': (scale) => '%%\n'.repeat(15_000 * scale),
      'unclosed wikilinks': (scale) => '[[a '.repeat(6000 * scale),
      'deep quotes': (scale) => `${'> '.repeat(25_000 * scale)}[[A]]`,
      'deep list items, then blank lines': (scale) =>
        `${'1. '.repeat(200)}x${'\n'.repeat(25_000 * scale)}`,
      'fence openers with an info string': (scale) => '```a\n'.repeat(10_000 * scale),
      backslashes: (scale) => '\\'.repeat(25_000 * scale),
      'HTML block openers': (scale) => '<div>\n'.repeat(10_000 * scale),
    }
    for (const [name, build] of Object.entries(cases)) {
      it(`stays linear on ${name}`, () => {
        expectLinear(build, (body) => {
          extractWikiLinks(body)
          rewriteWikiLinks(body, () => null)
        })
      }, 30_000)
    }
  })

  it('does not treat an escaped exclamation mark as an embed', () => {
    expect(extractWikiLinks('\\![[A]]')).toMatchObject([{ raw: '[[A]]', embed: false, start: 2 }])
  })

  it('gives offsets that index the body exactly, CRLF included', () => {
    const body = '---\r\ntexto [[A]]\r\n\r\n![[B#c|d]]\r\n`x` [[C]]'
    for (const link of extractWikiLinks(body)) {
      expect(body.slice(link.start, link.end)).toBe(link.raw)
    }
    expect(targets(body)).toEqual(['[[A]]', '![[B#c|d]]', '[[C]]'])
  })

  it('gives exact, ordered, non-overlapping offsets for generated bodies', () => {
    const random = seededRandom(42)
    const fragments = [
      '[[',
      ']]',
      '[[A]]',
      '![[B|x]]',
      '[[C#h]]',
      '`',
      '``',
      '\\',
      '!',
      '|',
      '#',
      '\n',
      '\r\n',
      '\n\n',
      '```\n',
      '~~~\n',
      '<!--',
      '-->',
      ' ',
      'texto',
      '> ',
      '- ',
      '\\|',
      '[',
      ']',
      '%%',
      '%%\n',
      '    ',
      '1. ',
      '<div>\n',
      '\t',
      '\r',
    ]
    for (let run = 0; run < 4000; run++) {
      const body = compose(random, fragments, 20)
      let previousEnd = 0
      for (const link of extractWikiLinks(body)) {
        expect(body.slice(link.start, link.end), JSON.stringify(body)).toBe(link.raw)
        expect(link.raw).toMatch(/^!?\[\[[^\n\r]*\]\]$/u)
        expect(link.embed).toBe(link.raw.startsWith('!'))
        expect(link.start).toBeGreaterThanOrEqual(previousEnd)
        previousEnd = link.end
      }
    }
  })
})

describe('rewriteWikiLinks', () => {
  const rename = (from: string, to: string) => (target: string) => (target === from ? to : null)

  it('replaces only the target, keeping heading, alias, embed and spacing', () => {
    expect(rewriteWikiLinks('[[A]] [[A|x]] ![[A#h|y]] [[ A ]] [[AB]]', rename('A', 'Nova'))).toBe(
      '[[Nova]] [[Nova|x]] ![[Nova#h|y]] [[ Nova ]] [[AB]]',
    )
  })

  it('keeps the escaped pipe of a table cell', () => {
    expect(rewriteWikiLinks('| [[A\\|x]] |', rename('A', 'B'))).toBe('| [[B\\|x]] |')
  })

  it('leaves links in code and comments alone', () => {
    const body = '`[[A]]`\n```\n[[A]]\n```\n<!-- [[A]] -->\n%%[[A]]%%\n%%\n[[A]]\n%%\n[[A]]'
    expect(rewriteWikiLinks(body, rename('A', 'B'))).toBe(
      '`[[A]]`\n```\n[[A]]\n```\n<!-- [[A]] -->\n%%[[A]]%%\n%%\n[[A]]\n%%\n[[B]]',
    )
  })

  it('hands each link to the callback', () => {
    const seen: WikiLink[] = []
    rewriteWikiLinks('[[A#h]] ![[B]]', (_target, link) => {
      seen.push(link)
      return null
    })
    expect(seen.map((link) => link.raw)).toEqual(['[[A#h]]', '![[B]]'])
  })

  it('refuses a replacement that would break the link', () => {
    for (const bad of ['a]]b', 'a|b', 'a#b', 'a\nb', 'a[[b', '']) {
      expect(() => rewriteWikiLinks('[[A]]', rename('A', bad)), bad).toThrow()
    }
  })

  it('changes nothing outside the targets, for generated bodies', () => {
    const random = seededRandom(7)
    const fragments = [
      '[[A]]',
      '![[A|x]]',
      '[[A#h]]',
      '[[B]]',
      '`',
      '\n',
      '\r\n',
      '```\n',
      '<!--',
      '-->',
      'texto ',
      '\\',
      '[[',
      ']]',
      '|',
      '%%',
      '%%\n',
      '- ',
      '> ',
    ]
    for (let run = 0; run < 3000; run++) {
      const body = compose(random, fragments, 16)
      expect(rewriteWikiLinks(body, () => null)).toBe(body)

      const rewritten = rewriteWikiLinks(body, (target) => (target === 'A' ? 'Nova nota' : null))
      const expected = extractWikiLinks(body)
        .reverse()
        .reduce((text, link) => {
          if (link.target !== 'A') return text
          const inner = link.raw.replace(/^(!?\[\[)A/u, '$1Nova nota')
          return text.slice(0, link.start) + inner + text.slice(link.end)
        }, body)
      expect(rewritten, JSON.stringify(body)).toBe(expected)
    }
  })
})

describe('createLinkResolver', () => {
  const resolver = createLinkResolver([
    'notes/A.md',
    'notes/sub/B.md',
    'outra/sub/B.md',
    'B.md',
    'attachments/img.png',
    'attachments/img.md',
    'LICENSE',
    'notes/Árvore.md',
    'drawings/diagrama.excalidraw',
    'pasta/.keep',
    '.studydom/trash/01JE5Z1AXRQ2N4V6B8D0F2H4K6/files/notes/Lixo.md',
  ])
  const resolve = (target: string, from = 'notes/x.md') => resolver.resolve(target, from)

  it('resolves a name to the note with that name, ignoring case and Unicode form', () => {
    expect(resolve('A')).toEqual({ path: 'notes/A.md', ambiguous: false })
    expect(resolve('a')).toEqual({ path: 'notes/A.md', ambiguous: false })
    expect(resolve('A.md')).toEqual({ path: 'notes/A.md', ambiguous: false })
    expect(resolve('Árvore'.replace('Á', 'Á'))).toMatchObject({
      path: 'notes/Árvore.md',
    })
    expect(resolve('Árvore')).toMatchObject({ path: 'notes/Árvore.md' })
  })

  it('resolves other files by their full name, a note before a file without extension', () => {
    expect(resolve('img.png')).toEqual({ path: 'attachments/img.png', ambiguous: false })
    expect(resolve('img')).toEqual({ path: 'attachments/img.md', ambiguous: false })
    expect(resolve('diagrama.excalidraw')).toMatchObject({ path: 'drawings/diagrama.excalidraw' })
    expect(resolve('license')).toMatchObject({ path: 'LICENSE' })
  })

  it('marks a name shared by several files as ambiguous and picks the shallowest, then by path', () => {
    expect(resolve('B')).toEqual({ path: 'B.md', ambiguous: true })
    expect(createLinkResolver(['z/B.md', 'a/B.md']).resolve('B', '')).toEqual({
      path: 'a/B.md',
      ambiguous: true,
    })
  })

  it('resolves a path from the vault root, with or without a leading slash or .md', () => {
    expect(resolve('notes/sub/B')).toEqual({ path: 'notes/sub/B.md', ambiguous: false })
    expect(resolve('/notes/sub/B.md')).toEqual({ path: 'notes/sub/B.md', ambiguous: false })
    expect(resolve('NOTES/SUB/b')).toMatchObject({ path: 'notes/sub/B.md' })
  })

  it('resolves the end of a path when no path from the root matches', () => {
    expect(createLinkResolver(['notes/sub/B.md']).resolve('sub/B', '')).toEqual({
      path: 'notes/sub/B.md',
      ambiguous: false,
    })
    expect(resolve('sub/B')).toEqual({ path: 'notes/sub/B.md', ambiguous: true })
  })

  it('resolves paths relative to the linking note', () => {
    expect(resolve('./A')).toEqual({ path: 'notes/A.md', ambiguous: false })
    expect(resolve('../outra/sub/B', 'notes/x.md')).toMatchObject({ path: 'outra/sub/B.md' })
    expect(resolve('../../x', 'notes/x.md')).toBeNull()
  })

  it('does not resolve missing, invalid or empty targets, nor hidden files', () => {
    expect(resolve('Nada')).toBeNull()
    expect(resolve('a:b')).toBeNull()
    expect(resolve('a\\b')).toBeNull()
    expect(resolve('pasta//A')).toBeNull()
    expect(resolve('')).toBeNull()
    expect(resolve('.keep')).toBeNull()
    expect(resolve('Lixo')).toBeNull()
    expect(resolve('.studydom/trash/01JE5Z1AXRQ2N4V6B8D0F2H4K6/files/notes/Lixo')).toBeNull()
  })
})
