import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { VaultFsError, type VaultFS } from '@/platform/types'
import { extractActivities } from './activities'
import { DECK_LIMITS } from './deck-format'
import {
  DeckInputError,
  addDeckCard,
  createDeck,
  moveDeck,
  readDeckFrontmatter,
  removeDeckCard,
  storeDeckImage,
  updateDeckCard,
  updateDeckInfo,
} from './decks'
import { splitFrontmatter } from './notes'
import { GIF, PNG, SAMPLE_DECKS, SVG, seedDeckSample } from './testing/deck-sample'

const NOW = new Date(Date.UTC(2026, 11, 2, 12, 0))
const DECK = `${SAMPLE_DECKS.python}/deck.md`

function cards(text: string) {
  return extractActivities(splitFrontmatter(text).body).flatMap((block) =>
    block.activity?.kind === 'card' ? [block.activity] : [],
  )
}

async function read(fs: VaultFS, path: string) {
  return (await fs.readText(path)).text
}

/** The text outside the card block with `id`: before and after it, as two strings. */
function around(text: string, id: string): [string, string] {
  const body = splitFrontmatter(text).body
  const offset = text.length - body.length
  const block = extractActivities(body).find((candidate) => candidate.id === id)
  if (block === undefined) throw new Error(`no block ${id}`)
  return [text.slice(0, offset + block.start), text.slice(offset + block.end)]
}

describe('readDeckFrontmatter', () => {
  it('reads every field', () => {
    const raw =
      '---\ntype: deck\nid: 01JF0000000000000000000PY1\ntitle: "  Python   básico "\n' +
      'description: Uma descrição.\ncover: media/capa.svg\ncolor: teal\n---\n'
    expect(readDeckFrontmatter(raw)).toEqual({
      id: '01JF0000000000000000000PY1',
      title: 'Python básico',
      description: 'Uma descrição.',
      cover: 'media/capa.svg',
      color: 'teal',
      issues: [],
    })
  })

  it('reports each field that is missing or wrong, and keeps the rest', () => {
    const facts = readDeckFrontmatter(
      `---\ntype: course\ntitle: [x]\ncolor: pink\ncover: 3\ndescription: {a: 1}\n---\n`,
    )
    expect(facts.issues.map((issue) => issue.field)).toEqual([
      'type',
      'id',
      'title',
      'description',
      'cover',
      'color',
    ])
    expect(readDeckFrontmatter(null).issues.map((issue) => issue.field)).toEqual([
      'type',
      'id',
      'title',
    ])
    expect(readDeckFrontmatter('---\n: [\n---\n').issues[0]?.field).toBe('frontmatter')
    expect(
      readDeckFrontmatter(
        `---\ndescription: ${'a'.repeat(3000)}\ncover: ${'m'.repeat(600)}\n---\n`,
      ).issues.map((issue) => issue.field),
    ).toEqual(['type', 'id', 'title', 'description', 'cover'])
  })
})

