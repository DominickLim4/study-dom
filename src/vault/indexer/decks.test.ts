import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { VaultFS } from '@/platform/types'
import { moveDeck } from '@/vault/decks'
import { newReviewEvent, type ReviewRating } from '@/vault/log/events'
import { appendEvent } from '@/vault/log/log'
import { DECK_LIMITS } from '@/vault/deck-format'
import { PNG, SAMPLE_DECKS, seedDeckSample } from '@/vault/testing/deck-sample'
import { createIndex, whenIdle, type IndexOptions } from './core'
import { createMemoryIndexCache } from './memory-cache'
import type { DeckCategory, IndexCache, VaultIndexHandle } from './types'

const VAULT_ID = '01JE5Z1AXRQ2N4V6B8D0F2H4K6'
const DEVICE = 'mac-a1'
const NOW = '2026-12-02T15:00:00.000Z'
const ZONE = 'America/Sao_Paulo'
const fast: IndexOptions = {
  settleMs: 0,
  maxSettleMs: 0,
  saveDelayMs: 0,
  retryDelayMs: 5,
  progressIntervalMs: 0,
}

const open: VaultIndexHandle[] = []
afterEach(() => {
  for (const index of open.splice(0)) index.dispose()
})

async function start(fs: VaultFS, cache: IndexCache = createMemoryIndexCache()) {
  const index = createIndex(fs, VAULT_ID, cache, fast)
  open.push(index)
  await whenIdle(index)
  return index
}

let clock = Date.UTC(2026, 11, 1, 12, 0)
async function rate(fs: VaultFS, item: string, rating: ReviewRating, at?: number) {
  clock += 60_000
  await appendEvent(
    fs,
    DEVICE,
    newReviewEvent({ item, kind: 'card', rating }, DEVICE, new Date(at ?? clock)),
  )
}

function names(category: DeckCategory): unknown {
  return {
    name: category.name,
    decks: category.decks,
    totals: category.totals,
    children: category.children.map(names),
  }
}

