import { describe, expect, it } from 'vitest'
import { MAX_ROADMAP_NODES, checkRoadmap, readRoadmap, serializeRoadmap } from './roadmap-format'
import { OUTLINE_EXAMPLE, parseRoadmapOutline, roadmapPrompt } from './roadmap-outline'

/** Each block as "title" with its depth, for short expectations. */
function shape(reply: string): string[] {
  const { roadmap } = parseRoadmapOutline(reply)
  const depth = new Map<string, number>()
  return roadmap.nodes.map((node) => {
    const level = node.parent === undefined ? 0 : (depth.get(node.parent) ?? 0) + 1
    depth.set(node.key, level)
    return `${'  '.repeat(level)}${node.title}`
  })
}

describe('roadmapPrompt', () => {
  it('asks for the outline the reader reads, with the person’s choices', () => {
    const prompt = roadmapPrompt({
      topic: ' Python ',
      level: 'iniciante',
      language: 'pt-BR',
      blocks: 99,
      depth: 2,
      knows: 'um pouco de JavaScript',
    })
    expect(prompt).toContain('Monte um roadmap de estudo sobre: Python.')
    expect(prompt).toContain('O que eu já sei: um pouco de JavaScript.')
    expect(prompt).toContain('Escreva 30 blocos principais')
    expect(prompt).toContain('Escreva em português.')
    expect(prompt).toContain('subtópicos, indentados')
    expect(prompt).toContain(OUTLINE_EXAMPLE)
    const short = roadmapPrompt({ topic: 'Go', level: 'x', language: 'en', blocks: 1, depth: 1 })
    expect(short).toContain('Escreva 2 blocos principais')
    expect(short).toContain('Não escreva subtópicos.')
    expect(short).toContain('O que eu já sei: não informado.')
    expect(short).toContain('Escreva em inglês.')
    expect(
      roadmapPrompt({ topic: 'Go', level: 'x', language: 'es', blocks: 5, depth: 1 }),
    ).toContain('Escreva em es.')
  })

  it('shows an example the reader takes in full', () => {
    const outline = parseRoadmapOutline(OUTLINE_EXAMPLE)
    expect(outline.problems).toEqual([])
    expect(outline.title).toBe('Git do zero')
    expect(outline.roadmap.description).toBe('Do primeiro commit ao trabalho em equipe.')
    expect(shape(OUTLINE_EXAMPLE)).toEqual([
      'Fundamentos',
      '  Instalação e configuração',
      '  Commits e o histórico',
      '    Mensagens de commit',
      '  Documentação oficial',
      'Branches',
      '  Criar e trocar de branch',
      '  Merge e conflitos',
      'Trabalho em equipe',
      '  Repositórios remotos',
      '  Pull requests',
    ])
    const [fundamentos, , , , docs] = outline.roadmap.nodes
    expect(fundamentos?.body).toBe('O que é controle de versão e como o Git guarda o histórico.')
    expect(docs?.resources).toEqual([
      { title: 'Pro Git', url: 'https://git-scm.com/book/pt-br/v2' },
    ])
    // A draft is a roadmap a file can hold.
    expect(checkRoadmap(outline.roadmap)).toEqual([])
    const text = serializeRoadmap(outline.roadmap)
    expect(readRoadmap(text).roadmap).toEqual(outline.roadmap)
  })
})