describe('createDeck', () => {
  it('creates the folder under its categories, its deck.md and an empty media folder', async () => {
    const fs = createMemoryVaultFS()
    const created = await createDeck(
      fs,
      {
        title: 'Flashcards de Python',
        categories: ['Programação', 'Python'],
        description: 'Linha "um"',
        color: 'blue',
      },
      NOW,
    )
    expect(created.dir).toBe('flashcards/Programação/Python/Flashcards de Python')
    expect(created.path).toBe(`${created.dir}/deck.md`)
    const text = await read(fs, created.path)
    expect(text).toBe(
      `---\ntype: deck\nid: ${created.id}\ntitle: "Flashcards de Python"\n` +
        'description: "Linha \\"um\\""\ncolor: blue\n---\n',
    )
    expect(readDeckFrontmatter(splitFrontmatter(text).frontmatterRaw).issues).toEqual([])
    expect(await fs.stat(`${created.dir}/media/.keep`)).not.toBeNull()
  })

  it('numbers the folder when the name is taken, and cleans names like any folder', async () => {
    const fs = createMemoryVaultFS()
    const first = await createDeck(fs, { title: 'C# básico', categories: ['C#'] }, NOW)
    const second = await createDeck(fs, { title: 'C# básico', categories: ['C#'] }, NOW)
    expect(first.dir).toBe('flashcards/C/C básico')
    expect(second.dir).toBe('flashcards/C/C básico 2')
    expect(first.id).not.toBe('')
    const loose = await createDeck(fs, { title: 'Sem categoria' }, NOW)
    expect(loose.dir).toBe('flashcards/Sem categoria')
  })

  it('refuses titles and categories it cannot hold, and a place inside a pack', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    await expect(createDeck(fs, { title: '???' }, NOW)).rejects.toBeInstanceOf(VaultFsError)
    await expect(createDeck(fs, { title: 'x', categories: ['///'] }, NOW)).rejects.toBeInstanceOf(
      VaultFsError,
    )
    await expect(createDeck(fs, { title: 'x'.repeat(201) }, NOW)).rejects.toBeInstanceOf(
      DeckInputError,
    )
    await expect(
      // @ts-expect-error: a color outside the theme's hues
      createDeck(fs, { title: 'x', color: 'pink' }, NOW),
    ).rejects.toMatchObject({ code: 'color' })
    await expect(
      createDeck(
        fs,
        { title: 'Dentro', categories: ['Programação', 'Python', 'Flashcards de Python'] },
        NOW,
      ),
    ).rejects.toMatchObject({ code: 'place' })
  })
})

