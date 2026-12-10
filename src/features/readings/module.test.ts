import { afterEach, describe, expect, it } from 'vitest'
import { createModuleRegistry, installNavigation, type ModuleLocation, type Place } from '@/kernel'
import { pathKey } from '@/vault'
import { isCreating, setCreating } from './creating'
import { readingsModule, type ReadingsLocation } from './module'

// Leituras' addresses are the ones the app wrote before it became a module ('#/leituras',
// '#/leituras/<path of the reading's note>'): the shell decodes the segments below '/leituras' and
// encodes them back; this module reads and writes them.

function location(): ModuleLocation<ReadingsLocation> {
  const route = readingsModule.route
  if (route === undefined) throw new Error('Leituras has a route')
  return route.location as ModuleLocation<ReadingsLocation>
}

const parse = (path: readonly string[], query = '') => location().parse(path, query)
const format = (at: ReadingsLocation) => location().format(at)

describe('Leituras as a module', () => {
  it('keeps its id, its URL segment and its name', () => {
    expect(readingsModule.id).toBe('readings')
    expect(location().slug).toBe('leituras')
    expect(readingsModule.label).toBe('Leituras')
    expect(() => createModuleRegistry([readingsModule], { slugs: [], areas: [] })).not.toThrow()
  })

  it('writes the places it reads', () => {
    const places: ReadingsLocation[] = [
      { reading: null },
      { reading: 'reading/Redes de computadores.md' },
      { reading: 'notes/sub/Artigo (2).md' },
      { reading: 'notes/estudos/Árvore AVL.MD' },
    ]
    for (const place of places) expect(parse(format(place).path)).toEqual(place)
    expect(format({ reading: null })).toEqual({ path: [], query: '' })
    expect(format({ reading: 'reading/A b.md' })).toEqual({
      path: ['reading', 'A b.md'],
      query: '',
    })
  })

  it('reads a reading whose path came as one segment with its slashes encoded', () => {
    expect(parse(['reading/A b.md'])).toEqual({ reading: 'reading/A b.md' })
  })

  it('opens the queue itself for anything that is not a note of the vault', () => {
    // Only a note can be a reading.
    expect(parse(['reading', 'foto.png'])).toEqual({ reading: null })
    // '#/leituras/..%2F..%2Fx.md': out of the vault.
    expect(parse(['../../x.md'])).toEqual({ reading: null })
    expect(parse(['..', 'x.md'])).toEqual({ reading: null })
    expect(parse(['', 'x.md'])).toEqual({ reading: null })
    // What comes after '?' means nothing to the queue.
    expect(parse([], 'x=1')).toEqual({ reading: null })
    expect(format(parse(['reading', 'a.md'], 'x=1'))).toEqual({
      path: ['reading', 'a.md'],
      query: '',
    })
  })

  it('remembers a reading among the recent ones by the key a device already stored', () => {
    // The palette's recent list, kept on the device, has held `reading:<pathKey>` since v0.24.0.
    expect(location().recentKey?.({ reading: 'Reading/Árvore AVL.md' })).toBe(
      'reading:reading/árvore avl.md',
    )
    expect(location().recentKey?.({ reading: 'reading/Redes.md' })).toBe(
      `reading:${pathKey('reading/Redes.md')}`,
    )
    expect(location().recentKey?.({ reading: null })).toBeNull()
  })

  it('lets its guide start by itself on the queue, also when it opens at a reading', () => {
    expect(location().startsTour?.({ reading: null })).toBe(true)
    expect(location().startsTour?.({ reading: 'reading/Redes.md' })).toBe(true)
  })

  it('declares the palette’s two ways to the queue, as the app had them', () => {
    const commands = readingsModule.commands ?? []
    expect(
      commands.map(({ id, title, group, keywords, shortcut, area }) => ({
        id,
        title,
        group,
        keywords,
        shortcut,
        area,
      })),
    ).toEqual([
      {
        id: 'nav.readings',
        title: 'Abrir fila de leitura',
        group: 'navigation',
        keywords: ['leituras', 'leitura', 'fila', 'ler', 'artigos', 'vídeos', 'livros', 'reading'],
        shortcut: undefined,
        area: true,
      },
      {
        id: 'readings.new',
        title: 'Nova leitura',
        group: undefined,
        keywords: ['leitura', 'nova', 'criar', 'artigo', 'vídeo', 'livro', 'link', 'ler depois'],
        shortcut: undefined,
        area: true,
      },
    ])
  })
})

describe('Leituras’ commands', () => {
  const went: Place[] = []
  const undo = installNavigation({
    href: () => '#/',
    go: (place) => {
      went.push(place)
    },
    focused: () => null,
  })
  afterEach(() => {
    went.length = 0
    setCreating(false)
  })

  function run(id: string): void {
    const command = readingsModule.commands?.find((candidate) => candidate.id === id)
    if (command === undefined) throw new Error(`no command ${id}`)
    void command.run({ here: () => null })
  }

  it('go to the queue, and "Nova leitura" opens its form there', () => {
    run('nav.readings')
    expect(went).toEqual([{ name: 'module', module: 'readings' }])
    expect(isCreating()).toBe(false)

    run('readings.new')
    expect(went).toEqual([
      { name: 'module', module: 'readings' },
      { name: 'module', module: 'readings' },
    ])
    expect(isCreating()).toBe(true)
  })

  it('leave the navigation as it was', () => {
    undo()
    expect(() => {
      run('nav.readings')
    }).toThrow(/navigation/)
  })
})
