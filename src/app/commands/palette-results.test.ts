import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SearchHit } from '@/vault'
import {
  createSearchRunner,
  highlightPieces,
  matchCommands,
  paletteSections,
  parseQuery,
  type PaletteInput,
} from './palette-results'
import type { Command } from './registry'

const command = (id: string, title: string, group: string, keywords?: string[]): Command => ({
  id,
  title,
  group,
  ...(keywords === undefined ? {} : { keywords }),
  run: () => undefined,
})

const commands = [
  command('nav.home', 'Ir para Início', 'Navegação', ['home']),
  command('nav.settings', 'Ir para Configurações', 'Navegação', ['preferencias']),
  command('notes.new', 'Nova nota', 'Notas', ['criar']),
  command('notes.daily', 'Nota de hoje', 'Notas', ['diaria']),
  command('theme', 'Alternar tema', 'Aparência', ['escuro']),
]

const notes = [
  { path: 'notes/Grafos.md', title: 'Grafos' },
  { path: 'notes/estruturas/Árvore AVL.md', title: 'Árvore AVL' },
  { path: 'notes/Busca em grafos.md', title: 'Busca em grafos' },
]

const headings = {
  recent: 'Recentes',
  titles: 'Notas',
  commands: 'Comandos',
  hits: 'No texto',
  create: 'Criar',
}

function hit(path: string, title: string): SearchHit {
  return { path, title, snippet: `… ${title} …`, score: 1, highlights: [], titleHighlights: [] }
}

function input(patch: Partial<PaletteInput>): PaletteInput {
  return { query: '', notes, recent: [], commands, hits: null, headings, ...patch }
}

function ids(sections: ReturnType<typeof paletteSections>) {
  return sections.map((section) => [section.id, section.items.map((item) => item.id)])
}

describe('paletteSections', () => {
  it('opens with the notes opened last, then the commands by group', () => {
    const sections = paletteSections(
      input({ recent: ['notes/Grafos.md', 'notes/apagada.md', 'notes/Busca em grafos.md'] }),
    )
    expect(ids(sections)).toEqual([
      ['recent', ['note:notes/Grafos.md', 'note:notes/Busca em grafos.md']],
      ['group:Navegação', ['command:nav.home', 'command:nav.settings']],
      ['group:Notas', ['command:notes.new', 'command:notes.daily']],
      ['group:Aparência', ['command:theme']],
    ])
  })

  it('starts on the first command when nothing was opened yet', () => {
    const [first] = paletteSections(input({}))
    expect(first?.items[0]?.id).toBe('command:nav.home')
  })

  it('lists matching titles first, then commands, then text hits, then the offer to create', () => {
    const sections = paletteSections(
      input({
        query: 'grafo',
        hits: [hit('notes/Grafos.md', 'Grafos'), hit('notes/Heaps.md', 'Heaps')],
      }),
    )
    expect(ids(sections)).toEqual([
      ['titles', ['note:notes/Grafos.md', 'note:notes/Busca em grafos.md']],
      // Already listed by title: the hit for Grafos is not repeated.
      ['hits', ['hit:notes/Heaps.md']],
      ['create', ['create']],
    ])
  })

  it('keeps the importance marker of a text hit, to show beside its title', () => {
    const marked = {
      ...hit('notes/Heaps.md', 'Heaps'),
      marker: { importance: 'alta', pinned: true },
    }
    const sections = paletteSections(input({ query: 'heap', hits: [marked as SearchHit] }))
    const item = sections.find((section) => section.id === 'hits')?.items[0]
    expect(item?.kind === 'hit' ? item.marker : null).toEqual({ importance: 'alta', pinned: true })
  })

  it('matches without accents and highlights where the title matched', () => {
    const [titles] = paletteSections(input({ query: 'arvore' }))
    const item = titles?.items[0]
    expect(item).toMatchObject({ kind: 'note', title: 'Árvore AVL' })
    expect(item?.kind === 'note' ? item.highlights : null).toEqual([{ start: 0, end: 6 }])
  })

  it('does not offer to create a note that already has that title', () => {
    const sections = paletteSections(input({ query: 'grafos', hits: [] }))
    expect(sections.map((section) => section.id)).toEqual(['titles'])
  })

  it('offers only to create when nothing matches, and nothing for an unusable title', () => {
    expect(ids(paletteSections(input({ query: 'heaps binários', hits: [] })))).toEqual([
      ['create', ['create']],
    ])
    expect(paletteSections(input({ query: '[[]]', hits: [] }))).toEqual([])
  })

  it('restricts to commands after >', () => {
    // A title starting with the query ranks first.
    expect(ids(paletteSections(input({ query: '> nota' })))).toEqual([
      ['group:Notas', ['command:notes.daily', 'command:notes.new']],
    ])
    expect(ids(paletteSections(input({ query: '>' }))).length).toBe(3)
    expect(parseQuery('  > tema ')).toEqual({ commandsOnly: true, text: 'tema' })
  })

  it('finds commands by keyword after those found by title', () => {
    expect(matchCommands('escuro', commands).map((found) => found.id)).toEqual(['theme'])
    expect(matchCommands('configura', commands).map((found) => found.id)).toEqual(['nav.settings'])
    expect(matchCommands('nova nota', commands).map((found) => found.id)).toEqual(['notes.new'])
  })
})