describe('card edits touch only that card', () => {
  it('adds a card at the end, after a blank line, leaving the rest byte for byte', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const before = await read(fs, DECK)
    const result = await addDeckCard(fs, DECK, { front: 'Nova?', back: 'Sim.' }, NOW)
    expect(result.kind).toBe('saved')
    const after = await read(fs, DECK)
    expect(after.startsWith(before)).toBe(true)
    expect(after.slice(before.length)).toMatch(
      /^\n```card\nid: c-[0-9A-Z]{26}\nfront: Nova\?\nback: Sim\.\n```\n$/u,
    )
    const id = result.kind === 'saved' ? result.id : ''
    expect(cards(after).at(-1)).toEqual({ kind: 'card', id, front: 'Nova?', back: 'Sim.' })
  })

  it('adds the first card right after the frontmatter, and keeps CRLF files CRLF', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('flashcards/A/deck.md', '---\r\ntype: deck\r\n---\r\n')
    await addDeckCard(
      fs,
      'flashcards/A/deck.md',
      { front: '', back: 'b', frontImage: 'media/a.png' },
      NOW,
    )
    const text = await read(fs, 'flashcards/A/deck.md')
    expect(text).toMatch(
      /^---\r\ntype: deck\r\n---\r\n```card\r\nid: c-\w+\r\nback: b\r\nfront_image: media\/a\.png\r\n```\r\n$/u,
    )
    expect(cards(text)[0]).toMatchObject({ front: '', back: 'b', frontImage: 'media/a.png' })
  })

  it('refuses a card without a side, or with an image outside the media folder', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const before = await read(fs, DECK)
    await expect(addDeckCard(fs, DECK, { front: 'a', back: '' }, NOW)).rejects.toMatchObject({
      code: 'card',
    })
    await expect(
      addDeckCard(fs, DECK, { front: 'a', back: 'b', backImage: '../../x.png' }, NOW),
    ).rejects.toMatchObject({ code: 'card' })
    expect(await read(fs, DECK)).toBe(before)
  })

  it('changes only the lines of the changed keys', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const before = await read(fs, DECK)
    const [head, tail] = around(before, 'c-py-saida')
    const result = await updateDeckCard(
      fs,
      DECK,
      'c-py-saida',
      { back: 'Oito (8)', backImage: null, frontImage: 'media/laco.gif' },
      { front: 'Qual é a saída de `print(2 ** 3)`?', back: '8', backImage: 'media/saida.png' },
    )
    expect(result.kind).toBe('saved')
    const after = await read(fs, DECK)
    const [newHead, newTail] = around(after, 'c-py-saida')
    expect(newHead).toBe(head)
    expect(newTail).toBe(tail)
    expect(after.slice(head.length, after.length - tail.length)).toBe(
      '```card\nid: "c-py-saida"\nfront: "Qual é a saída de `print(2 ** 3)`?"\n' +
        'back: "Oito (8)"\nfront_image: "media/laco.gif"\n```\n',
    )
    expect(cards(after).find((card) => card.id === 'c-py-saida')).toEqual({
      kind: 'card',
      id: 'c-py-saida',
      front: 'Qual é a saída de `print(2 ** 3)`?',
      back: 'Oito (8)',
      frontImage: 'media/laco.gif',
    })
  })

  it('writes nothing when the card is not what the screen showed, or is gone', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const before = await read(fs, DECK)
    const stale = await updateDeckCard(
      fs,
      DECK,
      'c-py-lista',
      { back: 'x' },
      { front: 'Como criar uma lista vazia?', back: 'outra coisa' },
    )
    expect(stale).toEqual({
      kind: 'card-changed',
      current: { front: 'Como criar uma lista vazia?', back: '`[]` ou `list()`' },
    })
    expect(
      await updateDeckCard(fs, DECK, 'c-nenhum', { back: 'x' }, { front: 'a', back: 'b' }),
    ).toEqual({ kind: 'missing-card' })
    expect(
      await removeDeckCard(fs, DECK, 'c-py-lista', { front: 'outra', back: 'b' }),
    ).toMatchObject({ kind: 'card-changed' })
    expect(await read(fs, DECK)).toBe(before)
    expect(
      await updateDeckCard(fs, 'flashcards/Nada/deck.md', 'c', {}, { front: 'a', back: 'b' }),
    ).toEqual({ kind: 'missing-file' })
  })

  it('never writes over a change made between reading and writing', async () => {
    const base = createMemoryVaultFS()
    await seedDeckSample(base)
    let interfere = true
    // Another tab edits the body (outside the card) just before the first write lands.
    const fs: VaultFS = {
      ...base,
      list: (...args) => base.list(...args),
      stat: (...args) => base.stat(...args),
      readText: (...args) => base.readText(...args),
      readBytes: (...args) => base.readBytes(...args),
      rename: (...args) => base.rename(...args),
      remove: (...args) => base.remove(...args),
      watch: (...args) => base.watch(...args),
      write: async (path, data, opts) => {
        if (interfere) {
          interfere = false
          const { text } = await base.readText(path)
          await base.write(path, text.replace('para revisar', 'para estudar'))
        }
        return base.write(path, data, opts)
      },
    }
    const result = await updateDeckCard(
      fs,
      DECK,
      'c-py-lista',
      { back: '[]' },
      { front: 'Como criar uma lista vazia?', back: '`[]` ou `list()`' },
    )
    expect(result.kind).toBe('saved')
    const text = await read(base, DECK)
    expect(text).toContain('para estudar')
    expect(cards(text).find((card) => card.id === 'c-py-lista')?.back).toBe('[]')
  })

  it('rewrites a block it cannot edit line by line from its fields, and nothing around it', async () => {
    const fs = createMemoryVaultFS()
    const text =
      '---\ntype: deck\n---\nAntes.\n\n```card\nid: c-1\nfront: a\nback: |\n  linha 1\n  linha 2\n```\n\nDepois.\n'
    await fs.write('flashcards/A/deck.md', text)
    const [head, tail] = around(text, 'c-1')
    await updateDeckCard(
      fs,
      'flashcards/A/deck.md',
      'c-1',
      { back: 'curto' },
      { front: 'a', back: 'linha 1\nlinha 2\n' },
    )
    const after = await read(fs, 'flashcards/A/deck.md')
    expect(after).toBe(`${head}\`\`\`card\nid: c-1\nfront: a\nback: curto\n\`\`\`\n${tail}`)
  })

  it('keeps an indented block indented', async () => {
    const fs = createMemoryVaultFS()
    const text = 'Texto.\n\n  ```card\n  id: c-1\n  front: a\n  back: b\n  ```\n'
    await fs.write('flashcards/A/deck.md', text)
    await updateDeckCard(
      fs,
      'flashcards/A/deck.md',
      'c-1',
      { front: 'novo' },
      { front: 'a', back: 'b' },
    )
    expect(await read(fs, 'flashcards/A/deck.md')).toBe(
      'Texto.\n\n  ```card\n  id: c-1\n  front: novo\n  back: b\n  ```\n',
    )
  })

  it('keeps a value that would close the fence on one line, escaped', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const hostile = 'a\n```\n# título\n---'
    await updateDeckCard(
      fs,
      DECK,
      'c-py-lista',
      { back: hostile },
      { front: 'Como criar uma lista vazia?', back: '`[]` ou `list()`' },
    )
    const after = await read(fs, DECK)
    expect(cards(after).map((card) => card.id)).toEqual([
      'c-py-lista',
      'c-py-loop',
      'c-py-saida',
      'c-py-figura',
    ])
    expect(cards(after)[0]?.back).toBe(hostile)
  })

  it('removes the block and the blank line before it, and nothing else', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const before = await read(fs, DECK)
    const [head, tail] = around(before, 'c-py-loop')
    const result = await removeDeckCard(fs, DECK, 'c-py-loop', {
      front: 'O que este laço faz?',
      back: 'Repete enquanto a condição vale.',
      frontImage: 'media/laco.gif',
    })
    expect(result.kind).toBe('saved')
    expect(await read(fs, DECK)).toBe(head.slice(0, -1) + tail)
    expect(cards(await read(fs, DECK)).map((card) => card.id)).toEqual([
      'c-py-lista',
      'c-py-saida',
      'c-py-figura',
    ])
  })
})

