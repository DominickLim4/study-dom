import { describe, expect, it } from 'vitest'
import {
  MAX_ROADMAP_EDGES,
  MAX_ROADMAP_NODES,
  RoadmapInputError,
  checkRoadmap,
  isRoadmapKey,
  readRoadmap,
  roadmapEdges,
  sameRoadmap,
  serializeRoadmap,
  slugKey,
  type Roadmap,
  type RoadmapNode,
} from './roadmap-format'

const lines = (...text: string[]) => `${text.join('\n')}\n`

const PYTHON = lines(
  'Do primeiro script a programas organizados.',
  '',
  '## Fundamentos',
  '',
  'Variáveis, tipos e controle de fluxo.',
  '',
  '- [[Variáveis e tipos]] — ler primeiro',
  '- [Tutorial oficial](https://docs.python.org/3/tutorial/)',
  '- Controle de fluxo',
  '  Condicionais e laços.',
  '  - [[Condicionais|Se e senão]]',
  '  - Laços',
  '- Tipos básicos ^tipos',
  '',
  '## Funções',
  '',
  '- Parâmetros',
  '- Escopo',
  '',
  '```roadmap',
  'version 1',
  'node lacos x=300 y=10',
  'node tipos side=left x=-420 y=40',
  'edge tipos -> funcoes dotted',
  '```',
)

function node(patch: Partial<RoadmapNode> & Pick<RoadmapNode, 'key' | 'title'>): RoadmapNode {
  return { kind: 'main', body: '', links: [], resources: [], ...patch }
}

function roadmap(nodes: RoadmapNode[], patch: Partial<Roadmap> = {}): Roadmap {
  return { description: '', nodes, edges: [], extraLines: [], ...patch }
}

