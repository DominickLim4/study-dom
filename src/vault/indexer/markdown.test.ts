import { describe, expect, it } from 'vitest'
import { CONTEXT_MAX_LENGTH, analyzeBody, isValidTag } from './markdown'

const lines = (...parts: string[]) => parts.join('\n')

describe('analyzeBody: headings', () => {
  it('reads ATX headings with their level, as plain text', () => {
    const { headings } = analyzeBody(
      lines(
        '# Grafos',
        'texto',
        '## Busca em **largura** ##',
        '   ### Até três espaços',
        '###### Nível seis',
        '####### sete não é título',
        '#semespaço',
        '#',
        '## [[Árvores|árvore]] e `código`',
      ),
    )
    expect(headings).toEqual([
      { level: 1, text: 'Grafos' },
      { level: 2, text: 'Busca em largura' },
      { level: 3, text: 'Até três espaços' },
      { level: 6, text: 'Nível seis' },
      { level: 2, text: 'árvore e código' },
    ])
  })

  it('ignores headings inside code fences, in any fence style', () => {
    const { headings } = analyzeBody(
      lines('```md', '# dentro', '```', '~~~~', '# também dentro', '~~~~', '# fora'),
    )
    expect(headings).toEqual([{ level: 1, text: 'fora' }])
  })
})

describe('analyzeBody: tags', () => {
  it('finds #tags in text, keeping the first spelling of each', () => {
    const { tags } = analyzeBody(
      lines(
        '#estudo no começo, meio #estrutura-de-dados e #pasta/sub.',
        'Acentos #revisão e #Estudo repetido, #_sublinhado.',
        '- item #lista',
        '> citação #citada',
      ),
    )
    expect(tags).toEqual([
      'estudo',
      'estrutura-de-dados',
      'pasta/sub',
      'revisão',
      '_sublinhado',
      'lista',
      'citada',
    ])
  })

  it('does not take numbers, code, links, anchors or headings for tags', () => {
    const { tags } = analyzeBody(
      lines(
        '# Título',
        'Número #123 e `#codigo` e [[Nota#Título]] e [[#Seção]]',
        'url https://exemplo.com/#ancora e [x](https://exemplo.com/#frag) e a#b',
        '```',
        '#cerca',
        '```',
        '<!-- #comentario -->',
        '\\#escapada',
      ),
    )
    expect(tags).toEqual([])
  })

  it('accepts only tag characters, with at least one that is not a digit', () => {
    expect(isValidTag('estudo')).toBe(true)
    expect(isValidTag('2026-plano')).toBe(true)
    expect(isValidTag('a/b_c-d')).toBe(true)
    expect(isValidTag('ação')).toBe(true)
    expect(isValidTag('2026')).toBe(false)
    expect(isValidTag('')).toBe(false)
    expect(isValidTag('c++')).toBe(false)
    expect(isValidTag('com espaço')).toBe(false)
    expect(isValidTag('x'.repeat(101))).toBe(false)
  })
})

describe('analyzeBody: plain text', () => {
  it('drops Markdown syntax and keeps the words', () => {
    const { text } = analyzeBody(
      lines(
        '# Título',
        '',
        'Texto **negrito**, *itálico*, _ênfase_, ~~riscado~~, ==marcado== e snake_case.',
        'Um [link](https://exemplo.com) e ![imagem](a.png) e <https://auto.link>.',
        'Wiki [[Nota]], [[Outra|apelido]], [[Nota#Seção]], [[#Local]] e ![[desenho.excalidraw]].',
        '- [ ] tarefa',
        '- [x] feita',
        '1. numerada',
        '> citação',
        '> [!note] Aviso',
        '---',
        '| a | b |',
        '| --- | :-: |',
        '| c | d |',
        'Nota de rodapé[^1] e <b>html</b> e \\*escapado\\*.',
        '',
        '',
        '<!-- comentário',
        'de várias linhas -->depois',
      ),
    )
    expect(text).toBe(
      lines(
        'Título',
        'Texto negrito, itálico, ênfase, riscado, marcado e snake_case.',
        'Um link e imagem e https://auto.link.',
        'Wiki Nota, apelido, Nota > Seção, Local e desenho.excalidraw.',
        'tarefa',
        'feita',
        'numerada',
        'citação',
        'Aviso',
        'a b',
        'c d',
        'Nota de rodapé e html e *escapado*.',
        'depois',
      ),
    )
  })

  it('keeps the content of code blocks and inline code searchable', () => {
    const { text } = analyzeBody(
      lines('Use `Array.prototype.map` aqui.', '```ts', 'const fila = new PriorityQueue()', '```'),
    )
    expect(text).toBe(lines('Use Array.prototype.map aqui.', 'const fila = new PriorityQueue()'))
  })

  it('handles CRLF, a byte order mark, an unclosed fence and an empty body', () => {
    expect(analyzeBody('\uFEFF# Título\r\nlinha\r\n').text).toBe('Título\nlinha')
    expect(analyzeBody(lines('antes', '```', 'código sem fim')).text).toBe('antes\ncódigo sem fim')
    expect(analyzeBody('')).toEqual({ text: '', headings: [], tags: [], links: [] })
  })
})