describe('updateDeckInfo', () => {
  it('changes one frontmatter line per field, the body byte for byte', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const before = await read(fs, DECK)
    const result = await updateDeckInfo(fs, DECK, {
      title: 'Python: o "básico"',
      color: 'purple',
      description: null,
      cover: 'media/saida.png',
    })
    expect(result.kind).toBe('saved')
    const after = await read(fs, DECK)
    expect(splitFrontmatter(after).body).toBe(splitFrontmatter(before).body)
    expect(readDeckFrontmatter(splitFrontmatter(after).frontmatterRaw)).toMatchObject({
      title: 'Python: o "básico"',
      color: 'purple',
      cover: 'media/saida.png',
    })
    expect(readDeckFrontmatter(splitFrontmatter(after).frontmatterRaw).description).toBeUndefined()
  })

  it('refuses a cover outside the media folder and a frontmatter it cannot edit by line', async () => {
    const fs = createMemoryVaultFS()
    await fs.write('flashcards/A/deck.md', '---\n{type: deck, title: x}\n---\n')
    await expect(
      updateDeckInfo(fs, 'flashcards/A/deck.md', { cover: '../x.png' }),
    ).rejects.toMatchObject({ code: 'cover' })
    expect(await updateDeckInfo(fs, 'flashcards/A/deck.md', { title: 'y' })).toEqual({
      kind: 'refused',
      field: 'title',
    })
    expect(await updateDeckInfo(fs, 'flashcards/B/deck.md', { title: 'y' })).toEqual({
      kind: 'missing-file',
    })
  })
})