describe('readRoadmap', () => {
  it('reads blocks, topics, items, resources, keys, layout and extra edges', () => {
    const reading = readRoadmap(PYTHON)
    expect(reading.format).toBe('roadmap')
    expect(reading.editable).toBe(true)
    expect(reading.problems).toEqual([])
    expect(reading.roadmap).toEqual<Roadmap>({
      description: 'Do primeiro script a programas organizados.',
      nodes: [
        node({
          key: 'fundamentos',
          title: 'Fundamentos',
          body: 'Variáveis, tipos e controle de fluxo.',
          links: [{ target: 'Variáveis e tipos', note: 'ler primeiro' }],
          resources: [{ title: 'Tutorial oficial', url: 'https://docs.python.org/3/tutorial/' }],
        }),
        node({
          key: 'controle-de-fluxo',
          title: 'Controle de fluxo',
          kind: 'topic',
          parent: 'fundamentos',
          body: 'Condicionais e laços.',
          links: [{ target: 'Condicionais', alias: 'Se e senão' }],
        }),
        node({
          key: 'lacos',
          title: 'Laços',
          kind: 'topic',
          parent: 'controle-de-fluxo',
          position: { x: 300, y: 10 },
        }),
        node({
          key: 'tipos',
          title: 'Tipos básicos',
          kind: 'topic',
          parent: 'fundamentos',
          side: 'left',
          position: { x: -420, y: 40 },
        }),
        node({ key: 'funcoes', title: 'Funções' }),
        node({ key: 'parametros', title: 'Parâmetros', kind: 'topic', parent: 'funcoes' }),
        node({ key: 'escopo', title: 'Escopo', kind: 'topic', parent: 'funcoes' }),
      ],
      edges: [{ from: 'tipos', to: 'funcoes', style: 'dotted' }],
      extraLines: [],
    })
    expect(reading.entries).toEqual([
      { target: 'Variáveis e tipos', text: 'ler primeiro', line: 6, node: 'fundamentos' },
      {
        target: 'Condicionais',
        alias: 'Se e senão',
        text: '',
        line: 10,
        node: 'controle-de-fluxo',
      },
    ])
  })

  it('writes its own text back byte for byte', () => {
    const { roadmap: read } = readRoadmap(PYTHON)
    expect(serializeRoadmap(read)).toBe(PYTHON)
    expect(serializeRoadmap(read, PYTHON)).toBe(PYTHON)
  })

  it('keeps a hand-written file as it is when nothing changed, and rewrites it on a change', () => {
    const hand = lines(
      '* Notas soltas antes',
      '## Fundamentos ##',
      'texto',
      '* [[A]]',
      '+ Tópico',
      '    - sub',
      '1. [[B]]: depois',
      '',
      '~~~ roadmap',
      '# um comentário',
      'edge fundamentos -> tópico solid',
      '~~~',
    )
    const read = readRoadmap(hand)
    expect(serializeRoadmap(read.roadmap, hand)).toBe(hand)
    const changed = { ...read.roadmap, description: 'Outra descrição.' }
    const written = serializeRoadmap(changed, hand)
    expect(written).toBe(
      lines(
        'Outra descrição.',
        '',
        '## Fundamentos',
        '',
        'texto',
        '',
        '- [[A]]',
        '- [[B]] — depois',
        '- Tópico',
        '  - sub',
        '',
        '```roadmap',
        'version 1',
        '# um comentário',
        'edge fundamentos -> tópico solid',
        '```',
      ),
    )
    // The line that named a block that does not exist ("tópico" is not a key) stays as text.
    expect(read.problems.map((problem) => problem.code)).toEqual(['bad-line'])
    expect(read.roadmap.extraLines).toEqual(['# um comentário', 'edge fundamentos -> tópico solid'])
    expect(sameRoadmap(readRoadmap(written).roadmap, changed)).toBe(true)
  })

  it('is a fixed point: reading what it wrote gives the same roadmap and the same text', () => {
    const messy = lines(
      'Descrição com [[Link]] e uma lista:',
      '- um',
      '- dois',
      '',
      '## [[Grafos|Grafos e caminhos]] ^grafos',
      '- [ ] Busca em largura',
      '\t- [[BFS#Fila]] nota',
      '  texto solto do tópico',
      '',
      '  segundo parágrafo',
      '- [Wiki](https://pt.wikipedia.org/wiki/Grafo_(matemática)) — artigo',
      '- [Com espaço](<https://exemplo.org/a b>)',
      '- Dijkstra ^dij',
      '  ```py',
      '  ## não é bloco',
      '  - nem item',
      '  ```',
      '##',
      '- ',
      '## Grafos',
      '- Busca em largura',
      '',
      '```roadmap',
      'version 1',
      'node dij side=right',
      'node grafos-2 x=10 y=-20',
      'edge dij -> grafos-2 solid',
      'futuro qualquer coisa',
      '```',
    )
    const first = readRoadmap(messy)
    const text = serializeRoadmap(first.roadmap)
    const second = readRoadmap(text)
    expect(second.roadmap).toEqual(first.roadmap)
    expect(serializeRoadmap(second.roadmap)).toBe(text)
    expect(first.roadmap.nodes.map((item) => [item.key, item.title, item.parent])).toEqual([
      ['grafos', 'Grafos e caminhos', undefined],
      ['busca-em-largura', 'Busca em largura', 'grafos'],
      ['dij', 'Dijkstra', 'grafos'],
      ['bloco', '', undefined],
      ['bloco-2', '', 'bloco'],
      ['grafos-2', 'Grafos', undefined],
      ['busca-em-largura-2', 'Busca em largura', 'grafos-2'],
    ])
    expect(first.roadmap.nodes[0]?.links).toEqual([
      { target: 'Grafos', alias: 'Grafos e caminhos' },
    ])
    expect(first.roadmap.nodes[1]).toMatchObject({
      body: 'texto solto do tópico\n\nsegundo parágrafo',
      links: [{ target: 'BFS', heading: 'Fila', note: 'nota' }],
    })
    expect(first.roadmap.nodes[2]?.body).toBe('```py\n## não é bloco\n- nem item\n```')
    expect(first.roadmap.nodes[0]?.resources).toEqual([
      {
        title: 'Wiki',
        url: 'https://pt.wikipedia.org/wiki/Grafo_(matemática)',
        note: 'artigo',
      },
      { title: 'Com espaço', url: 'https://exemplo.org/a b' },
    ])
    expect(first.roadmap.description).toBe('Descrição com [[Link]] e uma lista:\n- um\n- dois')
    expect(first.problems.map((problem) => problem.code)).toEqual(['task-box', 'unknown-line'])
    expect(text).toContain('## Grafos e caminhos ^grafos')
    expect(text).toContain('  ## não é bloco')
  })

  it('reads CRLF and a byte order mark', () => {
    const crlf = `\uFEFF${PYTHON.replace(/\n/gu, '\r\n')}`
    const read = readRoadmap(crlf)
    expect(read.roadmap).toEqual(readRoadmap(PYTHON).roadmap)
    expect(serializeRoadmap(read.roadmap, crlf)).toBe(crlf)
  })

  it('reads an old track as a spine of its items, titles from the index when given', () => {
    const old = lines(
      'Uma trilha de grafos.',
      '',
      '## Semana 1',
      '- [[Grafos|O que é]] — ler antes',
      '  - [[BFS]]',
      '- texto sem link',
      '',
      '',
      '## Semana 2',
      '- [[problems/Dois/problem]]',
      '- [[BFS]]',
      '```',
      '## Dentro de código',
      '```',
    )
    const plain = readRoadmap(old)
    expect(plain.format).toBe('track')
    expect(plain.editable).toBe(true)
    expect(plain.roadmap.description).toBe(
      lines(
        'Uma trilha de grafos.',
        '',
        '### Semana 1',
        '- texto sem link',
        '',
        '### Semana 2',
        '```',
        '## Dentro de código',
        '```',
      ).trimEnd(),
    )
    expect(plain.roadmap.nodes.map((item) => [item.key, item.title, item.kind])).toEqual([
      ['o-que-e', 'O que é', 'main'],
      ['bfs', 'BFS', 'main'],
      ['problem', 'problem', 'main'],
      ['bfs-2', 'BFS', 'main'],
    ])
    expect(plain.roadmap.nodes[0]?.links).toEqual([
      { target: 'Grafos', alias: 'O que é', note: 'ler antes' },
    ])
    expect(plain.entries.map((entry) => [entry.target, entry.line, entry.node])).toEqual([
      ['Grafos', 3, 'o-que-e'],
      ['BFS', 4, 'bfs'],
      ['problems/Dois/problem', 9, 'problem'],
      ['BFS', 10, 'bfs-2'],
    ])
    const titled = readRoadmap(old, {
      titleOf: (link) => (link.target === 'problems/Dois/problem' ? 'Dois números' : undefined),
    })
    // Titles from the index; keys stay those of the items as written.
    expect(titled.roadmap.nodes.map((item) => [item.key, item.title])).toEqual([
      ['o-que-e', 'O que é'],
      ['bfs', 'BFS'],
      ['problem', 'Dois números'],
      ['bfs-2', 'BFS'],
    ])
    expect(roadmapEdges(titled.roadmap).map((edge) => `${edge.from}>${edge.to}`)).toEqual([
      'o-que-e>bfs',
      'bfs>problem',
      'problem>bfs-2',
    ])
  })

  it('converts an old track on the first change, keeping what its items say', () => {
    const old = lines(
      'Texto.',
      '',
      '- [[Grafos|O que é]] — ler antes',
      '- [[problems/Dois/problem]]',
    )
    const options = { titleOf: () => 'Dois números' }
    const read = readRoadmap(old, options)
    expect(serializeRoadmap(read.roadmap, old, options)).toBe(old)
    const edited = { ...read.roadmap, nodes: read.roadmap.nodes.slice(1) }
    const text = serializeRoadmap(edited, old, options)
    expect(text).toBe(
      lines(
        'Texto.',
        '',
        '## Dois números ^problem',
        '',
        '- [[problems/Dois/problem]]',
        '',
        '```roadmap',
        'version 1',
        '```',
      ),
    )
    const again = readRoadmap(text)
    expect(again.format).toBe('roadmap')
    expect(again.roadmap).toEqual(edited)
  })

  it('reads an empty body and a body without blocks', () => {
    expect(readRoadmap('').roadmap).toEqual(roadmap([]))
    expect(readRoadmap('').format).toBe('track')
    const empty = serializeRoadmap(roadmap([]))
    expect(empty).toBe(lines('```roadmap', 'version 1', '```'))
    expect(readRoadmap(empty).format).toBe('roadmap')
    expect(readRoadmap(empty).roadmap).toEqual(roadmap([]))
  })

  it('keeps every line of the roadmap block it cannot use, and reports it', () => {
    const body = lines(
      '## A',
      '- B',
      '```roadmap',
      'version x',
      'node a side=up',
      'node a x=1',
      'node a q=1',
      'node a x=1 x=2 y=3',
      'node zz x=1 y=2',
      'node a x=1 y=2',
      'node a side=left',
      'edge a b',
      'edge a a solid',
      'edge a -> zz solid',
      'edge a -> b solid',
      'edge a -> b dotted',
      'edge zz -> a solid',
      'outra',
      '```',
    )
    const read = readRoadmap(body)
    expect(read.roadmap.nodes[0]?.position).toEqual({ x: 1, y: 2 })
    expect(read.roadmap.nodes[0]?.side).toBeUndefined()
    expect(read.roadmap.edges).toEqual([{ from: 'a', to: 'b', style: 'solid' }])
    expect(read.problems.map((problem) => [problem.code, problem.line])).toEqual([
      ['bad-line', 3],
      ['bad-line', 4],
      ['bad-line', 5],
      ['bad-line', 6],
      ['bad-line', 7],
      ['missing-node', 8],
      ['duplicate-line', 10],
      ['bad-line', 11],
      ['bad-line', 12],
      ['missing-node', 13],
      ['duplicate-line', 15],
      ['missing-node', 16],
      ['unknown-line', 17],
    ])
    expect(read.roadmap.extraLines).toHaveLength(13)
    expect(read.editable).toBe(true)
    // Written back, every kept line is still there.
    const text = serializeRoadmap(read.roadmap)
    for (const line of read.roadmap.extraLines) expect(text).toContain(line)
  })

  it('opens a newer version, too many blocks or a hidden roadmap block read-only', () => {
    const newer = readRoadmap(lines('## A', '```roadmap', 'version 2', 'novo x', '```'))
    expect(newer.editable).toBe(false)
    expect(newer.problems.map((problem) => problem.code)).toEqual(['newer-version', 'unknown-line'])
    expect(newer.roadmap.nodes).toHaveLength(1)

    const many = Array.from({ length: MAX_ROADMAP_NODES + 2 }, (_, i) => `## B${String(i)}`)
    const big = readRoadmap(lines(...many, '```roadmap', '```'))
    expect(big.editable).toBe(false)
    expect(big.roadmap.nodes).toHaveLength(MAX_ROADMAP_NODES)
    expect(big.problems.map((problem) => problem.code)).toEqual(['too-many-nodes'])
    const topics = [
      '## A',
      ...Array.from({ length: MAX_ROADMAP_NODES }, (_, i) => `- t${String(i)}`),
    ]
    expect(readRoadmap(lines(...topics, '```roadmap', '```')).editable).toBe(false)

    const oldMany = Array.from({ length: MAX_ROADMAP_NODES + 1 }, (_, i) => `- [[n${String(i)}]]`)
    const oldBig = readRoadmap(lines(...oldMany))
    expect(oldBig.editable).toBe(false)
    expect(oldBig.roadmap.nodes).toHaveLength(MAX_ROADMAP_NODES)

    // A code block left open above the roadmap block: not taken for an old track.
    const hidden = readRoadmap(
      lines('## A', '```js', 'código', '## B', '```roadmap', 'version 1', '```'),
    )
    expect(hidden.format).toBe('roadmap')
    expect(hidden.editable).toBe(false)
    expect(hidden.problems.map((problem) => problem.code)).toEqual(['unclosed-code'])
    const unclosed = readRoadmap(lines('## A', '```js', 'código', '~~~roadmap', 'version 1'))
    expect(unclosed.problems.map((problem) => problem.code)).toEqual([
      'unclosed-code',
      'unclosed-block',
    ])
  })

  it('reads an unclosed roadmap block to the end, and closes it when written', () => {
    const read = readRoadmap(lines('## A', '```roadmap', 'version 1', 'node a x=1 y=1'))
    expect(read.editable).toBe(true)
    expect(read.problems.map((problem) => problem.code)).toEqual(['unclosed-block'])
    expect(read.roadmap.nodes[0]?.position).toEqual({ x: 1, y: 1 })
    expect(serializeRoadmap(read.roadmap)).toBe(
      lines('## A', '', '```roadmap', 'version 1', 'node a x=1 y=1', '```'),
    )
  })

  it('uses the last roadmap block; an earlier one is text', () => {
    const read = readRoadmap(
      lines(
        '## A',
        '',
        '```roadmap',
        'node a x=5 y=5',
        '```',
        '',
        '```roadmap',
        'version 1',
        '```',
      ),
    )
    expect(read.roadmap.nodes[0]?.position).toBeUndefined()
    expect(read.roadmap.nodes[0]?.body).toBe('```roadmap\nnode a x=5 y=5\n```')
  })

  it('gives the first of two equal keys to the first block, and a fresh one to the other', () => {
    const read = readRoadmap(lines('## A ^k', '## B ^k', '## k', '```roadmap', '```'))
    expect(read.roadmap.nodes.map((item) => item.key)).toEqual(['k', 'b', 'k-2'])
    expect(read.problems.map((problem) => [problem.code, problem.line])).toEqual([
      ['duplicate-key', 1],
    ])
  })
})

