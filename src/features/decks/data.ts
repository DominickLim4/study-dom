import type { VaultPath } from '@/platform/types'
import {
  DECKS_DIR,
  DECK_COLORS,
  pathKey,
  type DeckCategory,
  type DeckColor,
  type DeckLibrary,
  type IndexedDeck,
  type IndexedDeckCard,
} from '@/vault'

// Plain helpers of the flashcard screens: finding a category in the library's tree, filtering
// packs by title, reading a category path typed by the person, and a pack's hue.

/** The category at `path` in the tree, or null when there is none. */
export function findCategory(root: DeckCategory, path: VaultPath): DeckCategory | null {
  const key = pathKey(path)
  if (pathKey(root.path) === key) return root
  for (const child of root.children) {
    const childKey = pathKey(child.path)
    if (childKey === key) return child
    if (key.startsWith(`${childKey}/`)) return findCategory(child, path)
  }
  return null
}

/** The categories from flashcards/ down to `path`, outermost first (flashcards/ itself first). */
export function categoryTrail(root: DeckCategory, path: VaultPath): DeckCategory[] {
  const trail: DeckCategory[] = [root]
  let at = root
  const key = pathKey(path)
  for (;;) {
    const next = at.children.find((child) => {
      const childKey = pathKey(child.path)
      return childKey === key || key.startsWith(`${childKey}/`)
    })
    if (next === undefined) return trail
    trail.push(next)
    at = next
  }
}

/** Every category below flashcards/, depth first, as the names from the top. */
export function allCategories(root: DeckCategory): { path: VaultPath; names: string[] }[] {
  const out: { path: VaultPath; names: string[] }[] = []
  const walk = (category: DeckCategory, names: string[]) => {
    for (const child of category.children) {
      const next = [...names, child.name]
      out.push({ path: child.path, names: next })
      walk(child, next)
    }
  }
  walk(root, [])
  return out
}

/**
 * The packs in `category` and every category below it, in the order of their titles: a level of
 * the collection shows everything it holds, and its categories narrow it down.
 */
export function packsBelow(library: DeckLibrary, category: DeckCategory): IndexedDeck[] {
  const prefix = `${pathKey(category.path)}/`
  return sortByTitle(library.decks.filter((deck) => pathKey(deck.dir).startsWith(prefix)))
}

/** The categories of a pack below `category` ('flashcards/A' and A/B/Pack → ['B']). */
export function categoriesBelow(deck: IndexedDeck, category: VaultPath): string[] {
  return deck.categories.slice(category.split('/').length - 1)
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

function sortByTitle(decks: IndexedDeck[]): IndexedDeck[] {
  return [...decks].sort((a, b) => collator.compare(a.title, b.title))
}

/** Folds case and accents, for matching what is typed against titles. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim()
}

/**
 * The packs whose title (or category path) holds every word of `query`, accents and case aside;
 * from the whole library, in the order of their titles.
 */
export function searchPacks(decks: readonly IndexedDeck[], query: string): IndexedDeck[] {
  const words = fold(query).split(/\s+/u).filter(Boolean)
  if (words.length === 0) return []
  return sortByTitle(
    decks.filter((deck) => {
      const haystack = fold(`${deck.title} ${deck.categories.join(' ')}`)
      return words.every((word) => haystack.includes(word))
    }),
  )
}

/** 'Programação / Python' → ['Programação', 'Python']; blank levels are dropped. */
export function parseCategoryPath(text: string): string[] {
  return text
    .split(/[/›>]/u)
    .map((part) => part.replace(/\s+/gu, ' ').trim())
    .filter((part) => part !== '')
}

/** ['Programação', 'Python'] → 'Programação / Python'. */
export function categoryText(names: readonly string[]): string {
  return names.join(' / ')
}

/** The category names of a category's path ('flashcards/A/B' → ['A', 'B']). */
export function namesOf(path: VaultPath): string[] {
  return path.split('/').slice(1)
}

/** The hue a pack is drawn in: its own `color`, or one picked from its id (or folder) for good. */
export function packHue(deck: Pick<IndexedDeck, 'color' | 'id' | 'dir'>): DeckColor {
  if (deck.color !== undefined) return deck.color
  const seed = deck.id ?? deck.dir
  let hash = 0
  for (const char of seed) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
  return DECK_COLORS[hash % DECK_COLORS.length] ?? 'teal'
}

/** The first letter or digit of a title, for the pack's monogram. */
export function monogram(title: string): string {
  const match = /[\p{L}\p{N}]/u.exec(title)
  return match === null ? '·' : match[0].toLocaleUpperCase('pt-BR')
}

/** The card as the writers expect it to be (`expect`): its sides and image paths as written. */
export function cardContent(card: IndexedDeckCard): {
  front: string
  back: string
  frontImage?: string
  backImage?: string
} {
  const content: { front: string; back: string; frontImage?: string; backImage?: string } = {
    front: card.front,
    back: card.back,
  }
  if (card.frontImage !== undefined) content.frontImage = card.frontImage.ref
  if (card.backImage !== undefined) content.backImage = card.backImage.ref
  return content
}

/** A path under flashcards/ is the library's root. */
export function isRoot(path: VaultPath): boolean {
  return pathKey(path) === DECKS_DIR
}

/** A side's inline Markdown as plain words, for an image's alt text and for announcements. */
export function plainText(markdown: string): string {
  // Code spans keep what they hold (`2 ** 3`); elsewhere the marks of emphasis go.
  return markdown
    .split(/(`[^`]*`)/u)
    .map((part) =>
      part.startsWith('`') && part.endsWith('`') && part.length > 1
        ? part.slice(1, -1)
        : part
            .replace(
              /\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/gu,
              (_, target: string, label?: string) => label ?? target,
            )
            .replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
            .replace(/[*_]+/gu, ''),
    )
    .join('')
    .replace(/\s+/gu, ' ')
    .trim()
}