describe('storeDeckImage', () => {
  it('stores checked images under unique names in media/', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const dir = SAMPLE_DECKS.javascript
    const first = await storeDeckImage(fs, dir, PNG, 'Captura de tela.png')
    const second = await storeDeckImage(fs, dir, PNG, 'Captura de tela.png')
    const svg = await storeDeckImage(fs, dir, SVG, 'logo.svg')
    expect(first).toEqual({
      ref: 'media/Captura de tela.png',
      path: `${dir}/media/Captura de tela.png`,
    })
    expect(second.ref).toBe('media/Captura de tela 2.png')
    expect(svg.ref).toBe('media/logo.svg')
    expect((await fs.readBytes(first.path)).bytes).toEqual(PNG)
  })

  it('refuses a wrong type, a disguised file, a huge one, a full pack and a folder that is no pack', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const dir = SAMPLE_DECKS.english
    await expect(storeDeckImage(fs, dir, PNG, 'x.bmp')).rejects.toMatchObject({ code: 'type' })
    await expect(storeDeckImage(fs, dir, PNG, 'x.html')).rejects.toMatchObject({ code: 'type' })
    await expect(
      storeDeckImage(fs, dir, new TextEncoder().encode('<script>alert(1)</script>'), 'x.png'),
    ).rejects.toMatchObject({ code: 'content' })
    await expect(storeDeckImage(fs, dir, GIF, 'x.png')).rejects.toMatchObject({ code: 'content' })
    const big = new Uint8Array(DECK_LIMITS.maxMediaBytes + 1)
    big.set(PNG)
    await expect(storeDeckImage(fs, dir, big, 'x.png')).rejects.toMatchObject({
      code: 'too-large',
    })
    await fs.write(`${dir}/media/enorme.bin`, new Uint8Array(DECK_LIMITS.maxPackMediaBytes - 10))
    await expect(storeDeckImage(fs, dir, PNG, 'x.png')).rejects.toMatchObject({
      code: 'pack-full',
    })
    await expect(storeDeckImage(fs, 'flashcards/Idiomas', PNG, 'x.png')).rejects.toMatchObject({
      code: 'place',
    })
    await expect(storeDeckImage(fs, 'notes', PNG, 'x.png')).rejects.toMatchObject({
      code: 'place',
    })
  })
})

describe('moveDeck', () => {
  it('moves the folder to other categories; ids and cards stay as written', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    const before = await read(fs, `${SAMPLE_DECKS.javascript}/deck.md`)
    const moved = await moveDeck(fs, SAMPLE_DECKS.javascript, {
      categories: ['Web', 'Front-end'],
      folder: 'JS do zero',
    })
    expect(moved.dir).toBe('flashcards/Web/Front-end/JS do zero')
    expect(await read(fs, `${moved.dir}/deck.md`)).toBe(before)
    expect(await fs.stat(`${SAMPLE_DECKS.javascript}/deck.md`)).toBeNull()
  })

  it('refuses a place inside a pack, a taken name and a folder that is no pack', async () => {
    const fs = createMemoryVaultFS()
    await seedDeckSample(fs)
    await expect(
      moveDeck(fs, SAMPLE_DECKS.javascript, {
        categories: ['Programação', 'Python', 'Flashcards de Python'],
      }),
    ).rejects.toMatchObject({ code: 'place' })
    await expect(
      moveDeck(fs, SAMPLE_DECKS.python, {
        categories: ['Programação', 'Python', 'Flashcards de Python', 'x'],
      }),
    ).rejects.toMatchObject({ code: 'place' })
    await expect(
      moveDeck(fs, SAMPLE_DECKS.javascript, {
        categories: ['Programação', 'Python'],
        folder: 'Flashcards de Python',
      }),
    ).rejects.toMatchObject({ code: 'exists' })
    await expect(moveDeck(fs, 'flashcards/Idiomas', { categories: [] })).rejects.toMatchObject({
      code: 'place',
    })
  })
})
