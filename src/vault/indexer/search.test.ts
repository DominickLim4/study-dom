import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS, VaultPath } from '@/platform/types'
import { createIndex, whenIdle } from './core'
import { createMemoryIndexCache } from './memory-cache'
import { foldText, makeSnippet, SNIPPET_LENGTH } from './search'
import { matchTitles } from './titles'
import type { SearchHit, VaultIndexHandle } from './types'

const open: VaultIndexHandle[] = []
afterEach(() => {
  for (const index of open.splice(0)) index.dispose()
})

async function indexOf(contents: Record<VaultPath, string>): Promise<VaultIndexHandle> {
  const fs: VaultFS = createMemoryVaultFS()
  for (const [path, content] of Object.entries(contents)) await fs.write(path, content)
  const index = createIndex(fs, '01JE5Z1AXRQ2N4V6B8D0F2H4K6', createMemoryIndexCache(), {
    settleMs: 0,
    maxSettleMs: 0,
  })
  open.push(index)
  await whenIdle(index)
  return index
}

const paths = (hits: SearchHit[]) => hits.map((hit) => hit.path)

/** Every highlight covers exactly one word that folds to one of `words`. */
function expectHighlights(text: string, ranges: { start: number; end: number }[], words: string[]) {
  expect(ranges.length).toBeGreaterThan(0)
  for (const range of ranges) {
    expect(words.map(foldText)).toContain(foldText(text.slice(range.start, range.end)))
  }
}

