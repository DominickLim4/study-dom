import type { ReviewItem, ReviewQueue } from '@/vault'

// "Misturar assuntos": the same queue, reordered so that items in a row come from different
// sources. Nothing is added to the queue or taken from it, the due items stay before the new ones,
// and the session still chooses among them as it always does (learning steps included); only the
// order inside each group changes. Pure and deterministic: the same queue gives the same order.

/** What a problem's source is made of: its patterns and topics, as the index lists them. */
export interface ProblemFacets {
  patterns: readonly string[]
  topics: readonly string[]
}

const fold = (text: string) => text.normalize('NFC').toLocaleLowerCase('pt-BR').trim()

/**
 * Where an item comes from, for mixing: a card's note (its first source), or a problem's first
 * pattern, else its first topic, else the problem itself. `facets` is by problem folder.
 */
export function sourceOf(item: ReviewItem, facets: ReadonlyMap<string, ProblemFacets>): string {
  if (item.problem !== undefined) {
    const found = facets.get(item.problem.dir)
    const pattern = found?.patterns.find((value) => fold(value) !== '')
    if (pattern !== undefined) return `pattern:${fold(pattern)}`
    const topic = found?.topics.find((value) => fold(value) !== '')
    if (topic !== undefined) return `topic:${fold(topic)}`
    return `problem:${item.problem.dir}`
  }
  const note = item.card?.sources[0]?.path
  return note === undefined ? `item:${item.key}` : `note:${fold(note)}`
}

/**
 * `items` reordered so that neighbours come from different sources whenever some order allows it,
 * starting away from `previous` (the source of what was shown just before). The rule, one step at
 * a time, over what is left:
 * 1. a source other than the last one that holds more than all the others together goes now, or
 *    it could not be spread any more;
 * 2. else the first item left (in the given order) whose source is not the last one;
 * 3. else the first item left.
 * Items of one source keep their order.
 */
export function interleaveBySource<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  previous: string | null,
): T[] {
  // Each source's items in order; Map keeps the sources in the order of their first item.
  const groups = new Map<string, { items: T[]; heads: number[] }>()
  items.forEach((item, index) => {
    const key = keyOf(item)
    const group = groups.get(key) ?? { items: [], heads: [] }
    group.items.push(item)
    group.heads.push(index)
    groups.set(key, group)
  })
  const result: T[] = []
  let last = previous
  let left = items.length
  while (left > 0) {
    const open = [...groups.entries()].filter(([, group]) => group.items.length > 0)
    const forced = open.find(
      ([key, group]) => key !== last && group.items.length > left - group.items.length,
    )
    const earliest = (candidates: typeof open) =>
      candidates.reduce<(typeof open)[number] | undefined>(
        (best, entry) =>
          best === undefined || (entry[1].heads[0] ?? 0) < (best[1].heads[0] ?? 0) ? entry : best,
        undefined,
      )
    const chosen = forced ?? earliest(open.filter(([key]) => key !== last)) ?? earliest(open)
    if (chosen === undefined) break
    const [key, group] = chosen
    const item = group.items.shift() as T
    group.heads.shift()
    result.push(item)
    last = key
    left--
  }
  return result
}

/**
 * The queue with its due items and its new cards each mixed by source (see interleaveBySource):
 * the due ones start away from `previous`, the new ones away from the last due one. Counts,
 * forecast and the rest are the queue's own.
 */
export function mixQueue(
  queue: ReviewQueue,
  facets: ReadonlyMap<string, ProblemFacets>,
  previous: string | null,
): ReviewQueue {
  const keyOf = (item: ReviewItem) => sourceOf(item, facets)
  const due = interleaveBySource(queue.due, keyOf, previous)
  const lastDue = due.at(-1)
  const fresh = interleaveBySource(
    queue.fresh,
    keyOf,
    lastDue === undefined ? previous : keyOf(lastDue),
  )
  return { ...queue, due, fresh }
}
