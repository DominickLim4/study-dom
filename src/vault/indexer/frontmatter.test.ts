import { describe, expect, it } from 'vitest'
import { MAX_FRONTMATTER_LENGTH, readFrontmatter } from './frontmatter'

const block = (...yaml: string[]) => `---\n${yaml.join('\n')}${yaml.length > 0 ? '\n' : ''}---\n`

describe('readFrontmatter', () => {
  it('reads id, created and tags', () => {
    expect(
      readFrontmatter(
        block(
          'id: 01JE5Z1AXRQ2N4V6B8D0F2H4K6',
          'created: 2026-12-01T10:00:00.000Z',
          'tags: [estudo, "#grafos", Estudo]',
        ),
      ),
    ).toEqual({
      id: '01JE5Z1AXRQ2N4V6B8D0F2H4K6',
      created: '2026-12-01T10:00:00.000Z',
      tags: ['estudo', 'grafos'],
    })
  })

  it('accepts tags as a list, a comma or space separated string, or under "tag"', () => {
    expect(readFrontmatter(block('tags:', '  - um', '  - dois'))).toEqual({ tags: ['um', 'dois'] })
    expect(readFrontmatter(block('tags: um, dois três'))).toEqual({ tags: ['um', 'dois', 'três'] })
    expect(readFrontmatter(block('tag: sozinha'))).toEqual({ tags: ['sozinha'] })
    expect(readFrontmatter(block('tags: [2026, plano-2026, c++, {a: 1}, [x]]'))).toEqual({
      tags: ['plano-2026'],
    })
  })

  it('has nothing to report without frontmatter or with an empty one', () => {
    expect(readFrontmatter(null)).toEqual({ tags: [] })
    expect(readFrontmatter(block())).toEqual({ tags: [] })
    expect(readFrontmatter(block('# só um comentário'))).toEqual({ tags: [] })
    expect(readFrontmatter('\uFEFF---\r\nid: x\r\n---\r\n')).toEqual({ id: 'x', tags: [] })
  })

  it('ignores fields of the wrong type or size without failing the rest', () => {
    expect(
      readFrontmatter(
        block('id: 12345', 'created: [2026]', 'tags: 7', `title: ${'x'.repeat(1000)}`),
      ),
    ).toEqual({ tags: [] })
    expect(readFrontmatter(block(`id: ${'a'.repeat(200)}`, 'created: hoje'))).toEqual({
      created: 'hoje',
      tags: [],
    })
    expect(readFrontmatter(block('id: "  "', 'tags: ["#", ""]'))).toEqual({ tags: [] })
  })

  it('reports YAML that is invalid, not a mapping, too large or an alias bomb', () => {
    const problems = [
      block('id: [sem fechar'),
      block('- uma', '- lista'),
      block('apenas texto'),
      block('a: 1', 'a: 2'),
      block(`texto: "${'x'.repeat(MAX_FRONTMATTER_LENGTH)}"`),
      block(
        'a: &a [x, x, x, x, x, x, x, x, x, x]',
        'b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]',
        'c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]',
        'd: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]',
        'e: [*d, *d, *d, *d, *d, *d, *d, *d, *d, *d]',
      ),
    ]
    for (const raw of problems) {
      const facts = readFrontmatter(raw)
      expect(facts.tags).toEqual([])
      expect(facts.problem, raw.slice(0, 40)).toEqual(expect.any(String))
    }
  })

  it('never lets a key reach the object prototype', () => {
    const facts = readFrontmatter(block('__proto__: {id: injetado}', 'tags: [ok]'))
    expect(facts).toEqual({ tags: ['ok'] })
    expect(({} as { id?: unknown }).id).toBeUndefined()
  })
})
