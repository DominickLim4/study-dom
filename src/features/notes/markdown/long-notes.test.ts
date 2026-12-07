import { Table } from '@tiptap/extension-table'
import { describe, expect, it } from 'vitest'
import { lexTopLevel } from './codec'
import { tableStart } from './nodes'
import { blockPairs } from './testing/generators'
import { bodyOf, loadCorpus } from './testing/roundtrip'

// A note of 50,000 words (300 KB) took over a second to read, on opening and on every save:
// tokenizers looked through the whole rest of the text at every block. Reading must take time
// linear in the length of the note.

const CHUNK = [
  '## Seção',
  '',
  'Um parágrafo com algumas palavras, [[Nota]] e *ênfase*, para ocupar uma linha inteira.',
  'Uma segunda linha do mesmo parágrafo.',
  '',
  '- item um',
  '- item dois',
  '',
  '> uma citação',
  '',
  '| a | b |',
  '| --- | --- |',
  '| 1 | 2 |',
  '',
  '<div>bloco</div>',
  '',
  '',
].join('\n')

/** The fastest of a few readings, in ms (the first ones also warm the code up). */
function fastestRead(text: string): number {
  let best = Infinity
  for (let run = 0; run < 4; run++) {
    const start = performance.now()
    lexTopLevel(text)
    best = Math.min(best, performance.now() - start)
  }
  return best
}

describe('reading a long note', () => {
  // Reading 8 times the text takes about 8 times as long when the cost is linear; it took 28 to 34
  // times as long when every block looked through the rest. The bound leaves room for noise.
  it.each([
    ['without comments', (chunks: number) => CHUNK.repeat(chunks)],
    [
      'with a comment block at the end',
      (chunks: number) => `${CHUNK.repeat(chunks)}%%\ncomentário no fim\n%%\n`,
    ],
    [
      'with comment blocks all along',
      (chunks: number) => `${CHUNK}%%\ncomentário\n%%\n`.repeat(chunks),
    ],
  ])('takes time linear in its length, %s', { timeout: 60_000 }, (_name, note) => {
    const small = fastestRead(note(100))
    const large = fastestRead(note(800))
    expect(large / small).toBeLessThan(16)
  })
})

describe('where a table may start', () => {
  const library = Table.config.markdownTokenizer?.start
  const texts = [
    ...Object.values(loadCorpus()).map(bodyOf),
    ...blockPairs().map(({ markdown }) => markdown),
    '',
    'a',
    'a|b',
    'a|b\n',
    'a|b\n|-|',
    'a|b\n-|-\n',
    'a b\n|---|\nx',
    '| a |\n:--\n',
    '| a |\n| --- | --- |',
    '| a |\n|\t:-: |\nlinha',
  ]

  it('is told as the library tells it, from every line of every text', () => {
    if (typeof library !== 'function') throw new Error('the table tokenizer has no start function')
    const different: string[] = []
    for (const text of texts) {
      for (let at = 0; at <= text.length; at = text.indexOf('\n', at) + 1 || text.length + 1) {
        // marked asks from one character past where a block starts.
        for (const rest of [text.slice(at), text.slice(at + 1)]) {
          if (tableStart(rest) !== library(rest)) different.push(rest)
        }
      }
    }
    expect(different).toEqual([])
  })
})