describe('serializeRoadmap', () => {
  it('writes keys out only when the title does not give them, so they never change', () => {
    const map = roadmap([
      node({ key: 'k1', title: 'Fundamentos' }),
      node({ key: 'fundamentos', title: 'Outro' }),
      node({ key: 'fundamentos-2', title: 'Fundamentos' }),
    ])
    const text = serializeRoadmap(map)
    expect(text).toBe(
      lines(
        '## Fundamentos ^k1',
        '',
        '## Outro ^fundamentos',
        '',
        '## Fundamentos',
        '',
        '```roadmap',
        'version 1',
        '```',
      ),
    )
    expect(readRoadmap(text).roadmap).toEqual(map)
  })

  it('escapes titles and text so that they read back as themselves', () => {
    const map = roadmap(
      [
        node({
          key: 'a',
          title: '[[Não é link]] ^x',
          body: '## não é bloco\n- não é tópico\n1. nem este',
        }),
        node({ key: 'b', title: 'C ##', kind: 'main', body: '```py\n- dentro do código\n```' }),
        node({
          key: 'c',
          title: '[ ] caixa',
          kind: 'topic',
          parent: 'b',
          body: '- lista\n  ## título',
        }),
        node({ key: 'd', title: 'barra \\* e \\ fim\\', kind: 'topic', parent: 'b' }),
        node({ key: 'e', title: '![[embed]] e `código`', kind: 'topic', parent: 'b' }),
        node({ key: 'f', title: '', kind: 'topic', parent: 'b', body: 'aberto\n```js\nx' }),
      ],
      { description: '## Não é bloco\n- lista na descrição' },
    )
    const text = serializeRoadmap(map)
    const read = readRoadmap(text)
    expect(
      read.roadmap.nodes.map((item) => [item.key, item.title, item.kind, item.parent]),
    ).toEqual(map.nodes.map((item) => [item.key, item.title, item.kind, item.parent]))
    expect(read.roadmap.description).toBe('\\## Não é bloco\n- lista na descrição')
    expect(read.roadmap.nodes[0]?.body).toBe('\\## não é bloco\n\\- não é tópico\n1\\. nem este')
    expect(read.roadmap.nodes[1]?.body).toBe('```py\n- dentro do código\n```')
    // Indented four columns in the file, it is not a heading: left as written.
    expect(read.roadmap.nodes[2]?.body).toBe('\\- lista\n  ## título')
    expect(read.roadmap.nodes[5]?.body).toBe('aberto\n```js\nx\n```')
    expect(serializeRoadmap(read.roadmap)).toBe(text)
  })

  it('writes items and resources before topics, layout and edges in the block', () => {
    const map = roadmap(
      [
        node({ key: 'a', title: 'A', position: { x: 0.4, y: -10.6 } }),
        node({ key: 't', title: 'T', kind: 'topic', parent: 'a', side: 'right' }),
        node({
          key: 'b',
          title: 'B',
          links: [{ target: 'Nota', heading: 'Seção', alias: 'apelido', note: 'uma  nota\nsó' }],
          resources: [{ title: 'Doc [1]', url: 'https://x.org/a)b' }],
        }),
      ],
      { edges: [{ from: 't', to: 'b', style: 'solid' }], extraLines: ['x ```` y'] },
    )
    expect(serializeRoadmap(map)).toBe(
      lines(
        '## A',
        '',
        '- T',
        '',
        '## B',
        '',
        '- [[Nota#Seção|apelido]] — uma nota só',
        '- [Doc \\[1\\]](<https://x.org/a)b>)',
        '',
        '`````roadmap',
        'version 1',
        'node a x=0 y=-11',
        'node t side=right',
        'edge t -> b solid',
        'x ```` y',
        '`````',
      ),
    )
  })

  it('refuses a roadmap a file cannot hold', () => {
    const bad = roadmap([
      node({ key: 'a b', title: 'x' }),
      node({ key: 'm', title: 'M', parent: 'x' }),
      node({ key: 'm', title: 'M2' }),
      node({ key: 't', title: 'T', kind: 'topic' }),
      node({ key: 'u', title: 'U', kind: 'topic', parent: 'v' }),
      node({ key: 'v', title: 'V', kind: 'topic', parent: 'u' }),
      node({ key: 'w', title: 'W', links: [{ target: 'a|b' }, { target: 'ok', alias: 'x]]y' }] }),
      node({
        key: 'r',
        title: 'R',
        resources: [
          { title: 'r', url: '' },
          { title: 's', url: '<x>' },
        ],
      }),
      node({ key: 'p', title: 'P', position: { x: Number.NaN, y: 0 } }),
    ])
    bad.edges = [
      { from: 'm', to: 'nada', style: 'solid' },
      { from: 'm', to: 'p', style: 'solid' },
      { from: 'm', to: 'p', style: 'wavy' as 'solid' },
    ]
    bad.extraLines = ['```', 'a\nb']
    const problems = checkRoadmap(bad)
    expect(problems).toEqual([
      '"a b" is not a key',
      'the key "m" is repeated',
      'the main block "m" has a parent',
      'the topic "t" is not under a main block',
      'the topic "u" is not under a main block',
      'the topic "v" is not under a main block',
      '"a|b" cannot be written as a link',
      '"ok" cannot be written as a link',
      '"" cannot be written as an address',
      '"<x>" cannot be written as an address',
      'the position of "p" is out of bounds',
      'the edge from "m" to "nada" does not join two blocks',
      'the edge from "m" to "p" is repeated',
      '"wavy" is not an edge style',
      '"```" cannot be a line of the roadmap block',
      '"a\nb" cannot be a line of the roadmap block',
    ])
    expect(() => serializeRoadmap(bad)).toThrow(RoadmapInputError)
    const huge = roadmap(
      Array.from({ length: MAX_ROADMAP_NODES + 1 }, (_, i) =>
        node({ key: `k${String(i)}`, title: 'x' }),
      ),
    )
    huge.edges = Array.from({ length: MAX_ROADMAP_EDGES + 1 }, () => ({
      from: 'k0',
      to: 'k1',
      style: 'solid' as const,
    }))
    expect(checkRoadmap(huge).slice(0, 2)).toEqual([
      `more than ${String(MAX_ROADMAP_NODES)} blocks`,
      `more than ${String(MAX_ROADMAP_EDGES)} edges`,
    ])
  })
})

