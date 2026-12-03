import { describe, expect, it } from 'vitest'
import type { VaultPath } from '@/platform/types'
import { createLinkResolver, type IndexedCourse, type IndexedProblem, type NoteMeta } from '@/vault'
import {
  candidateKey,
  isLinkHeading,
  linkFor,
  linkKey,
  linkTargetFor,
  searchCandidates,
  trackCandidates,
} from './picker'

function note(path: VaultPath): NoteMeta {
  const title = path.slice(path.lastIndexOf('/') + 1, -'.md'.length)
  return { path, title, mtime: 0, size: 0, tags: [], headings: [], links: [] }
}

const problem = (dir: string, title: string) =>
  ({ path: `${dir}/problem.md`, dir, title }) as unknown as IndexedProblem

const course = {
  path: 'courses/Grafos/course.md',
  dir: 'courses/Grafos',
  title: 'Grafos do zero',
  modules: ['Busca', ' ', 'Caminhos mínimos', 'busca'],
  lessons: [
    { path: 'courses/Grafos/01-intro.md', title: 'O que é um grafo' },
    { path: null, title: 'Pendente' },
  ],
} as unknown as IndexedCourse

const paths = [
  'notes/Heap.md',
  'notes/estudos/Heap.md',
  'notes/Busca binária.md',
  'tracks/Plano.md',
  'problems/Two Sum/problem.md',
  'courses/Grafos/course.md',
  'courses/Grafos/01-intro.md',
  'notes/Grafos.md',
]

const candidates = trackCandidates(
  paths.filter((path) => !path.includes('/problem.md') && !path.endsWith('course.md')).map(note),
  [problem('problems/Two Sum', 'Two Sum')],
  [course],
)

describe('track candidates', () => {
  it('lists courses, their modules, lessons, problems and notes once each, never tracks', () => {
    expect(candidates.map((item) => [item.kind, item.title])).toEqual([
      ['course', 'Grafos do zero'],
      // In the outline's order, a blank or repeated heading left out.
      ['module', 'Grafos do zero › Busca'],
      ['module', 'Grafos do zero › Caminhos mínimos'],
      ['lesson', 'O que é um grafo'],
      ['problem', 'Two Sum'],
      ['note', 'Busca binária'],
      ['note', 'Grafos'],
      ['note', 'Heap'],
      ['note', 'Heap'],
    ])
  })

  it('finds by title, accents and case ignored, then by text hits', () => {
    expect(searchCandidates(candidates, 'busca').map((item) => item.title)).toEqual([
      'Busca binária',
      'Grafos do zero › Busca',
    ])
    const hits = [{ path: 'notes/Heap.md' }] as unknown as Parameters<typeof searchCandidates>[2]
    expect(searchCandidates(candidates, 'grafo', hits).map(candidateKey)).toEqual([
      'notes/grafos.md',
      'courses/grafos/course.md',
      'courses/grafos/course.md#busca',
      'courses/grafos/course.md#caminhos mínimos',
      'courses/grafos/01-intro.md',
      'notes/heap.md',
    ])
  })

  it('finds a module by its name, and a text hit in course.md is the course', () => {
    expect(searchCandidates(candidates, 'caminhos').map((item) => item.title)).toEqual([
      'Grafos do zero › Caminhos mínimos',
    ])
    const hits = [{ path: 'courses/Grafos/course.md' }] as unknown as Parameters<
      typeof searchCandidates
    >[2]
    expect(searchCandidates(candidates, 'xyz', hits).map((item) => item.kind)).toEqual(['course'])
  })

  it('keys a link by its file and heading, case and spaces ignored', () => {
    expect(linkKey('Notes/A.md')).toBe(linkKey('notes/a.md'))
    expect(linkKey('notes/a.md', ' Duas  Palavras ')).toBe('notes/a.md#duas palavras')
    expect(linkKey('notes/a.md', 'x')).not.toBe(linkKey('notes/a.md'))
  })
})

describe('the link a track writes', () => {
  const resolver = createLinkResolver(paths)
  const resolve = (target: string) =>
    Promise.resolve(resolver.resolve(target, 'tracks/_.md')?.path ?? null)
  const find = (path: string) => {
    const found = candidates.find((item) => item.path === path)
    if (found === undefined) throw new Error(path)
    return found
  }

  it('uses the plain name when it leads to the item, else the path', async () => {
    expect(await linkTargetFor(find('notes/Busca binária.md'), candidates, resolve)).toBe(
      'Busca binária',
    )
    expect(await linkTargetFor(find('notes/Heap.md'), candidates, resolve)).toBe('Heap')
    expect(await linkTargetFor(find('notes/estudos/Heap.md'), candidates, resolve)).toBe(
      'notes/estudos/Heap',
    )
    expect(await linkTargetFor(find('courses/Grafos/01-intro.md'), candidates, resolve)).toBe(
      '01-intro',
    )
  })

  it('names a problem or course by its folder, or by its path when a note has that name', async () => {
    expect(await linkTargetFor(find('problems/Two Sum/problem.md'), candidates, resolve)).toBe(
      'Two Sum',
    )
    expect(await linkTargetFor(find('courses/Grafos/course.md'), candidates, resolve)).toBe(
      'courses/Grafos',
    )
  })

  it("writes a module as the course's link with its heading", async () => {
    const module = candidates.find((item) => item.kind === 'module')
    if (module === undefined) throw new Error('no module')
    expect(await linkFor(module, candidates, resolve)).toEqual({
      target: 'courses/Grafos',
      heading: 'Busca',
    })
    expect(await linkFor(find('notes/Heap.md'), candidates, resolve)).toEqual({ target: 'Heap' })
  })

  it('accepts a heading a link can hold', () => {
    expect(isLinkHeading('Funções')).toBe(true)
    for (const bad of ['', ' a', 'a ', 'a]]', 'a|b', 'a#b', 'a^b', 'a\nb', '[a']) {
      expect(isLinkHeading(bad)).toBe(false)
    }
  })
})
