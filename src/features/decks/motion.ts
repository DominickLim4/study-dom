// Motion choices made in script (the rest is in decks.css, under prefers-reduced-motion).

const REDUCED = '(prefers-reduced-motion: reduce)'

/** True when the person asked the system for less motion. */
export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia(REDUCED).matches
}

let collectionEntered = false

/**
 * True only the first time the collection shows packs on this page: the staggered entrance plays
 * once, not on every return to the screen.
 */
export function takeCollectionEntrance(): boolean {
  if (collectionEntered) return false
  collectionEntered = true
  return true
}
