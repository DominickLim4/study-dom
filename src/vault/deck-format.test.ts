import { describe, expect, it } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import {
  DECK_LIMITS,
  affectsDecks,
  deckCategories,
  deckMediaType,
  hasDeckMediaSignature,
  isDeckPath,
  isInDecksDir,
  isMisplacedDeckPath,
  readDeckMedia,
  resolveDeckMedia,
} from './deck-format'
import { GIF, JPEG, PNG, SVG, WEBP } from './testing/deck-sample'

const PACK = 'flashcards/Programação/Python/Flashcards de Python'

describe('pack paths and categories', () => {
  it.each([
    ['flashcards/Programação/Python/Flashcards de Python/deck.md', true],
    ['flashcards/Solto/deck.md', true],
    ['Flashcards/A/DECK.md', true],
    ['flashcards/deck.md', false],
    ['flashcards/A/deck.md.bak', false],
    ['notes/A/deck.md', false],
    ['deck.md', false],
  ])('%s is a pack: %s', (path, expected) => {
    expect(isDeckPath(path)).toBe(expected)
  })

  it('reports a deck.md right in flashcards/ as misplaced, not as a pack', () => {
    expect(isMisplacedDeckPath('flashcards/deck.md')).toBe(true)
    expect(isMisplacedDeckPath('flashcards/A/deck.md')).toBe(false)
  })

  it.each([
    [PACK, ['Programação', 'Python']],
    ['flashcards/Solto', []],
    ['flashcards/日本語/かな/ひらがな', ['日本語', 'かな']],
    ['flashcards/A/B/C/D/Pacote', ['A', 'B', 'C', 'D']],
  ])('the categories of %s are the folders above it', (dir, categories) => {
    expect(deckCategories(dir)).toEqual(categories)
  })

  it('tells what is under flashcards/', () => {
    expect(isInDecksDir('flashcards')).toBe(true)
    expect(isInDecksDir('Flashcards/x')).toBe(true)
    expect(isInDecksDir('flashcardsx/y')).toBe(false)
    expect(affectsDecks(['notes/a.md'])).toBe(false)
    expect(affectsDecks(['notes/a.md', `${PACK}/deck.md`])).toBe(true)
    expect(affectsDecks([''])).toBe(true)
  })
})

describe('media paths (untrusted)', () => {
  it.each([
    'media/foto.png',
    'media/sub/pasta/foto.JPG',
    'Media/gato animado.gif',
    'media/ícone.svg',
    'media/capa.webp',
    'media/x.jpeg',
  ])('accepts %s inside the pack', (ref) => {
    const resolved = resolveDeckMedia(PACK, ref)
    expect(resolved).toEqual({ path: `${PACK}/${ref.normalize('NFC')}` })
  })

  it.each([
    ['', 'path'],
    ['foto.png', 'path'],
    ['media', 'path'],
    ['media/', 'path'],
    ['/media/foto.png', 'path'],
    ['../media/foto.png', 'path'],
    ['media/../deck.md', 'path'],
    ['media/../../Outro/media/x.png', 'path'],
    ['media/./foto.png', 'path'],
    ['media//foto.png', 'path'],
    ['./media/foto.png', 'path'],
    ['media\\..\\..\\x.png', 'path'],
    ['media/%2e%2e/x.png', 'path'],
    ['media%2F..%2Fx.png', 'path'],
    ['media/..%5cx.png', 'path'],
    ['C:/media/x.png', 'path'],
    ['https://example.com/x.png', 'path'],
    ['file:///etc/passwd', 'path'],
    ['media/x.png\n', 'path'],
    ['media/x\u0000.png', 'path'],
    ['media/CON.png', 'path'],
    ['media/x.png.', 'path'],
    ['outros/x.png', 'path'],
    ['media/' + 'a'.repeat(600) + '.png', 'path'],
    ['media/x.html', 'type'],
    ['media/x.svgz', 'type'],
    ['media/x.png.exe', 'type'],
    ['media/x', 'type'],
  ])('refuses %j (%s)', (ref, code) => {
    const resolved = resolveDeckMedia(PACK, ref)
    expect('problem' in resolved && resolved.problem.code).toBe(code)
  })

  it('refuses what is not text', () => {
    for (const ref of [null, undefined, 42, ['media/x.png'], { path: 'media/x.png' }]) {
      expect('problem' in resolveDeckMedia(PACK, ref)).toBe(true)
    }
  })
})

describe('image types by extension and first bytes', () => {
  it.each([
    ['a.png', PNG, true],
    ['a.PNG', PNG, true],
    ['a.jpg', JPEG, true],
    ['a.jpeg', JPEG, true],
    ['a.webp', WEBP, true],
    ['a.gif', GIF, true],
    ['a.svg', SVG, true],
    ['a.png', JPEG, false],
    ['a.jpg', PNG, false],
    ['a.gif', new TextEncoder().encode('GIF90a'), false],
    ['a.webp', new TextEncoder().encode('RIFF\0\0\0\0WAVE'), false],
    ['a.svg', new TextEncoder().encode('<html><svg></svg></html>'), false],
    ['a.svg', new TextEncoder().encode('<svgx/>'), false],
    ['a.svg', new TextEncoder().encode('<?xml version="1.0"?>'), false],
    ['a.svg', new TextEncoder().encode('<!-- open'), false],
    ['a.svg', new TextEncoder().encode('<!DOCTYPE svg'), false],
    ['a.svg', new Uint8Array([]), false],
    ['a.txt', PNG, false],
    ['a.png', new Uint8Array([0x89, 0x50]), false],
  ])('%s with these bytes is an image: %s', (name, bytes, expected) => {
    expect(hasDeckMediaSignature(name, bytes)).toBe(expected)
  })

  it('reads an SVG that starts with a declaration, comments and a doctype', () => {
    const text =
      '\uFEFF  <?xml version="1.0" encoding="UTF-8"?>\n<!-- feito à mão -->\n' +
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">\n<svg xmlns="http://www.w3.org/2000/svg"/>'
    expect(hasDeckMediaSignature('a.svg', new TextEncoder().encode(text))).toBe(true)
  })

  it('names the media type', () => {
    expect(deckMediaType('x.JPG')).toBe('image/jpeg')
    expect(deckMediaType('x.svg')).toBe('image/svg+xml')
    expect(deckMediaType('x.bmp')).toBeNull()
  })
})

describe('readDeckMedia', () => {
  it('reads an image that passes every check', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(`${PACK}/media/a.gif`, GIF)
    const read = await readDeckMedia(fs, PACK, 'media/a.gif')
    expect(read).toEqual({ file: { path: `${PACK}/media/a.gif`, bytes: GIF, type: 'image/gif' } })
  })

  it('gives a typed problem for each way an image can be wrong, never an exception', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(`${PACK}/media/falso.png`, new TextEncoder().encode('<script>x</script>'))
    await fs.write(`${PACK}/media/grande.png`, new Uint8Array(DECK_LIMITS.maxMediaBytes + 1))
    await fs.write('flashcards/Outro/media/x.png', PNG)
    const code = async (ref: string) => {
      const read = await readDeckMedia(fs, PACK, ref)
      return 'problem' in read ? read.problem.code : 'ok'
    }
    expect(await code('media/falso.png')).toBe('content')
    expect(await code('media/grande.png')).toBe('too-large')
    expect(await code('media/sumiu.png')).toBe('missing')
    expect(await code('../Outro/media/x.png')).toBe('path')
    expect(await code('media/x.exe')).toBe('type')
  })
})
