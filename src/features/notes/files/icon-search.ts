// Searching the folder icons by the words a person types: each typed word must start one of the
// icon's words (its Portuguese words or the parts of its Lucide name), accents and case ignored.
// Icons whose matching word comes earlier among their words come first (an icon's first words
// say what it is); otherwise the catalog's order is kept.

function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function wordsOf(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '')
}

const cache = new WeakMap<object, string[]>()

function indexOf(icon: { name: string; words: string }): string[] {
  let words = cache.get(icon)
  if (words === undefined) {
    words = [...wordsOf(icon.words), ...wordsOf(icon.name)]
    cache.set(icon, words)
  }
  return words
}

/** The icons of `catalog` that match `query`, best first; all of them for an empty query. */
export function searchIcons<T extends { name: string; words: string }>(
  catalog: readonly T[],
  query: string,
): T[] {
  const typed = wordsOf(query)
  if (typed.length === 0) return [...catalog]
  const lead = typed[0] ?? ''
  const found: { icon: T; rank: number; at: number }[] = []
  catalog.forEach((icon, at) => {
    const words = indexOf(icon)
    if (!typed.every((part) => words.some((word) => word.startsWith(part)))) return
    found.push({ icon, rank: words.findIndex((word) => word.startsWith(lead)), at })
  })
  return found.sort((a, b) => a.rank - b.rank || a.at - b.at).map(({ icon }) => icon)
}