describe('decks()', () => {
  it('lists the packs under their categories with their counts', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    await fs.write('flashcards/Vazia/.keep', '')
    await fs.write('notes/Solta.md', '```card\nid: c-nota\nfront: a\nback: b\n```\n')
    const index = await start(fs)
    const library = await index.decks(NOW, ZONE)
    expect(library.today).toBe('2026-12-02')
    expect(library.decks.map((deck) => [deck.title, deck.categories, deck.cards])).toEqual([
      ['Verbos irregulares', ['Idiomas', 'Inglês'], 3],
      ['Fundamentos de JS', ['Programação', 'JavaScript'], 3],
      ['Flashcards de Python', ['Programação', 'Python'], 4],
    ])
    expect(names(library.root)).toEqual({
      name: '',
      decks: [],
      totals: { decks: 3, cards: 10, due: 0, fresh: 10 },
      children: [
        {
          name: 'Idiomas',
          decks: [],
          totals: { decks: 1, cards: 3, due: 0, fresh: 3 },
          children: [
            {
              name: 'Inglês',
              decks: [SAMPLE_DECKS.english],
              totals: { decks: 1, cards: 3, due: 0, fresh: 3 },
              children: [],
            },
          ],
        },
        {
          name: 'Programação',
          decks: [],
          totals: { decks: 2, cards: 7, due: 0, fresh: 7 },
          children: [
            {
              name: 'JavaScript',
              decks: [SAMPLE_DECKS.javascript],
              totals: { decks: 1, cards: 3, due: 0, fresh: 3 },
              children: [],
            },
            {
              name: 'Python',
              decks: [SAMPLE_DECKS.python],
              totals: { decks: 1, cards: 4, due: 0, fresh: 4 },
              children: [],
            },
          ],
        },
        {
          name: 'Vazia',
          decks: [],
          totals: { decks: 0, cards: 0, due: 0, fresh: 0 },
          children: [],
        },
      ],
    })
    const python = library.decks.find((deck) => deck.dir === SAMPLE_DECKS.python)
    expect(python).toMatchObject({
      path: `${SAMPLE_DECKS.python}/deck.md`,
      folder: 'Flashcards de Python',
      id: '01JF0000000000000000000PY1',
      description: 'O básico da linguagem, com figuras.',
      color: 'blue',
      cover: { ref: 'media/capa.svg', path: `${SAMPLE_DECKS.python}/media/capa.svg` },
      broken: 0,
      mastered: 0,
      mastery: 0,
      issues: [],
    })
    expect(python?.cover?.problem).toBeUndefined()
    expect(python?.mediaBytes).toBeGreaterThan(0)
    expect(python?.lastStudiedAt).toBeUndefined()
  })

  it('counts due, new, mastered and the last study from the log', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    // c-en-go: good, then easy yesterday (learned, not due); c-en-see: again (due); c-en-take: new.
    await rate(fs, 'c-en-go', 3, Date.UTC(2026, 10, 25, 12))
    await rate(fs, 'c-en-go', 4, Date.UTC(2026, 11, 1, 12))
    await rate(fs, 'c-en-see', 1, Date.UTC(2026, 11, 2, 11))
    const index = await start(fs)
    const english = (await index.decks(NOW, ZONE)).decks.find(
      (deck) => deck.dir === SAMPLE_DECKS.english,
    )
    expect(english).toMatchObject({ cards: 3, due: 1, fresh: 1, mastered: 1 })
    expect(english?.mastery).toBeCloseTo(1 / 3)
    expect(english?.lastStudiedAt).toBe('2026-12-02T11:00:00.000Z')

    const detail = await index.deck(SAMPLE_DECKS.english, NOW, ZONE)
    const byId = new Map(detail?.cardList.map((card) => [card.id, card]))
    expect(byId.get('c-en-go')).toMatchObject({ due: false, mastered: true, lastRating: 4 })
    expect(byId.get('c-en-see')).toMatchObject({ due: true, mastered: false, lastRating: 1 })
    expect(byId.get('c-en-take')).toMatchObject({ due: false, mastered: false, memory: null })
    expect(byId.get('c-en-take')?.lastRating).toBeUndefined()
  })

  it('checks every image against the files and says what is wrong, card by card', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    await fs.write(
      'flashcards/Testes/Imagens/deck.md',
      [
        '---',
        'type: deck',
        'id: 01JF0000000000000000000IM1',
        'title: Imagens',
        'cover: ../../Programação/Python/Flashcards de Python/media/capa.svg',
        '---',
        '```card\nid: c-ok\nfront_image: media/ok.png\nback: b\n```',
        '```card\nid: c-sumiu\nfront_image: media/sumiu.png\nback: b\n```',
        '```card\nid: c-fora\nfront: a\nback_image: ../Outro/media/x.png\n```',
        '```card\nid: c-tipo\nfront: a\nback_image: media/x.html\n```',
        '```card\nid: c-grande\nfront_image: media/grande.gif\nback: b\n```',
        '```card\nid: c-sem-lado\nback: b\n```',
        '',
      ].join('\n'),
    )
    await fs.write('flashcards/Testes/Imagens/media/ok.png', PNG)
    await fs.write(
      'flashcards/Testes/Imagens/media/grande.gif',
      new Uint8Array(DECK_LIMITS.maxMediaBytes + 1),
    )
    const index = await start(fs)
    const deck = await index.deck('flashcards/Testes/Imagens', NOW, ZONE)
    expect(deck?.cover?.problem?.code).toBe('path')
    const problem = (id: string) => {
      const card = deck?.cardList.find((candidate) => candidate.id === id)
      return card?.frontImage?.problem?.code ?? card?.backImage?.problem?.code ?? 'ok'
    }
    expect(deck?.cardList.map((card) => card.id)).toEqual([
      'c-ok',
      'c-sumiu',
      'c-fora',
      'c-tipo',
      'c-grande',
    ])
    expect(['c-ok', 'c-sumiu', 'c-fora', 'c-tipo', 'c-grande'].map(problem)).toEqual([
      'ok',
      'missing',
      'path',
      'type',
      'too-large',
    ])
    expect(deck?.brokenCards).toEqual([{ line: 25, message: 'front: front is required' }])
    expect(deck?.broken).toBe(1)
    // A card with an image problem is still a card to review: it keeps its place in the queue.
    const queue = await index.reviewQueue(NOW, ZONE)
    expect(queue.fresh.map((item) => item.id)).toContain('c-sumiu')
    const okItem = queue.fresh.find((item) => item.id === 'c-ok')
    expect(okItem?.card?.frontImage).toEqual({
      ref: 'media/ok.png',
      path: 'flashcards/Testes/Imagens/media/ok.png',
    })
  })

  it('reports a pack inside another pack, a deck.md right in flashcards/, and an unknown pack', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    await fs.write(`${SAMPLE_DECKS.python}/Extra/deck.md`, '---\ntype: deck\ntitle: Extra\n---\n')
    await fs.write('flashcards/deck.md', '---\ntype: deck\n---\n')
    await fs.write(
      `${SAMPLE_DECKS.english}/media/muito.bin`,
      new Uint8Array(DECK_LIMITS.maxPackMediaBytes + 1),
    )
    const index = await start(fs)
    const library = await index.decks(NOW, ZONE)
    const extra = library.decks.find((deck) => deck.title === 'Extra')
    expect(extra?.categories).toEqual(['Programação', 'Python', 'Flashcards de Python'])
    expect(extra?.issues).toContainEqual({
      field: 'place',
      message: `inside the pack "${SAMPLE_DECKS.python}"`,
    })
    expect(extra?.issues.map((issue) => issue.field)).toContain('id')
    // Listed under the nearest category, Python.
    const python = library.root.children
      .find((category) => category.name === 'Programação')
      ?.children.find((category) => category.name === 'Python')
    expect([...(python?.decks ?? [])].sort()).toEqual([
      SAMPLE_DECKS.python,
      `${SAMPLE_DECKS.python}/Extra`,
    ])
    expect(library.misplaced).toEqual([
      {
        path: 'flashcards/deck.md',
        message: 'a deck.md right in flashcards/ is not a pack: move it into a folder of its own',
      },
    ])
    expect(
      library.decks
        .find((deck) => deck.dir === SAMPLE_DECKS.english)
        ?.issues.map((issue) => issue.field),
    ).toEqual(['media'])
    expect(await index.deck('flashcards/Nada', NOW, ZONE)).toBeNull()
    expect(await index.deck(SAMPLE_DECKS.english.toUpperCase(), NOW, ZONE)).not.toBeNull()
    await expect(index.decks('ontem', ZONE)).rejects.toBeInstanceOf(RangeError)
    await expect(index.deck(SAMPLE_DECKS.english, 'ontem')).rejects.toBeInstanceOf(RangeError)
  })
})

