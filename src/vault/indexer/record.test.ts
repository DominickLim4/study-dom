import { describe, expect, it } from 'vitest'
import { analyzeNote, parseRecord } from './record'

const stat = { size: 10, mtime: 1_764_000_000_000 }

describe('note records', () => {
  // Whatever a note holds, the record made from it must pass the cache's own validation;
  // otherwise one such note would make every warm start discard the whole cache.
  const notes: Record<string, string> = {
    plain: '---\nid: 01JE5Z1AXRQ2N4V6B8D0F2H4K6\ntags: [a]\n---\n# T\n\nTexto [[x|y]] #t.\n',
    'many distinct tags': Array.from({ length: 3000 }, (_, i) => `#tag${String(i)}`).join(' '),
    'many headings': Array.from({ length: 3000 }, (_, i) => `# H${String(i)}`).join('\n'),
    'many links': Array.from({ length: 8000 }, (_, i) => `[[N${String(i)}]]`).join(' '),
    'a long alias': `[[Alvo|${'x'.repeat(5000)}]]`,
    'an empty heading text': '#   \n## **  **\n',
    'invalid frontmatter': '---\n: [\n---\ncorpo',
    tasks:
      '- [ ] a @due(2026-12-05) @priority(low)\n  - [x] b @done(2024-02-29)\n- [ ] @due(2026-02-30)',
    'more tasks than are kept': '- [ ] t\n'.repeat(6000),
    empty: '',
  }
  for (const [name, text] of Object.entries(notes)) {
    it(`reads back a record made from ${name}`, () => {
      const record = analyzeNote(text, stat)
      expect(parseRecord(structuredClone(record))).toEqual(record)
    })
  }

  it('reads the facts of a post, and reads them back', () => {
    const posts: [string, object | undefined][] = [
      [
        '---\ntype: post\ntitle: Oi\ndate: 2026-11-25\ndraft: false\ncreated: 2026-11-25T21:00:00.000Z\n---\n',
        { title: 'Oi', date: '2026-11-25', draft: false, created: '2026-11-25T21:00:00.000Z' },
      ],
      ['---\ntype: post\ndate: 2026-02-30\n---\n', { date: '2025-11-24', draft: true }],
      ['---\ntype: post\ncreated: "+275760-09-13T00:00:00.000Z"\n---\n', { draft: true }],
      ['---\ntype: blog\ntitle: Meu blog\n---\n', undefined],
    ]
    for (const [text, post] of posts) {
      const record = analyzeNote(text, stat, { post: true })
      if (post === undefined) expect(record.post).toBeUndefined()
      else expect(record.post).toMatchObject(post)
      expect(parseRecord(structuredClone(record))).toEqual(record)
    }
    expect(analyzeNote(posts[0]?.[0] ?? '', stat).post).toBeUndefined()
  })

  it('reads the facts of a reading anywhere, and reads them back', () => {
    const text =
      '---\ntype: reading\nid: 01JEREADING00000000000000A\ntitle: "Um artigo"\nurl: "https://exemplo.com/a"\nkind: artigo\nstatus: lendo\nadded: 2026-12-01\n---\nAnotação [[Grafos]].\n'
    const record = analyzeNote(text, stat)
    expect(record.reading).toEqual({
      id: '01JEREADING00000000000000A',
      title: 'Um artigo',
      url: 'https://exemplo.com/a',
      kind: 'artigo',
      status: 'lendo',
      added: '2026-12-01',
      issues: [],
    })
    expect(parseRecord(structuredClone(record))).toEqual(record)
  })

  it('keeps a reading with a bad link as a reading, without the link', () => {
    const record = analyzeNote('---\ntype: reading\nurl: "javascript:alert(1)"\n---\n', stat)
    expect(record.reading).toEqual({
      status: 'quero',
      issues: [{ field: 'url', message: 'not an http(s) link' }],
    })
    expect(parseRecord(structuredClone(record))).toEqual(record)
    expect(analyzeNote('---\ntype: post\nurl: "https://x.com"\n---\n', stat)).not.toHaveProperty(
      'reading',
    )
  })

  it('refuses a cached reading whose link is not a safe one', () => {
    const record = analyzeNote('---\ntype: reading\nurl: "https://x.com"\n---\n', stat)
    const tampered = structuredClone(record) as { reading: { url: string } }
    tampered.reading.url = 'javascript:alert(1)'
    expect(parseRecord(tampered)).toBeNull()
  })

  it('refuses values that are not records', () => {
    for (const value of [null, 'x', [], { size: -1 }, { ...analyzeNote('a', stat), tags: [7] }]) {
      expect(parseRecord(value)).toBeNull()
    }
  })
})

describe('course records', () => {
  it('takes the presentation from the body as it is, never splitting a frontmatter off it again', () => {
    // A body that starts with a block between two "---" lines (thematic breaks), as a frontmatter would.
    const text =
      '---\ntype: course\nid: C1\ntitle: Heaps\n---\n---\nUma apresentação entre linhas.\n---\n\n## Um\n\n- [[a|A]]\n'
    const record = analyzeNote(text, stat, { course: true })
    expect(record.course?.description).toContain('Uma apresentação entre linhas.')
  })
})
