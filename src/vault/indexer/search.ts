import MiniSearch, { type Options, type SearchResult } from 'minisearch'
import type { VaultPath } from '@/platform/types'
import type { NoteRecord } from './record'
import type { SearchHit, TextRange } from './types'

export const DEFAULT_SEARCH_LIMIT = 20
export const MAX_SEARCH_LIMIT = 200
export const SNIPPET_LENGTH = 160
/** How much text a snippet keeps before the first match. */
const SNIPPET_LEAD = 40

const word = /[\p{L}\p{N}\p{M}]+/gu
const marks = /\p{M}+/gu

/** Case- and accent-insensitive form of a word: 'Revisão' and 'revisao' fold alike. */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(marks, '').toLowerCase()
}

/** Words of a text: runs of letters, digits and combining marks. */
export function tokenize(text: string): string[] {
  return text.match(word) ?? []
}

/** Ranges of the words of `text` whose folded form is in `terms`. */
export function matchingWords(text: string, terms: ReadonlySet<string>): TextRange[] {
  const ranges: TextRange[] = []
  for (const match of text.matchAll(word)) {
    if (terms.has(foldText(match[0]))) {
      ranges.push({ start: match.index, end: match.index + match[0].length })
    }
  }
  return ranges
}

function firstMatch(text: string, terms: ReadonlySet<string>): number {
  for (const match of text.matchAll(word)) {
    if (terms.has(foldText(match[0]))) return match.index
  }
  return -1
}

/**
 * An excerpt of `text` around the first word in `terms` (or its beginning), cut at spaces, with
 * line breaks as spaces and '…' where it was cut, plus the ranges of the matching words in it.
 */
export function makeSnippet(
  text: string,
  terms: ReadonlySet<string>,
): { snippet: string; highlights: TextRange[] } {
  const first = firstMatch(text, terms)
  let start = first <= SNIPPET_LEAD ? 0 : first - SNIPPET_LEAD
  if (start > 0) {
    const cut = text.slice(start, first).search(/\s/u)
    if (cut !== -1) start += cut + 1
  }
  let end = Math.min(text.length, start + SNIPPET_LENGTH)
  if (end < text.length) {
    const cut = text.lastIndexOf(' ', end)
    const lineCut = text.lastIndexOf('\n', end)
    const at = Math.max(cut, lineCut)
    if (at > Math.max(start, first)) end = at
  }
  const body = text.slice(start, end).replace(/\s+/gu, ' ').trim()
  const snippet = (start > 0 ? '…' : '') + body + (end < text.length ? '…' : '')
  return { snippet, highlights: matchingWords(snippet, terms) }
}

interface SearchDocument {
  id: VaultPath
  title: string
  headings: string
  tags: string
  text: string
}

function toDocument(
  path: VaultPath,
  title: string,
  record: NoteRecord | undefined,
): SearchDocument {
  return {
    id: path,
    title,
    headings: record?.headings.map((heading) => heading.text).join('\n') ?? '',
    tags: record?.tags.join(' ') ?? '',
    text: record?.text ?? '',
  }
}

export interface Searchable {
  title: string
  record: NoteRecord | undefined
}

/**
 * Full-text search over notes. A note is added and removed with the same title and record, so the
 * inverted index stays exact (no lazy discards whose stale terms would skew scores).
 */
export class NoteSearch {
  private readonly index: MiniSearch<SearchDocument>
  /** Removals that did not match what was indexed; always 0 unless something is wrong. */
  mismatches = 0
  private readonly options: Options<SearchDocument> = {
    fields: ['title', 'headings', 'tags', 'text'],
    tokenize,
    processTerm: (term) => {
      const folded = foldText(term)
      return folded === '' ? null : folded
    },
    searchOptions: {
      boost: { title: 4, headings: 2, tags: 2 },
      prefix: (term) => term.length >= 2,
      fuzzy: (term) => (term.length >= 5 ? 0.2 : false),
      combineWith: 'AND',
    },
    autoVacuum: false,
    logger: (_level, _message, code) => {
      if (code === 'version_conflict') this.mismatches++
    },
  }

  /** An empty index, or one restored from `serialize()`; throws if `serialized` is not one. */
  constructor(serialized?: string) {
    this.index =
      serialized === undefined
        ? new MiniSearch(this.options)
        : MiniSearch.loadJSON(serialized, this.options)
  }

  /** The inverted index as text, to be restored by `new NoteSearch(text)`. */
  serialize(): string {
    return JSON.stringify(this.index)
  }

  has(path: VaultPath): boolean {
    return this.index.has(path)
  }

  get size(): number {
    return this.index.documentCount
  }

  addAll(notes: Iterable<[VaultPath, Searchable]>): void {
    const documents: SearchDocument[] = []
    for (const [path, note] of notes) documents.push(toDocument(path, note.title, note.record))
    this.index.addAll(documents)
  }

  add(path: VaultPath, note: Searchable): void {
    this.index.add(toDocument(path, note.title, note.record))
  }

  remove(path: VaultPath, note: Searchable): void {
    if (this.index.has(path)) this.index.remove(toDocument(path, note.title, note.record))
  }

  search(
    query: string,
    limit: number,
    lookup: (path: VaultPath) => Searchable | undefined,
  ): SearchHit[] {
    if (tokenize(query).every((term) => foldText(term) === '')) return []
    const results: SearchResult[] = this.index.search(query)
    const hits: SearchHit[] = []
    for (const result of results.slice(0, limit)) {
      const path = String(result.id)
      const note = lookup(path)
      if (note === undefined) continue
      const terms = new Set(result.terms)
      const { snippet, highlights } = makeSnippet(note.record?.text ?? '', terms)
      hits.push({
        path,
        title: note.title,
        snippet,
        score: result.score,
        highlights,
        titleHighlights: matchingWords(note.title, terms),
      })
    }
    return hits
  }
}
