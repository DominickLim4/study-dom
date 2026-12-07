import { Table } from '@tiptap/extension-table'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lexTopLevel } from './codec'
import { NoteTable, tableStart } from './nodes'
import { commentOpenerLookups } from './syntax'
import { blockPairs } from './testing/generators'
import { bodyOf, loadCorpus } from './testing/roundtrip'

// A note of 50,000 words (300 KB) took over a second to read, on opening and on every save: at
// every block, tokenizers looked through the whole rest of the text, for comment openers and for
// where a table may start. Counted here instead of timed, so the tests hold on a busy machine.

const CHUNK = [
  '## Seção',
  '',
  'Um parágrafo com algumas palavras, [[Nota]] e *ênfase*, para ocupar uma linha inteira.',
  'Uma segunda linha do mesmo parágrafo.',
  '',
  '- item um',
  '- item dois',
  '  > citação no item',
  '',
  '> uma citação',
  '> > aninhada',
  '',
  '| a | b |',
  '| --- | --- |',
  '| 1 | 2 |',
  '',
  '<div>bloco</div>',
  '',
  '',
].join('\n')

const CHUNKS = 400

const NOTES: [string, string][] = [
  ['without comments', CHUNK.repeat(CHUNKS)],
  ['with a comment block at the end', `${CHUNK.repeat(CHUNKS)}%%\ncomentário no fim\n%%\n`],
  ['with comment blocks all along', `${CHUNK}%%\ncomentário\n%%\n`.repeat(CHUNKS)],
]

describe('reading a long note', () => {
  beforeAll(() => {
    commentOpenerLookups.checkRest = true
  })

  afterAll(() => {
    commentOpenerLookups.checkRest = false
  })

  it.each(NOTES)(
    'looks comment openers up instead of scanning the rest of it, %s',
    (_name, note) => {
      commentOpenerLookups.scans = 0
      commentOpenerLookups.scannedLength = 0
      lexTopLevel(note)
      expect(commentOpenerLookups).toEqual({ scans: 0, scannedLength: 0, checkRest: true })
    },
  )

  it('tells where a table may start from two lines, not from the rest of the text', () => {
    expect(NoteTable.config.markdownTokenizer?.start).toBe(tableStart)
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
