import { describe, expect, it } from 'vitest'
import { describeFailures, roundTripProblems } from './testing/check'
import { blockPairs, inlineMatrix, randomDocuments } from './testing/generators'
import { normalizeHtml, renderHtml } from './testing/roundtrip'
import { parseMarkdown, serializeMarkdown } from './codec'

// Thousands of generated documents through the codec: up to 1.5 s here, several times that on
// the CI runners with coverage, so the default 5 s timeout is too close.
describe('generated round trips', { timeout: 30_000 }, () => {
  it('keeps every inline construct in every block context', () => {
    expect(describeFailures(inlineMatrix())).toEqual([])
  })

  it('keeps every pair of adjacent blocks, with and without a blank line between them', () => {
    expect(describeFailures(blockPairs())).toEqual([])
  })

  it('keeps random documents built from the same pieces', () => {
    const failures = [
      ...describeFailures(randomDocuments(600, 20261201)),
      ...describeFailures(randomDocuments(600, 7)),
      ...describeFailures(randomDocuments(600, 8)),
    ]
    // Only the known presentation difference below; anything else is a regression.
    expect(failures).toEqual([{ name: 'random #212 (seed 20261201)', problems: ['html'] }])
  })
})

describe('known differences from the reference parser', () => {
  // marked calls this list tight although a blank line separates two blocks inside the item;
  // CommonMark reads it as loose, and no text makes marked render it tight and read back the
  // same. Only the <p> wrapping differs; every character is kept.
  const input = '- item\n  | a | b |\n  | --- | --- |\n\n  para\n'

  it('writes a list item with a paragraph after a table as a loose list', () => {
    expect(serializeMarkdown(parseMarkdown(input))).toBe(
      '- item\n\n  | a   | b   |\n  | --- | --- |\n\n  para\n',
    )
    expect(roundTripProblems(input)).toEqual(['html'])
    const unwrap = (html: string) => normalizeHtml(html).replace(/<\/?p>/g, '')
    expect(unwrap(renderHtml(serializeMarkdown(parseMarkdown(input))))).toBe(
      unwrap(renderHtml(input)),
    )
  })
})