describe('parseRoadmapOutline', () => {
  it('takes the outline out of the chatter around a fenced block', () => {
    const reply = [
      'Claro! Aqui está um roadmap de Python para iniciantes:',
      '',
      '```roadmap',
      '# Python',
      '> Do primeiro script a programas organizados.',
      '- Fundamentos',
      '  > Sintaxe básica.',
      '  - Variáveis e tipos',
      '  - Controle de fluxo',
      '- Funções',
      '  - Parâmetros',
      '```',
      '',
      'Se quiser, posso detalhar cada etapa!',
    ].join('\n')
    const outline = parseRoadmapOutline(reply)
    expect(outline.title).toBe('Python')
    expect(outline.problems).toEqual([])
    expect(shape(reply)).toEqual([
      'Fundamentos',
      '  Variáveis e tipos',
      '  Controle de fluxo',
      'Funções',
      '  Parâmetros',
    ])
  })

  it('reads a reply in headings, bold, numbering and descriptions after a colon', () => {
    const reply = [
      'Ótima escolha! Segue o roadmap.',
      '',
      '# Roadmap de JavaScript',
      '',
      '## 1. Fundamentos da linguagem',
      '',
      '- **Variáveis e tipos**: let, const e os tipos primitivos.',
      '- **Funções** — declaração, arrow functions e escopo',
      '  - Closures',
      '- Documentação: [MDN](https://developer.mozilla.org/pt-BR/docs/Web/JavaScript)',
      '',
      '## 2. DOM e eventos',
      '1. Selecionar elementos',
      '2. Eventos e delegação',
      '',
      '### Etapa 3: Assíncrono',
      '* Promises',
      '* async/await',
      '',
      '---',
      '',
      'Espero que ajude! 🚀',
    ].join('\n')
    const outline = parseRoadmapOutline(reply)
    expect(outline.title).toBe('Roadmap de JavaScript')
    expect(shape(reply)).toEqual([
      'Fundamentos da linguagem',
      '  Variáveis e tipos',
      '  Funções',
      '    Closures',
      '  Documentação',
      'DOM e eventos',
      '  Selecionar elementos',
      '  Eventos e delegação',
      'Assíncrono',
      '  Promises',
      '  async/await',
    ])
    const nodes = outline.roadmap.nodes
    expect(nodes[1]?.body).toBe('let, const e os tipos primitivos.')
    expect(nodes[2]?.body).toBe('declaração, arrow functions e escopo')
    expect(nodes[4]?.resources).toEqual([
      { title: 'MDN', url: 'https://developer.mozilla.org/pt-BR/docs/Web/JavaScript' },
    ])
    expect(outline.problems.map((problem) => [problem.code, problem.text])).toEqual([
      ['ignored-line', 'Ótima escolha! Segue o roadmap.'],
      ['ignored-line', 'Espero que ajude! 🚀'],
    ])
  })

  it('reads lines in bold as blocks, numbered and lettered items, bare and bad addresses', () => {
    const reply = [
      '**Etapa 1: Base**',
      '   a) Lógica de programação https://pt.wikipedia.org/wiki/Lógica',
      '   b) [Algoritmos](javascript:alert(1))',
      '      i. Ordenação',
      '**Etapa 2: Estruturas**',
      '   1.1 Listas',
      '   1.2 Pilhas e filas',
      '      - https://docs.python.org/3/tutorial/datastructures.html',
    ].join('\n')
    const outline = parseRoadmapOutline(reply)
    expect(shape(reply)).toEqual([
      'Base',
      '  Lógica de programação',
      '  Algoritmos',
      '    Ordenação',
      'Estruturas',
      '  Listas',
      '  Pilhas e filas',
    ])
    expect(outline.roadmap.nodes[1]?.resources).toEqual([
      {
        title: 'https://pt.wikipedia.org/wiki/Lógica',
        url: 'https://pt.wikipedia.org/wiki/Lógica',
      },
    ])
    expect(outline.roadmap.nodes[2]?.resources).toEqual([])
    expect(outline.roadmap.nodes[6]?.resources).toEqual([
      {
        title: 'https://docs.python.org/3/tutorial/datastructures.html',
        url: 'https://docs.python.org/3/tutorial/datastructures.html',
      },
    ])
    expect(outline.problems.map((problem) => [problem.code, problem.line])).toEqual([
      ['bad-address', 3],
    ])
  })

  it('reads a tree drawing, its root as the title', () => {
    const reply = [
      'Aqui vai em formato de árvore:',
      '```text',
      'Rust',
      '├── Básico',
      '│   ├── Ownership',
      '│   └── Borrowing',
      '└── Concorrência',
      '    └── Threads',
      '```',
    ].join('\n')
    const outline = parseRoadmapOutline(reply)
    expect(outline.title).toBe('Rust')
    expect(shape(reply)).toEqual([
      'Básico',
      '  Ownership',
      '  Borrowing',
      'Concorrência',
      '  Threads',
    ])
  })

  it('turns a single item holding everything into the title', () => {
    const reply = [
      '- Docker',
      '  > Contêineres do zero.',
      '  - Imagens',
      '    - Dockerfile',
      '  - Contêineres',
      '  - Compose',
    ].join('\n')
    const outline = parseRoadmapOutline(reply)
    expect(outline.title).toBe('Docker')
    expect(outline.roadmap.description).toBe('Contêineres do zero.')
    expect(shape(reply)).toEqual(['Imagens', '  Dockerfile', 'Contêineres', 'Compose'])
    expect(outline.problems.map((problem) => problem.code)).toEqual(['root-as-title'])
  })

  it('keeps text under an item, repeated titles apart, and links of the vault as text', () => {
    const reply = [
      '```markdown',
      'Plano para revisar SQL',
      'em quatro partes.',
      '- [[Consultas|Consultas básicas]]',
      '  Comece por SELECT e WHERE.',
      '  - Exemplos',
      '- Junções',
      '  - Exemplos',
      '* [ ] Índices',
      'texto solto no fim',
      '```',
    ].join('\n')
    const outline = parseRoadmapOutline(reply)
    expect(outline.title).toBe('Plano para revisar SQL')
    expect(outline.roadmap.description).toBe('em quatro partes.')
    expect(outline.roadmap.nodes.map((node) => node.key)).toEqual([
      'consultas-basicas',
      'exemplos',
      'juncoes',
      'exemplos-2',
      'indices',
    ])
    expect(outline.roadmap.nodes[0]?.body).toBe('Comece por SELECT e WHERE.')
    expect(outline.problems.map((problem) => [problem.code, problem.line])).toEqual([
      ['ignored-line', 10],
    ])
  })

  it('picks the fenced block with the outline among several', () => {
    const reply = [
      '```bash',
      'pip install requests',
      '```',
      '```',
      '- Requisições',
      '- Respostas',
      '```',
    ].join('\n')
    expect(shape(reply)).toEqual(['Requisições', 'Respostas'])
  })

  it('says when there is no outline, and cuts one too large', () => {
    const none = parseRoadmapOutline('Desculpe, não posso ajudar com isso.')
    expect(none.roadmap.nodes).toEqual([])
    expect(none.problems.map((problem) => problem.code)).toEqual(['ignored-line', 'no-outline'])
    expect(parseRoadmapOutline('').problems.map((problem) => problem.code)).toEqual(['no-outline'])

    const big = Array.from({ length: MAX_ROADMAP_NODES + 5 }, (_, i) => `- Bloco ${String(i)}`)
    const cut = parseRoadmapOutline(big.join('\n'))
    expect(cut.roadmap.nodes).toHaveLength(MAX_ROADMAP_NODES)
    expect(cut.problems.map((problem) => problem.code)).toEqual(['too-many'])
  })

  it('reads CRLF, a byte order mark and tildes', () => {
    const reply = '\uFEFF~~~\r\n# T\r\n- A\r\n  - B\r\n~~~\r\n'
    expect(parseRoadmapOutline(reply).title).toBe('T')
    expect(shape(reply)).toEqual(['A', '  B'])
  })
})
