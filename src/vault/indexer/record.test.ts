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

  it('refuses values that are not records', () => {
    for (const value of [null, 'x', [], { size: -1 }, { ...analyzeNote('a', stat), tags: [7] }]) {
      expect(parseRecord(value)).toBeNull()
    }
  })
})
