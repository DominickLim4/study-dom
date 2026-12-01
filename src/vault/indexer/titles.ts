import type { VaultPath } from '@/platform/types'
import { foldText, tokenize } from './search'
import type { TextRange } from './types'

export interface TitleMatch {
  path: VaultPath
  title: string
  /** Higher is better. */
  score: number
  /** Where the query words matched in `title`. */
  highlights: TextRange[]
}

/** A folded copy of `text` and, for each of its characters, where it came from in `text`. */
function foldWithMap(text: string): { folded: string; origin: number[] } {
  let folded = ''
  const origin: number[] = []
  let index = 0
  for (const char of text) {
    const piece = foldText(char)
    for (let count = piece.length; count > 0; count--) origin.push(index)
    folded += piece
    index += char.length
  }
  origin.push(index)
  return { folded, origin }
}

function isWordStart(text: string, at: number): boolean {
  return at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1] ?? '')
}

/**
 * Ranks items by how well their title matches `query`, for a quick switcher: every query word
 * must appear in the title (ignoring case and accents); a title equal to the query, starting
 * with it, or with words starting with the query words ranks first, then shorter titles. Items
 * are typically `notes()`; folding happens per call, which costs well under a millisecond per
 * thousand titles.
 */
export function matchTitles(
  query: string,
  items: readonly { path: VaultPath; title: string }[],
  limit = 50,
): TitleMatch[] {
  const words = tokenize(query)
    .map(foldText)
    .filter((term) => term !== '')
  if (words.length === 0) return []
  const whole = foldText(query.trim())
  const matches: TitleMatch[] = []
  for (const item of items) {
    const { folded, origin } = foldWithMap(item.title)
    let score = 0
    const highlights: TextRange[] = []
    let matched = true
    for (const term of words) {
      let at = -1
      let best = -1
      for (let from = folded.indexOf(term); from !== -1; from = folded.indexOf(term, from + 1)) {
        if (best === -1) best = from
        if (isWordStart(folded, from)) {
          at = from
          break
        }
      }
      if (best === -1) {
        matched = false
        break
      }
      const position = at === -1 ? best : at
      score += at === -1 ? 1 : 3
      highlights.push({
        start: origin[position] ?? 0,
        end: origin[position + term.length] ?? item.title.length,
      })
    }
    if (!matched) continue
    if (folded === whole) score += 20
    else if (folded.startsWith(whole)) score += 10
    score += 1 / (1 + folded.length)
    highlights.sort((a, b) => a.start - b.start)
    matches.push({ path: item.path, title: item.title, score, highlights })
  }
  matches.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return matches.slice(0, Math.max(0, limit))
}
