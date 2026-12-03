// Motion choices made in script (the rest is in decks.css, under the motion set on <html>; see
// '@/ui/motion').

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