describe('pack cards in the review queue (K1)', () => {
  it('counts each card once, and a copied pack shares its cards and their history', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const index = await start(fs)
    const queue = await index.reviewQueue(NOW, ZONE)
    expect(queue.counts.unseen).toBe(10)
    expect(queue.duplicates).toEqual([])

    // A copied pack: same deck id, same card ids.
    const { text } = await fs.readText(`${SAMPLE_DECKS.english}/deck.md`)
    await fs.write('flashcards/Cópias/Verbos irregulares/deck.md', text)
    await rate(fs, 'c-en-go', 3)
    await whenIdle(index)
    const after = await index.reviewQueue(NOW, ZONE)
    expect(after.counts.unseen).toBe(9)
    expect(after.counts.doneToday).toBe(0)
    expect(after.duplicates.map((entry) => [entry.id, entry.sources.length])).toEqual([
      ['c-en-go', 2],
      ['c-en-see', 2],
      ['c-en-take', 2],
    ])
    const library = await index.decks(NOW, ZONE)
    const copies = library.decks.filter((deck) => deck.title === 'Verbos irregulares')
    expect(copies).toHaveLength(2)
    for (const copy of copies) {
      const detail = await index.deck(copy.dir, NOW, ZONE)
      const go = detail?.cardList.find((card) => card.id === 'c-en-go')
      expect(go).toMatchObject({ duplicate: true, lastRating: 3 })
      expect(go?.memory).not.toBeNull()
    }
  })

  it("names a pack's cards in the queue by the pack's title, or its folder when it has none", async () => {
    const fs = createMemoryVaultFS()
    await fs.write(
      'flashcards/Idiomas/verbos/deck.md',
      '---\ntype: deck\ntitle: Verbos irregulares\n---\n```card\nid: c-go\nfront: go\nback: went\n```\n',
    )
    await fs.write(
      'flashcards/Idiomas/Sem título/deck.md',
      '---\ntype: deck\n---\n```card\nid: c-see\nfront: see\nback: saw\n```\n',
    )
    await fs.write('notes/Verbos.md', '```card\nid: c-go\nfront: go\nback: went\n```\n')
    const index = await start(fs)
    const queue = await index.reviewQueue(NOW, ZONE)
    const titles = (id: string) =>
      queue.fresh.find((item) => item.id === id)?.card?.sources.map((source) => source.title)
    expect(titles('c-go')).toEqual(['Verbos irregulares', 'Verbos'])
    expect(titles('c-see')).toEqual(['Sem título'])
    expect(queue.duplicates[0]?.sources.map((source) => source.title)).toEqual([
      'Verbos irregulares',
      'Verbos',
    ])
  })

  it('keeps a card in its pack and in the queue once when a note has the same card', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    await fs.write('notes/Inglês.md', '```card\nid: c-en-go\nfront: go\nback: went\n```\n')
    const index = await start(fs)
    const queue = await index.reviewQueue(NOW, ZONE)
    expect(queue.counts.unseen).toBe(10)
    expect(queue.fresh.filter((item) => item.id === 'c-en-go')).toHaveLength(1)
    const detail = await index.deck(SAMPLE_DECKS.english, NOW, ZONE)
    expect(detail?.cardList.find((card) => card.id === 'c-en-go')?.duplicate).toBe(true)
  })

  it('keeps the review history when the pack moves to another category', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    await rate(fs, 'c-js-const', 3, Date.UTC(2026, 11, 1, 10))
    await rate(fs, 'c-js-igual', 1, Date.UTC(2026, 11, 1, 11))
    const index = await start(fs)
    const before = await index.deck(SAMPLE_DECKS.javascript, NOW, ZONE)
    const moved = await moveDeck(fs, SAMPLE_DECKS.javascript, { categories: ['Web'] })
    await whenIdle(index)
    expect(await index.deck(SAMPLE_DECKS.javascript, NOW, ZONE)).toBeNull()
    const after = await index.deck(moved.dir, NOW, ZONE)
    expect(after?.categories).toEqual(['Web'])
    expect(after?.id).toBe(before?.id)
    expect(after?.cardList.map((card) => [card.id, card.memory, card.lastRating])).toEqual(
      before?.cardList.map((card) => [card.id, card.memory, card.lastRating]),
    )
    expect(after?.lastStudiedAt).toBe('2026-12-01T11:00:00.000Z')
    const queue = await index.reviewQueue(NOW, ZONE)
    expect(queue.skipped).toEqual([])
    expect(queue.due.map((item) => item.id)).toEqual(['c-js-igual'])
  })

  it('reads the same packs back from the cache', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const cache = createMemoryIndexCache()
    const first = await start(fs, cache)
    const fresh = await first.decks(NOW, ZONE)
    first.dispose()
    const second = await start(fs, cache)
    expect(await second.decks(NOW, ZONE)).toEqual(fresh)
  })
})
