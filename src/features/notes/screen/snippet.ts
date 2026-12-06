import { splitFrontmatter } from '@/vault'

// A short excerpt of a note to show under its title in the notes area: its first prose, as plain
// words. Light rules, enough for a glance; the search's own excerpts come from the index.

/** How much of a note's body (after its frontmatter) is read for its excerpt: the start is enough. */
export const SNIPPET_READ_LIMIT = 4000

const FENCE = /^\s*(```|~~~)/u

function plain(line: string): string {
  return (
    line
      // Embedded files and images go.
      .replace(/!\[\[[^\]]*\]\]/gu, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/gu, '')
      // [[Note|text]] and [[Note]] read as their text.
      .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/gu, '$2')
      .replace(/\[\[([^\]]*)\]\]/gu, '$1')
      // [text](url) reads as its text.
      .replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
      // Block marks: headings, quotes, list items, task boxes.
      .replace(/^\s{0,3}#{1,6}\s+/u, '')
      .replace(/^\s*(>\s*)+/u, '')
      .replace(/^\s*([-*+]|\d+[.)])\s+/u, '')
      .replace(/^\[[ xX]\]\s+/u, '')
      // Emphasis, code and highlight marks.
      .replace(/(\*\*|__|~~|==|`)/gu, '')
      .replace(/(^|\W)[*_](?=\S)|(?<=\S)[*_](?=\W|$)/gu, '$1')
      .trim()
  )
}

/**
 * The note's first words, at most about `max` characters, cut at a word with '…'. `text` is the
 * whole note: the frontmatter, however long, is told apart before the body is cut.
 */
export function noteSnippet(text: string, max = 160): string {
  const { body } = splitFrontmatter(text)
  const words: string[] = []
  let inFence = false
  let length = 0
  let first = true
  for (const line of body.slice(0, SNIPPET_READ_LIMIT).split(/\r?\n/u)) {
    if (FENCE.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    // The heading that opens a note repeats its title.
    if (first && /^\s{0,3}#\s/u.test(line)) {
      first = false
      continue
    }
    const clean = plain(line)
    if (clean === '') continue
    first = false
    words.push(clean)
    length += clean.length + 1
    if (length > max) break
  }
  const joined = words.join(' ').replace(/\s+/gu, ' ').trim()
  if (joined.length <= max) return joined
  const cut = joined.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/u, '')}…`
}
