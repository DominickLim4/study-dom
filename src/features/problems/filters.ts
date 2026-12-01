import type { Difficulty, IndexedProblem, ProblemStatus } from '@/vault'

// The list's filters: by topic, by pattern, by difficulty and by status, combined (all must hold).
// Labels are compared without case, as the vault reads them (it keeps one of each, case aside).

export interface ProblemFilters {
  topic: string | null
  pattern: string | null
  /** 'none': problems without a difficulty. */
  difficulty: Difficulty | 'none' | null
  status: ProblemStatus | null
}

export const NO_FILTERS: ProblemFilters = {
  topic: null,
  pattern: null,
  difficulty: null,
  status: null,
}

export interface Facet {
  label: string
  count: number
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

function key(label: string): string {
  return label.toLocaleLowerCase('pt-BR')
}

function hasLabel(labels: readonly string[], wanted: string): boolean {
  const target = key(wanted)
  return labels.some((label) => key(label) === target)
}

export function hasFilters(filters: ProblemFilters): boolean {
  return (
    filters.topic !== null ||
    filters.pattern !== null ||
    filters.difficulty !== null ||
    filters.status !== null
  )
}

export function matchesFilters(problem: IndexedProblem, filters: ProblemFilters): boolean {
  if (filters.topic !== null && !hasLabel(problem.topics, filters.topic)) return false
  if (filters.pattern !== null && !hasLabel(problem.patterns, filters.pattern)) return false
  if (filters.difficulty !== null && (problem.difficulty ?? 'none') !== filters.difficulty) {
    return false
  }
  if (filters.status !== null && problem.status !== filters.status) return false
  return true
}

/** The problems every filter accepts, by title (then path). */
export function filterProblems(
  problems: readonly IndexedProblem[],
  filters: ProblemFilters,
): IndexedProblem[] {
  return problems
    .filter((problem) => matchesFilters(problem, filters))
    .sort((a, b) => collator.compare(a.title, b.title) || collator.compare(a.path, b.path))
}

function facet(lists: readonly (readonly string[])[]): Facet[] {
  const counts = new Map<string, Facet>()
  for (const labels of lists) {
    for (const label of labels) {
      const existing = counts.get(key(label))
      if (existing === undefined) counts.set(key(label), { label, count: 1 })
      else existing.count++
    }
  }
  return [...counts.values()].sort((a, b) => collator.compare(a.label, b.label))
}

/** Every topic and pattern in use, with how many problems have each, alphabetically. */
export function facets(problems: readonly IndexedProblem[]): {
  topics: Facet[]
  patterns: Facet[]
} {
  return {
    topics: facet(problems.map((problem) => problem.topics)),
    patterns: facet(problems.map((problem) => problem.patterns)),
  }
}

/**
 * Filters that still name something: a topic or pattern no problem has any more (renamed in a
 * problem.md) is dropped, so the list never stays empty for a choice that cannot be seen.
 */
export function reconcileFilters(
  filters: ProblemFilters,
  available: { topics: readonly Facet[]; patterns: readonly Facet[] },
): ProblemFilters {
  const keep = (value: string | null, facets: readonly Facet[]) =>
    value !== null && facets.some((facet) => key(facet.label) === key(value)) ? value : null
  const topic = keep(filters.topic, available.topics)
  const pattern = keep(filters.pattern, available.patterns)
  if (topic === filters.topic && pattern === filters.pattern) return filters
  return { ...filters, topic, pattern }
}
