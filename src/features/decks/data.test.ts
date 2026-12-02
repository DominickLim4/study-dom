import { describe, expect, it } from 'vitest'
import type { DeckCategory, DeckLibrary, IndexedDeck, IndexedDeckCard } from '@/vault'
import {
  allCategories,
  cardContent,
  categoryText,
  categoryTrail,
  findCategory,
  fold,
  isRoot,
  plainText,
  monogram,
  namesOf,
  packHue,
  categoriesBelow,
  packsBelow,
  parseCategoryPath,
  searchPacks,
} from './data'

const totals = { decks: 0, cards: 0, due: 0, fresh: 0 }

function category(path: string, decks: string[], children: DeckCategory[] = []): DeckCategory {
  return { name: path.split('/').pop() ?? '', path, decks, children, totals }
}

function deck(dir: string, title: string, extra: Partial<IndexedDeck> = {}): IndexedDeck {
  return {
    path: `${dir}/deck.md`,
    dir,
    folder: dir.split('/').pop() ?? '',
    categories: dir.split('/').slice(1, -1),
    title,
    cards: 0,
    broken: 0,
    due: 0,
    fresh: 0,
    mastered: 0,
    mastery: 0,
    mediaBytes: 0,
    size: 0,
    mtime: 0,
    issues: [],
    ...extra,
  }
}

const python = category('flashcards/Programação/Python', ['flashcards/Programação/Python/Básico'])
const programming = category('flashcards/Programação', [], [python])
const languages = category('flashcards/Idiomas', ['flashcards/Idiomas/Verbos'])
const root = category('flashcards', ['flashcards/Solto'], [languages, programming])

const library: DeckLibrary = {
  now: '2026-12-02T12:00:00.000Z',
  today: '2026-12-02',
  root,
  decks: [
    deck('flashcards/Programação/Python/Básico', 'Python básico'),
    deck('flashcards/Idiomas/Verbos', 'Verbos irregulares'),
    deck('flashcards/Solto', 'Ácidos e bases'),
  ],
  misplaced: [],
}

describe('the category tree', () => {
  it('finds a category and the trail down to it, compared as the vault compares paths', () => {
    expect(findCategory(root, 'flashcards')).toBe(root)
    expect(findCategory(root, 'flashcards/programação/python')).toBe(python)
    expect(findCategory(root, 'flashcards/Nada')).toBeNull()
    expect(categoryTrail(root, 'flashcards/Programação/Python').map((c) => c.name)).toEqual([
      'flashcards',
      'Programação',
      'Python',
    ])
    expect(categoryTrail(root, 'flashcards/Nada')).toEqual([root])
  })

  it('lists every category with its names', () => {
    expect(allCategories(root).map((entry) => categoryText(entry.names))).toEqual([
      'Idiomas',
      'Programação',
      'Programação / Python',
    ])
    expect(namesOf('flashcards/Programação/Python')).toEqual(['Programação', 'Python'])
    expect(isRoot('Flashcards')).toBe(true)
    expect(isRoot('flashcards/Idiomas')).toBe(false)
  })

  it('gives the packs of a category and below, by title, with their place below it', () => {
    expect(packsBelow(library, root).map((d) => d.title)).toEqual([
      'Ácidos e bases',
      'Python básico',
      'Verbos irregulares',
    ])
    expect(packsBelow(library, programming).map((d) => d.title)).toEqual(['Python básico'])
    const pack = library.decks[0]
    if (pack === undefined) throw new Error('no pack')
    expect(categoriesBelow(pack, 'flashcards/Programação')).toEqual(['Python'])
    expect(categoriesBelow(pack, 'flashcards')).toEqual(['Programação', 'Python'])
  })
})

describe('search and typed paths', () => {
  it('matches every word, without accents or case, in titles and categories', () => {
    expect(searchPacks(library.decks, 'acidos').map((d) => d.title)).toEqual(['Ácidos e bases'])
    expect(searchPacks(library.decks, 'programacao basico').map((d) => d.title)).toEqual([
      'Python básico',
    ])
    expect(searchPacks(library.decks, '   ')).toEqual([])
    expect(fold('  Ação ')).toBe('acao')
  })

  it('reads a category path typed with slashes or arrows', () => {
    expect(parseCategoryPath(' Programação /  Python  ')).toEqual(['Programação', 'Python'])
    expect(parseCategoryPath('A › B > C')).toEqual(['A', 'B', 'C'])
    expect(parseCategoryPath(' / ')).toEqual([])
  })
})

describe('a pack and its cards', () => {
  it('keeps its own color, or one picked from its id for good', () => {
    expect(packHue({ color: 'purple', dir: 'flashcards/A' })).toBe('purple')
    const picked = packHue({ id: '01JF0000000000000000000PY1', dir: 'flashcards/A' })
    expect(packHue({ id: '01JF0000000000000000000PY1', dir: 'flashcards/B' })).toBe(picked)
    expect(typeof packHue({ dir: 'flashcards/C' })).toBe('string')
  })

  it('has a monogram from its first letter or digit', () => {
    expect(monogram('  ácidos')).toBe('Á')
    expect(monogram('3D')).toBe('3')
    expect(monogram('!!')).toBe('·')
  })

  it('gives a card as written, for the writers to compare', () => {
    const card: IndexedDeckCard = {
      id: 'c-a',
      line: 0,
      front: 'F',
      back: '',
      backImage: { ref: 'media/a.png', path: 'flashcards/A/media/a.png' },
      memory: null,
      due: false,
      mastered: false,
      duplicate: false,
    }
    expect(cardContent(card)).toEqual({ front: 'F', back: '', backImage: 'media/a.png' })
    expect(
      cardContent({ ...card, frontImage: { ref: 'media/b.gif', path: null } }).frontImage,
    ).toBe('media/b.gif')
  })
})

describe('plain text of a side', () => {
  it('drops the marks of inline Markdown', () => {
    expect(plainText('O **heap** e o `heapq`, veja [[Heaps|a nota]] e [site](https://x.y)')).toBe(
      'O heap e o heapq, veja a nota e site',
    )
    expect(plainText('[[Grafos]]  _ok_')).toBe('Grafos ok')
    expect(plainText('Saída de `print(2 ** 3)`?')).toBe('Saída de print(2 ** 3)?')
  })
})