describe('highlightPieces', () => {
  it('marks ranges, merging overlaps and ignoring empty ones', () => {
    expect(
      highlightPieces('busca em largura', [
        { start: 9, end: 16 },
        { start: 0, end: 5 },
        { start: 3, end: 4 },
        { start: 7, end: 7 },
      ]),
    ).toEqual([
      { text: 'busca', marked: true },
      { text: ' em ', marked: false },
      { text: 'largura', marked: true },
    ])
    expect(highlightPieces('abc', [])).toEqual([{ text: 'abc', marked: false }])
  })
})

describe('createSearchRunner', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('waits for typing to pause and answers only the latest query', async () => {
    vi.useFakeTimers()
    const resolvers = new Map<string, (hits: SearchHit[]) => void>()
    const search = vi.fn(
      (query: string) =>
        new Promise<SearchHit[]>((resolve) => {
          resolvers.set(query, resolve)
        }),
    )
    const results: [string, string[] | null][] = []
    const runner = createSearchRunner({
      search,
      delayMs: 120,
      onResult: (query, hits) => results.push([query, hits?.map((one) => one.path) ?? null]),
    })

    runner.query('g')
    runner.query('gr')
    await vi.advanceTimersByTimeAsync(119)
    expect(search).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(search).toHaveBeenCalledTimes(1)
    expect(search).toHaveBeenLastCalledWith('gr')

    // A slow answer to 'gr' arrives after 'gra' was asked: it is dropped.
    runner.query('gra')
    await vi.advanceTimersByTimeAsync(120)
    resolvers.get('gra')?.([hit('b.md', 'b')])
    resolvers.get('gr')?.([hit('a.md', 'a')])
    await vi.runAllTimersAsync()

    expect(results).toEqual([['gra', ['b.md']]])
    runner.dispose()
  })

  it('answers at once with nothing for an empty query or a command query', () => {
    const results: [string, unknown][] = []
    const runner = createSearchRunner({
      search: () => Promise.resolve([]),
      delayMs: 100,
      onResult: (query, hits) => results.push([query, hits]),
    })
    runner.query('  ')
    runner.query('> tema')
    expect(results).toEqual([
      ['  ', []],
      ['> tema', []],
    ])
  })

  it('treats a failed search as no hits', async () => {
    const results: unknown[] = []
    const runner = createSearchRunner({
      search: () => Promise.reject(new Error('worker gone')),
      delayMs: 0,
      onResult: (_query, hits) => results.push(hits),
    })
    runner.query('x')
    await vi.waitFor(() => {
      expect(results).toEqual([[]])
    })
  })
})
