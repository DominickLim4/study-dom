import { describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from './codec'
import { roundTripProblems } from './testing/check'
import { bodyOf, loadCorpus } from './testing/roundtrip'

// In a browser the Markdown library hands embedded HTML to the DOM parser and keeps only what the
// schema knows, while in Node it keeps it as text. The codec must not depend on that: it keeps
// HTML verbatim in both, so the editor (browser) writes what the tests (Node) verified.
describe('markdown codec in a real browser', () => {
  it('runs where the DOM parser exists', () => {
    expect(typeof window.DOMParser).toBe('function')
  })

  it.each(Object.entries(loadCorpus()).sort(([a], [b]) => a.localeCompare(b)))(
    '%s round-trips with every property',
    (_name, file) => {
      expect(roundTripProblems(bodyOf(file))).toEqual([])
    },
  )

  it('keeps inline and block HTML verbatim', () => {
    const body =
      'Tecla <kbd>K</kbd> e <span class="x">s</span>.\n\n<details>\n<summary>R</summary>\n\nTexto.\n\n</details>\n'
    expect(serializeMarkdown(parseMarkdown(body))).toBe(body)
  })
})