describe('index: search', () => {
  it('finds words in title, headings, tags and body, ignoring case and accents', async () => {
    const index = await indexOf({
      'Revisão espaçada.md': 'Algoritmo SM-2 e FSRS.',
      'Grafos.md': '# Grafos\n\n## Busca em Largura\n\nTexto.',
      'Notas.md': '---\ntags: [heaps]\n---\nSem a palavra no corpo.',
      'Diário.md': 'Hoje revisei árvores AVL.',
    })

    expect(paths(await index.search('revisao'))).toEqual(['Revisão espaçada.md'])
    expect(paths(await index.search('REVISÃO espacada'))).toEqual(['Revisão espaçada.md'])
    expect(paths(await index.search('largura'))).toEqual(['Grafos.md'])
    expect(paths(await index.search('heaps'))).toEqual(['Notas.md'])
    expect(paths(await index.search('arvores'))).toEqual(['Diário.md'])
  })

  it('matches the beginning of a word while typing, and tolerates a typo in long words', async () => {
    const index = await indexOf({
      'Revisão espaçada.md': 'Algoritmo de agendamento.',
      'Diário.md': 'Hoje estudei árvores.',
    })

    expect(paths(await index.search('arv'))).toEqual(['Diário.md'])
    expect(paths(await index.search('revisão esp'))).toEqual(['Revisão espaçada.md'])
    expect(paths(await index.search('algoritmp'))).toEqual(['Revisão espaçada.md'])
  })

  it('ranks a title match above notes that only mention the word', async () => {
    const index = await indexOf({
      'Outra.md': 'heaps heaps heaps e mais heaps sobre heaps',
      'Heaps.md': 'Uma estrutura de dados.',
      'Terceira.md': 'Fala de heaps uma vez.',
    })

    const hits = await index.search('heaps')
    expect(paths(hits)[0]).toBe('Heaps.md')
    expect(hits[0]?.titleHighlights).toEqual([{ start: 0, end: 5 }])
    expect(hits).toHaveLength(3)
  })

  it('needs every word of the query', async () => {
    const index = await indexOf({
      'Grafos.md': 'Busca em largura e em profundidade.',
      'Filas.md': 'Busca binária.',
    })

    expect(paths(await index.search('busca largura'))).toEqual(['Grafos.md'])
    expect(await index.search('busca zebra')).toEqual([])
  })

  it('returns a plain-text snippet of the body around the match, with its position', async () => {
    const filler = 'Frase de enchimento sem nada de especial. '.repeat(6)
    const index = await indexOf({
      'Heaps.md': [
        '---',
        'id: 01JE5Z1AXRQ2N4V6B8D0F2H4K6',
        'tags: [estrutura]',
        '---',
        '# Título',
        '',
        `${filler}Uma **fila de prioridade** usa [[Heaps binários|heaps]] e \`sift-down\`. ${filler}`,
      ].join('\n'),
    })

    const [hit] = await index.search('prioridade')
    expect(hit).toBeDefined()
    if (hit === undefined) return
    expect(hit.snippet.startsWith('…')).toBe(true)
    expect(hit.snippet.endsWith('…')).toBe(true)
    expect(hit.snippet).toContain('Uma fila de prioridade usa heaps e sift-down.')
    expect(hit.snippet).not.toMatch(/\*\*|\[\[|`|---|id:/u)
    expect(hit.snippet.length).toBeLessThanOrEqual(SNIPPET_LENGTH + 2)
    expectHighlights(hit.snippet, hit.highlights, ['prioridade'])
  })

  it('searches the content of code blocks', async () => {
    const index = await indexOf({
      'Código.md': 'Exemplo:\n\n```ts\nconst filaPrioridade = new Heap()\n```\n',
    })

    const [hit] = await index.search('filaprioridade')
    expect(hit?.path).toBe('Código.md')
    expect(hit?.snippet).toBe('Exemplo: const filaPrioridade = new Heap()')
    expectHighlights(hit?.snippet ?? '', hit?.highlights ?? [], ['filaPrioridade'])
  })

  it('shows the start of the body when only the title matched', async () => {
    const index = await indexOf({ 'Grafos.md': 'Vértices e arestas.' })

    const [hit] = await index.search('grafos')
    expect(hit).toMatchObject({ snippet: 'Vértices e arestas.', highlights: [] })
  })

  it('returns nothing for an empty or wordless query, and respects the limit', async () => {
    const notes: Record<VaultPath, string> = {}
    for (let number = 0; number < 30; number++) notes[`n${String(number)}.md`] = 'palavra comum'
    const index = await indexOf(notes)

    expect(await index.search('')).toEqual([])
    expect(await index.search('   \n\t')).toEqual([])
    expect(await index.search('!!! ---')).toEqual([])
    expect(await index.search('comum', 5)).toHaveLength(5)
    expect(await index.search('comum')).toHaveLength(20)
    expect(await index.search('comum', 0)).toHaveLength(1)
  })
})

describe('makeSnippet', () => {
  it('cuts at spaces and marks both cuts', () => {
    const text = `${'a '.repeat(100)}alvo ${'b '.repeat(100)}`
    const { snippet, highlights } = makeSnippet(text, new Set(['alvo']))
    expect(snippet).toMatch(/^…a a .*alvo b .* b…$/u)
    expect(highlights).toHaveLength(1)
    expect(snippet.slice(highlights[0]?.start, highlights[0]?.end)).toBe('alvo')
  })

  it('returns short text whole', () => {
    expect(makeSnippet('curto', new Set(['curto']))).toEqual({
      snippet: 'curto',
      highlights: [{ start: 0, end: 5 }],
    })
    expect(makeSnippet('', new Set(['x']))).toEqual({ snippet: '', highlights: [] })
  })
})

describe('matchTitles', () => {
  const notes = [
    'Perfilado.md',
    'Filas de prioridade.md',
    'Heaps binários.md',
    'Heaps.md',
    'Árvores B.md',
    'Busca em profundidade.md',
    'Busca em largura.md',
  ].map((path) => ({ path, title: path.slice(0, -3) }))

  it('needs every word, ignoring case and accents, and points at the match', () => {
    expect(matchTitles('arvore', notes)).toEqual([
      {
        path: 'Árvores B.md',
        title: 'Árvores B',
        score: expect.any(Number) as unknown,
        highlights: [{ start: 0, end: 6 }],
      },
    ])
    expect(matchTitles('busca prof', notes).map((match) => match.path)).toEqual([
      'Busca em profundidade.md',
    ])
  })

  it('ranks an exact title, then a title starting with the query, then word starts', () => {
    expect(matchTitles('heaps', notes).map((match) => match.title)).toEqual([
      'Heaps',
      'Heaps binários',
    ])
    expect(matchTitles('fila', notes).map((match) => match.title)).toEqual([
      'Filas de prioridade',
      'Perfilado',
    ])
  })

  it('returns nothing for an empty query and respects the limit', () => {
    expect(matchTitles('  ', notes)).toEqual([])
    expect(matchTitles('e', notes, 2)).toHaveLength(2)
  })
})
