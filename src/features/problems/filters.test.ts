import { describe, expect, it } from 'vitest'
import type { IndexedProblem } from '@/vault'
import { NO_FILTERS, facets, filterProblems, hasFilters, reconcileFilters } from './filters'

function problem(title: string, extra: Partial<IndexedProblem> = {}): IndexedProblem {
  return {
    path: `problems/${title}/problem.md`,
    dir: `problems/${title}`,
    title,
    topics: [],
    patterns: [],
    solutions: [],
    size: 1,
    mtime: 1,
    issues: [],
    status: 'untried',
    attempts: 0,
    ...extra,
  }
}

const list = [
  problem('Two Sum', {
    difficulty: 'easy',
    topics: ['Arrays', 'Hash'],
    patterns: ['Complemento'],
    status: 'solved',
  }),
  problem('Busca binária', {
    difficulty: 'easy',
    topics: ['arrays'],
    patterns: ['Dois ponteiros'],
  }),
  problem('LRU Cache', { difficulty: 'medium', topics: ['Hash'], status: 'attempted' }),
  problem('Árvore', {}),
]

const titles = (problems: IndexedProblem[]) => problems.map((item) => item.title)

describe('filterProblems', () => {
  it('lists everything by title without filters', () => {
    expect(titles(filterProblems(list, NO_FILTERS))).toEqual([
      'Árvore',
      'Busca binária',
      'LRU Cache',
      'Two Sum',
    ])
    expect(hasFilters(NO_FILTERS)).toBe(false)
  })

  it('matches topics and patterns without case', () => {
    expect(titles(filterProblems(list, { ...NO_FILTERS, topic: 'ARRAYS' }))).toEqual([
      'Busca binária',
      'Two Sum',
    ])
    expect(titles(filterProblems(list, { ...NO_FILTERS, pattern: 'dois ponteiros' }))).toEqual([
      'Busca binária',
    ])
  })

  it('combines filters', () => {
    const filters = { ...NO_FILTERS, topic: 'hash', difficulty: 'easy' as const }
    expect(hasFilters(filters)).toBe(true)
    expect(titles(filterProblems(list, filters))).toEqual(['Two Sum'])
    expect(titles(filterProblems(list, { ...filters, status: 'untried' }))).toEqual([])
  })

  it('finds problems without a difficulty and by status', () => {
    expect(titles(filterProblems(list, { ...NO_FILTERS, difficulty: 'none' }))).toEqual(['Árvore'])
    expect(titles(filterProblems(list, { ...NO_FILTERS, status: 'attempted' }))).toEqual([
      'LRU Cache',
    ])
  })
})

describe('facets', () => {
  it('counts labels once per spelling, alphabetically', () => {
    const { topics, patterns } = facets(list)
    expect(topics).toEqual([
      { label: 'Arrays', count: 2 },
      { label: 'Hash', count: 2 },
    ])
    expect(patterns.map((facet) => facet.label)).toEqual(['Complemento', 'Dois ponteiros'])
  })

  it('drops a chosen label that no problem has any more', () => {
    const available = facets(list)
    const kept = { ...NO_FILTERS, topic: 'hash' }
    expect(reconcileFilters(kept, available)).toBe(kept)
    expect(reconcileFilters({ ...NO_FILTERS, pattern: 'Gone' }, available)).toEqual(NO_FILTERS)
  })
})
