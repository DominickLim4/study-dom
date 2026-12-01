import { getSchema } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from './codec'
import { noteSchemaExtensions } from './extensions'
import { semanticKey } from './semantic'
import {
  bodyOf,
  loadCorpus,
  missingOccurrences,
  normalizeHtml,
  renderHtml,
} from './testing/roundtrip'

const corpus = Object.entries(loadCorpus()).sort(([a], [b]) => a.localeCompare(b))
const schema = getSchema(noteSchemaExtensions())
const roundTrip = (markdown: string) => serializeMarkdown(parseMarkdown(markdown))

describe('markdown corpus round trip', () => {
  it('has a corpus of 20 to 30 files', () => {
    expect(corpus.length).toBeGreaterThanOrEqual(20)
    expect(corpus.length).toBeLessThanOrEqual(30)
  })

  describe.each(corpus)('%s', (_name, file) => {
    const body = bodyOf(file)

    it('is stable: s(p(s(p(x)))) equals s(p(x))', () => {
      const once = roundTrip(body)
      expect(roundTrip(once)).toBe(once)
    })

    it('loses nothing: an independent parser renders x and s(p(x)) the same', () => {
      expect(normalizeHtml(renderHtml(roundTrip(body)))).toBe(normalizeHtml(renderHtml(body)))
    })

    it('keeps every passthrough syntax literally', () => {
      expect(missingOccurrences(body, roundTrip(body))).toEqual({})
    })

    it('reads back as the same document: p(s(p(x))) means what p(x) means', () => {
      const doc = parseMarkdown(body)
      expect(semanticKey(parseMarkdown(serializeMarkdown(doc)))).toBe(semanticKey(doc))
    })

    it('produces a document the editor schema accepts', () => {
      expect(() => {
        schema.nodeFromJSON(parseMarkdown(body)).check()
      }).not.toThrow()
    })
  })
})

describe('empty bodies', () => {
  it('serializes an empty body to an empty body', () => {
    expect(roundTrip('')).toBe('')
  })

  it('treats a frontmatter-only file as an empty body', () => {
    const file = loadCorpus()['26-so-frontmatter.md'] ?? ''
    expect(file.startsWith('---\n')).toBe(true)
    expect(bodyOf(file)).toBe('')
    expect(roundTrip(bodyOf(file))).toBe('')
  })

  it('gives the editor a valid document for an empty body', () => {
    expect(() => {
      schema.nodeFromJSON(parseMarkdown('')).check()
    }).not.toThrow()
  })

  it('treats a body made only of blank lines as empty', () => {
    expect(roundTrip('\n\n\n')).toBe('')
  })
})

describe('line endings', () => {
  it('ends a non-empty body with exactly one line break', () => {
    expect(roundTrip('texto')).toBe('texto\n')
    expect(roundTrip('texto\n\n\n')).toBe('texto\n')
  })
})
