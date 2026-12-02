import { describe, expect, it } from 'vitest'
import { parseInlineMarkdown } from './inline-markdown'

describe('inline Markdown of activity texts', () => {
  it('reads emphasis, strong, code, links between notes and plain links', () => {
    expect(
      parseInlineMarkdown(
        'Um *heap* é **completo**, use `heapq` e veja [[Heaps#Inserção|inserção]] ou [a doc](https://exemplo.invalid/x).',
      ),
    ).toEqual([
      { kind: 'text', text: 'Um ' },
      { kind: 'em', children: [{ kind: 'text', text: 'heap' }] },
      { kind: 'text', text: ' é ' },
      { kind: 'strong', children: [{ kind: 'text', text: 'completo' }] },
      { kind: 'text', text: ', use ' },
      { kind: 'code', text: 'heapq' },
      { kind: 'text', text: ' e veja ' },
      { kind: 'wikilink', target: 'Heaps', label: 'inserção' },
      { kind: 'text', text: ' ou ' },
      {
        kind: 'link',
        children: [{ kind: 'text', text: 'a doc' }],
        href: 'https://exemplo.invalid/x',
      },
      { kind: 'text', text: '.' },
    ])
  })

  it('nests emphasis and keeps code verbatim', () => {
    expect(parseInlineMarkdown('*a **b** c* e `*x*` e _y_')).toEqual([
      {
        kind: 'em',
        children: [
          { kind: 'text', text: 'a ' },
          { kind: 'strong', children: [{ kind: 'text', text: 'b' }] },
          { kind: 'text', text: ' c' },
        ],
      },
      { kind: 'text', text: ' e ' },
      { kind: 'code', text: '*x*' },
      { kind: 'text', text: ' e ' },
      { kind: 'em', children: [{ kind: 'text', text: 'y' }] },
    ])
  })

  it('leaves what is not markup as written: lone asterisks, snake_case, HTML, escapes', () => {
    const text = (input: string) => parseInlineMarkdown(input)
    expect(text('2 * 3 * 4')).toEqual([{ kind: 'text', text: '2 * 3 * 4' }])
    expect(text('snake_case_name')).toEqual([{ kind: 'text', text: 'snake_case_name' }])
    expect(text('<b>negrito</b> <img src=x onerror=alert(1)>')).toEqual([
      { kind: 'text', text: '<b>negrito</b> <img src=x onerror=alert(1)>' },
    ])
    expect(text('\\*não\\* e `` a`b ``')).toEqual([
      { kind: 'text', text: '*não* e ' },
      { kind: 'code', text: 'a`b' },
    ])
    expect(text('[[ ]] e [x] e `aberto')).toEqual([{ kind: 'text', text: '[[ ]] e [x] e `aberto' }])
  })

  it('names a link to a heading by note and heading', () => {
    expect(parseInlineMarkdown('[[Grafos#BFS]]')).toEqual([
      { kind: 'wikilink', target: 'Grafos', label: 'Grafos › BFS' },
    ])
  })
})