describe('analyzeBody: links', () => {
  it('lists wikilinks with the line around each as plain text', () => {
    const { links } = analyzeBody(
      lines(
        '# Sobre [[Grafos]]',
        'Ver **[[Árvores|árvores]]** e ![[mapa.png]].',
        '```',
        '[[Dentro do código]]',
        '```',
        '| [[Tabela\\|t]] | x |',
      ),
    )
    expect(links).toEqual([
      {
        target: 'Grafos',
        embed: false,
        context: 'Sobre Grafos',
        mention: { start: 6, end: 12 },
      },
      {
        target: 'Árvores',
        embed: false,
        context: 'Ver árvores e mapa.png.',
        mention: { start: 4, end: 11 },
      },
      {
        target: 'mapa.png',
        embed: true,
        context: 'Ver árvores e mapa.png.',
        mention: { start: 14, end: 22 },
      },
      { target: 'Tabela', embed: false, context: 't x', mention: { start: 0, end: 1 } },
    ])
  })

  it('keeps the heading part of a link', () => {
    const [link] = analyzeBody('Ver [[Grafos#Busca]].').links
    expect(link).toMatchObject({
      target: 'Grafos',
      heading: 'Busca',
      context: 'Ver Grafos > Busca.',
    })
  })

  it('narrows a long line to the sentence of the link', () => {
    const filler = 'Uma frase longa sobre outra coisa qualquer que não interessa aqui. '.repeat(4)
    const body = `${filler}Esta frase cita [[Heaps]] no meio. ${filler}`
    const [link] = analyzeBody(body).links
    expect(link?.context).toBe('…Esta frase cita Heaps no meio.…')
    expect(link?.context.slice(link.mention.start, link.mention.end)).toBe('Heaps')
  })

  it('cuts a long sentence to a window around the link', () => {
    const words = (count: number) =>
      Array.from({ length: count }, (_, i) => `palavra${String(i)}`).join(' ')
    const body = `${words(60)} [[Alvo]] ${words(60)}`
    const [link] = analyzeBody(body).links
    expect(link).toBeDefined()
    if (link === undefined) return
    expect(link.context.length).toBeLessThanOrEqual(CONTEXT_MAX_LENGTH)
    expect(link.context.startsWith('…')).toBe(true)
    expect(link.context.endsWith('…')).toBe(true)
    expect(link.context.slice(link.mention.start, link.mention.end)).toBe('Alvo')
    // Cut at word boundaries.
    expect(link.context).toMatch(/^…palavra\d+ /u)
    expect(link.context).toMatch(/ palavra\d+…$/u)
  })

  it('bounds a link whose own text is longer than the context', () => {
    const alias = 'x'.repeat(CONTEXT_MAX_LENGTH * 2)
    const [link] = analyzeBody(`antes [[Alvo|${alias}]] depois`).links
    expect(link?.context.length).toBeLessThanOrEqual(CONTEXT_MAX_LENGTH)
    expect(link?.mention.start).toBeGreaterThanOrEqual(0)
    expect(link?.mention.end).toBeLessThanOrEqual(link?.context.length ?? 0)
  })
})

describe('analyzeBody: hostile input', () => {
  // A note is untrusted (it may come from an import). However it is written, analyzing it must
  // take time proportional to its size, never quadratic.
  const ticks = Array.from({ length: 400 }, (_, i) => '`'.repeat(i + 1) + 'x'.repeat(1000)).join('')
  const cases: Record<string, string> = {
    'opening brackets': '['.repeat(300_000),
    'unclosed wikilinks': '[[a '.repeat(100_000),
    'footnote openers': '[^'.repeat(150_000),
    'links without a destination': '[a]('.repeat(75_000),
    'angle brackets': '<'.repeat(300_000),
    'hash marks': '# '.repeat(150_000),
    tags: ' #a'.repeat(100_000),
    'code spans that never close': ticks,
    'many links in one sentence': Array.from(
      { length: 20_000 },
      (_, i) => `palavra [[N${String(i)}]] `,
    ).join(''),
  }
  for (const [name, text] of Object.entries(cases)) {
    it(`stays linear on ${name}`, () => {
      const started = performance.now()
      const analysis = analyzeBody(text)
      // The quadratic versions of these took 20 to 90 seconds; linear ones take milliseconds
      // (more under coverage instrumentation, hence the wide margin).
      expect(performance.now() - started).toBeLessThan(5000)
      for (const link of analysis.links) {
        expect(link.context.length).toBeLessThanOrEqual(CONTEXT_MAX_LENGTH)
      }
    })
  }
})