describe('keys and edges', () => {
  it('makes keys from titles', () => {
    expect(slugKey('Árvores & Heaps: 2ª parte')).toBe('arvores-heaps-2a-parte')
    expect(slugKey('!!!')).toBe('bloco')
    expect(slugKey('x'.repeat(80))).toHaveLength(48)
    expect(isRoadmapKey('a-1')).toBe(true)
    expect(isRoadmapKey('-a')).toBe(false)
    expect(isRoadmapKey('a'.repeat(65))).toBe(false)
  })

  it('draws the spine, the topics and the extra edges, once each', () => {
    const map = roadmap(
      [
        node({ key: 'a', title: 'A' }),
        node({ key: 't', title: 'T', kind: 'topic', parent: 'a' }),
        node({ key: 'b', title: 'B' }),
        node({ key: 'c', title: 'C' }),
      ],
      {
        edges: [
          { from: 't', to: 'a', style: 'solid' },
          { from: 't', to: 'c', style: 'dotted' },
          { from: 'x', to: 'c', style: 'dotted' },
        ],
      },
    )
    expect(roadmapEdges(map)).toEqual([
      { from: 'a', to: 'b', style: 'solid', implied: true },
      { from: 'b', to: 'c', style: 'solid', implied: true },
      { from: 'a', to: 't', style: 'solid', implied: true },
      { from: 't', to: 'c', style: 'dotted', implied: false },
    ])
  })
})
