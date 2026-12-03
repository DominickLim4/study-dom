import type { VaultFS } from '@/platform/types'

// A small synthetic set of flashcard packs for tests and the development screens: two top
// categories, three packs, one of them with images (an SVG cover, an animated GIF, a PNG). Every
// text and image here is made up.

function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

/** A 1×1 PNG. */
export const PNG = bytesOf(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
)
/** A 1×1 GIF. */
export const GIF = bytesOf('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
/** A 1×1 WebP. */
export const WEBP = bytesOf('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==')
/** The first bytes of a JPEG (enough for the type check; not a whole image). */
export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
/** A small SVG cover. */
export const SVG = new TextEncoder().encode(
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160">' +
    '<rect width="120" height="160" rx="12" fill="#2f5d8a"/>' +
    '<circle cx="60" cy="70" r="28" fill="#f2c14e"/>' +
    '<rect x="24" y="118" width="72" height="10" rx="5" fill="#e8eef5"/></svg>\n',
)

export const SAMPLE_DECKS = {
  python: 'flashcards/Programação/Python/Flashcards de Python',
  javascript: 'flashcards/Programação/JavaScript/Fundamentos de JS',
  english: 'flashcards/Idiomas/Inglês/Verbos irregulares',
} as const

const card = (lines: Record<string, string>) =>
  `\`\`\`card\n${Object.entries(lines)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}\n`)
    .join('')}\`\`\`\n`

export const PYTHON_DECK = `---
type: deck
id: 01JF0000000000000000000PY1
title: "Flashcards de Python"
description: "O básico da linguagem, com figuras."
cover: media/capa.svg
color: blue
---
Cartões sobre Python para revisar no caminho.

${card({ id: 'c-py-lista', front: 'Como criar uma lista vazia?', back: '`[]` ou `list()`' })}
${card({ id: 'c-py-loop', front: 'O que este laço faz?', front_image: 'media/laco.gif', back: 'Repete enquanto a condição vale.' })}
${card({ id: 'c-py-saida', front: 'Qual é a saída de `print(2 ** 3)`?', back: '8', back_image: 'media/saida.png' })}
${card({ id: 'c-py-figura', front_image: 'media/capa.svg', back_image: 'media/saida.png' })}`

export const JAVASCRIPT_DECK = `---
type: deck
id: 01JF0000000000000000000JS1
title: "Fundamentos de JS"
color: yellow
---
${card({ id: 'c-js-const', front: 'O que `const` impede?', back: 'Reatribuir a variável.' })}
${card({ id: 'c-js-igual', front: 'Diferença entre `==` e `===`?', back: '`===` não converte tipos.' })}
${card({ id: 'c-js-map', front: 'O que `[1, 2].map(x => x * 2)` devolve?', back: '`[2, 4]`' })}`

export const ENGLISH_DECK = `---
type: deck
id: 01JF0000000000000000000EN1
title: "Verbos irregulares"
description: "Passado e particípio."
color: green
---
${card({ id: 'c-en-go', front: 'go', back: 'went · gone' })}
${card({ id: 'c-en-see', front: 'see', back: 'saw · seen' })}
${card({ id: 'c-en-take', front: 'take', back: 'took · taken' })}`

/** Writes the three sample packs (and the Python pack's images) into `fs`. */
export async function seedDeckSample(fs: VaultFS): Promise<void> {
  await fs.write(`${SAMPLE_DECKS.python}/deck.md`, PYTHON_DECK)
  await fs.write(`${SAMPLE_DECKS.python}/media/capa.svg`, SVG)
  await fs.write(`${SAMPLE_DECKS.python}/media/laco.gif`, GIF)
  await fs.write(`${SAMPLE_DECKS.python}/media/saida.png`, PNG)
  await fs.write(`${SAMPLE_DECKS.javascript}/deck.md`, JAVASCRIPT_DECK)
  await fs.write(`${SAMPLE_DECKS.english}/deck.md`, ENGLISH_DECK)
}
