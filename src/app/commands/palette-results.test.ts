import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogEntry, SearchHit } from '@/vault'
import {
  createSearchRunner,
  highlightPieces,
  matchCommands,
  LIMITS,
  paletteSections,
  parseQuery,
  staleRecent,
  type PaletteInput,
} from './palette-results'
import type { Command } from '@/kernel'
import { startModules } from '@/app/modules'

// The app's modules, as it runs: a problem is remembered by Problemas' own key.
let stopModules: () => void = () => undefined
beforeEach(() => {
  stopModules = startModules()
})
afterEach(() => {
  stopModules()
})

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
  // Files of the catalog's entries are notes too; the palette lists them as their entries.
  { path: 'problems/two-sum/problem.md', title: 'problem' },
  { path: 'courses/grafos/01-intro.md', title: '01-intro' },
]

const catalog: CatalogEntry[] = [
  {
    kind: 'course',
    path: 'courses/grafos/course.md',
    dir: 'courses/grafos',
    title: 'Grafos do zero',
  },
  {
    kind: 'lesson',
    path: 'courses/grafos/01-intro.md',
    dir: 'courses/grafos',
    target: '01-intro',
    title: 'Introdução',
    context: 'Grafos do zero',
  },
  {
    kind: 'problem',
    path: 'problems/two-sum/problem.md',
    dir: 'problems/two-sum',
    title: 'Soma de dois',
  },
  { kind: 'deck', path: 'flashcards/Grafos/deck.md', dir: 'flashcards/Grafos', title: 'Grafos' },
  { kind: 'roadmap', path: 'tracks/backend.md', title: 'Backend' },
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
  return { query: '', notes, catalog, recent: [], commands, hits: null, headings, ...patch }
}

function ids(sections: ReturnType<typeof paletteSections>) {
  return sections.map((section) => [section.id, section.items.map((item) => item.id)])
}

describe('paletteSections', () => {
  it('opens with what was opened last, of any kind, then the commands by group', () => {
    const sections = paletteSections(
      input({
        recent: [
          'note:notes/grafos.md',
          'problem:problems/two-sum',
          // Gone from the vault: left out.
          'note:notes/apagada.md',
          'deck:flashcards/sumiu',
          'lesson:courses/grafos#01-intro',
          // The same lesson, once opened by its note's address: listed once, as the lesson.
          'note:courses/grafos/01-intro.md',
          'roadmap:tracks/backend.md',
          'note:notes/busca em grafos.md',
        ],
      }),
    )
    expect(ids(sections)).toEqual([
      [
        'recent',
        [
          'note:notes/Grafos.md',
          'entry:problems/two-sum/problem.md',
          'entry:courses/grafos/01-intro.md',
          'entry:tracks/backend.md',
          'note:notes/Busca em grafos.md',
        ],
      ],
      ['group:Navegação', ['command:nav.home', 'command:nav.settings']],
      ['group:Notas', ['command:notes.new', 'command:notes.daily']],
      ['group:Aparência', ['command:theme']],
    ])
  })

  it('lists at most LIMITS.recent of them', () => {
    const many = Array.from({ length: 12 }, (_, n) => ({
      path: `notes/n${String(n)}.md`,
      title: `n${String(n)}`,
    }))
    const [recent] = paletteSections(
      input({ notes: many, recent: many.map((note) => `note:${note.path}`) }),
    )
    expect(recent?.items).toHaveLength(LIMITS.recent)
    expect(LIMITS.recent).toBe(8)
  })

  it('lists no recent ones before the vault’s lists are read', () => {
    const [first] = paletteSections(
      input({ notes: [], catalog: [], recent: ['note:notes/grafos.md'] }),
    )
    expect(first?.id).toBe('group:Navegação')
  })

  it('finds problems, courses, lessons, packs and roadmaps by name, ranked with the notes', () => {
    const sections = paletteSections(input({ query: 'grafos', hits: [] }))
    // Equal scores go by kind and place: the pack called exactly that comes before the note.
    expect(ids(sections)).toEqual([
      [
        'titles',
        [
          'entry:flashcards/Grafos/deck.md',
          'note:notes/Grafos.md',
          'entry:courses/grafos/course.md',
          'note:notes/Busca em grafos.md',
        ],
      ],
    ])
    const entry = sections[0]?.items[0]
    expect(entry?.kind === 'entry' ? entry.entry.kind : null).toBe('deck')
    expect(entry?.kind === 'entry' ? entry.highlights : null).toEqual([{ start: 0, end: 6 }])
  })

  it('lists the file of an entry as the entry, never as a note', () => {
    expect(ids(paletteSections(input({ query: 'soma', hits: [] })))).toEqual([
      ['titles', ['entry:problems/two-sum/problem.md']],
      ['create', ['create']],
    ])
    // 'problem' is only the file's name: no note called that is offered.
    const sections = paletteSections(input({ query: 'problem', hits: [] }))
    expect(sections.map((section) => section.id)).toEqual(['create'])
  })

  it('opens a text hit in an entry’s file on the entry’s screen, and lists it once', () => {
    const sections = paletteSections(
      input({
        query: 'soma',
        hits: [hit('problems/two-sum/problem.md', 'problem'), hit('tracks/backend.md', 'backend')],
      }),
    )
    expect(ids(sections)).toEqual([
      ['titles', ['entry:problems/two-sum/problem.md']],
      ['hits', ['hit:tracks/backend.md']],
      ['create', ['create']],
    ])
    const found = sections[1]?.items[0]
    expect(found?.kind === 'hit' ? [found.title, found.entry?.kind] : null).toEqual([
      'Backend',
      'roadmap',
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
        catalog: [],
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

describe('staleRecent', () => {
  it('names the recent keys that stand for nothing in the vault any more', () => {
    expect(
      staleRecent(
        [
          'note:notes/grafos.md',
          'note:notes/apagada.md',
          'deck:flashcards/sumiu',
          'note:courses/grafos/01-intro.md',
          'lesson:courses/grafos#01-intro',
        ],
        notes,
        catalog,
      ),
    ).toEqual(['note:notes/apagada.md', 'deck:flashcards/sumiu'])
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
