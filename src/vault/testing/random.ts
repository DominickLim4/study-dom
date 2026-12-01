/** A small seeded generator, so property-style tests are reproducible from their seed. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function pick<T>(random: () => number, items: readonly T[]): T {
  const item = items[Math.floor(random() * items.length)]
  if (item === undefined) throw new Error('pick from an empty list')
  return item
}

/** Concatenates `count` fragments drawn from `fragments`, with `count` drawn up to `maxCount`. */
export function compose(
  random: () => number,
  fragments: readonly string[],
  maxCount: number,
): string {
  const count = Math.floor(random() * (maxCount + 1))
  let text = ''
  for (let index = 0; index < count; index++) text += pick(random, fragments)
  return text
}
