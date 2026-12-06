import type { VaultPath } from '@/platform/types'
import {
  foldText,
  matchTitles,
  noteFileName,
  pathKey,
  type CatalogEntry,
  type NoteMarker,
  type SearchHit,
  type TextRange,
} from '@/vault'
import { recentKeyOf } from './findables'
import type { Command } from './registry'

// What the palette lists for a query, in the order it lists it:
// - nothing typed: what was opened last on this device (notes, problems, courses, lessons, packs,
//   roadmaps), then every command by group;
// - '>' first: commands only;
// - otherwise: notes and catalog entries whose name matches, ranked together (cheap, every
//   keystroke), then matching commands, then notes whose text matches (from the index, arriving
//   later and never replacing what is above), then the offer to create a note with that title
//   when no note is called exactly that.
// A catalog entry's own file (a problem.md, a lesson) is listed as the entry, never as a note.

export const COMMAND_PREFIX = '>'
export const LIMITS = { recent: 8, titles: 10, commands: 4, hits: 8 } as const

export interface NoteRef {
  path: VaultPath
  title: string
}

export type PaletteItem =
  | { kind: 'note'; id: string; path: VaultPath; title: string; highlights: TextRange[] }
  | { kind: 'entry'; id: string; entry: CatalogEntry; highlights: TextRange[] }
  | { kind: 'command'; id: string; command: Command }
  | {
      kind: 'hit'
      id: string
      path: VaultPath
      title: string
      snippet: string
      highlights: TextRange[]
      titleHighlights: TextRange[]
      /** The note's importance marker, when it has one. */
      marker?: NoteMarker
      /** The catalog entry whose file this is: the hit opens on its screen. */
      entry?: CatalogEntry
    }
  | { kind: 'create'; id: string; title: string }

export type SectionId = 'recent' | 'titles' | 'commands' | 'hits' | 'create' | `group:${string}`

export interface PaletteSection {
  id: SectionId
  /** Shown above the items; empty for none. */
  heading: string
  items: PaletteItem[]
}

export interface PaletteInput {
  query: string
  /** Every note (title is the file name without .md). Empty while the index is not ready. */
  notes: readonly NoteRef[]
  /** The index's catalog (problems, courses, lessons, packs, roadmaps); empty until read. */
  catalog: readonly CatalogEntry[]
  /** The recent keys (see recentKeyOf) of what was opened last, newest first. */
  recent: readonly string[]
  /** Available, visible commands in registration order. */
  commands: readonly Command[]
  /** Full-text hits for `query`; null while none have arrived for it. */
  hits: readonly SearchHit[] | null
  headings: { recent: string; titles: string; commands: string; hits: string; create: string }
}

export interface ParsedQuery {
  commandsOnly: boolean
  text: string
}

export function parseQuery(query: string): ParsedQuery {
  const trimmed = query.trimStart()
  if (trimmed.startsWith(COMMAND_PREFIX)) {
    return { commandsOnly: true, text: trimmed.slice(COMMAND_PREFIX.length).trim() }
  }
  return { commandsOnly: false, text: query.trim() }
}

/** Commands whose title (or keywords) hold every typed word, best first. */
export function matchCommands(text: string, commands: readonly Command[]): Command[] {
  if (text === '') return [...commands]
  const byId = new Map(commands.map((command) => [command.id, command]))
  const byTitle = matchTitles(
    text,
    commands.map((command) => ({ path: command.id, title: command.title })),
    commands.length,
  )
  const found = new Set(byTitle.map((match) => match.path))
  const byKeywords = matchTitles(
    text,
    commands
      .filter((command) => !found.has(command.id))
      .map((command) => ({
        path: command.id,
        title: [command.title, ...(command.keywords ?? [])].join(' '),
      })),
    commands.length,
  )
  return [...byTitle, ...byKeywords].flatMap((match) => byId.get(match.path) ?? [])
}

function groupCommands(commands: readonly Command[]): PaletteSection[] {
  const groups = new Map<string, Command[]>()
  for (const command of commands) {
    const group = command.group ?? ''
    groups.set(group, [...(groups.get(group) ?? []), command])
  }
  return [...groups].map(([group, items]) => ({
    id: `group:${group}`,
    heading: group,
    items: items.map((command) => ({ kind: 'command', id: `command:${command.id}`, command })),
  }))
}

const noteItem = (note: NoteRef, highlights: TextRange[] = []): PaletteItem => ({
  kind: 'note',
  id: `note:${note.path}`,
  path: note.path,
  title: note.title,
  highlights,
})

const entryItem = (entry: CatalogEntry, highlights: TextRange[] = []): PaletteItem => ({
  kind: 'entry',
  id: `entry:${entry.path}`,
  entry,
  highlights,
})

/**
 * Everything findable by name, once: the catalog's entries, and the notes that are not an entry's
 * file. Kept for a pair of lists, so typing does not rebuild it on every keystroke.
 */
interface Findables {
  /** By item id, for matching titles. */
  items: Map<string, PaletteItem>
  titles: { path: string; title: string }[]
  /** Catalog entries by the key of their file. */
  byFile: Map<string, CatalogEntry>
  /** What a recent key stands for. */
  byRecent: Map<string, PaletteItem>
}

let lastFindables: {
  notes: readonly NoteRef[]
  catalog: readonly CatalogEntry[]
  value: Findables
} | null = null

function findablesOf(notes: readonly NoteRef[], catalog: readonly CatalogEntry[]): Findables {
  if (lastFindables?.notes === notes && lastFindables.catalog === catalog) {
    return lastFindables.value
  }
  const items = new Map<string, PaletteItem>()
  const titles: { path: string; title: string }[] = []
  const byFile = new Map<string, CatalogEntry>()
  const byRecent = new Map<string, PaletteItem>()
  for (const entry of catalog) {
    const key = pathKey(entry.path)
    if (byFile.has(key)) continue
    byFile.set(key, entry)
    const item = entryItem(entry)
    items.set(item.id, item)
    titles.push({ path: item.id, title: entry.title })
    byRecent.set(recentKeyOf(entry), item)
    // The entry's file opened at its note address counts as the entry.
    byRecent.set(`note:${key}`, item)
  }
  for (const note of notes) {
    if (byFile.has(pathKey(note.path))) continue
    const item = noteItem(note)
    items.set(item.id, item)
    titles.push({ path: item.id, title: note.title })
    byRecent.set(recentKeyOf({ kind: 'note', ...note }), item)
  }
  const value = { items, titles, byFile, byRecent }
  lastFindables = { notes, catalog, value }
  return value
}

/** The recent keys that stand for nothing in the vault any more (to forget them). */
export function staleRecent(
  recent: readonly string[],
  notes: readonly NoteRef[],
  catalog: readonly CatalogEntry[],
): string[] {
  const { byRecent } = findablesOf(notes, catalog)
  return recent.filter((key) => !byRecent.has(key))
}

export function paletteSections(input: PaletteInput): PaletteSection[] {
  const { commandsOnly, text } = parseQuery(input.query)
  if (commandsOnly) return groupCommands(matchCommands(text, input.commands))
  const findables = findablesOf(input.notes, input.catalog)

  if (text === '') {
    const seen = new Set<string>()
    const recent: PaletteItem[] = []
    for (const key of input.recent) {
      const item = findables.byRecent.get(key)
      if (item === undefined || seen.has(item.id)) continue
      seen.add(item.id)
      recent.push(item)
      if (recent.length === LIMITS.recent) break
    }
    const sections = groupCommands(input.commands)
    return recent.length === 0
      ? sections
      : [{ id: 'recent', heading: input.headings.recent, items: recent }, ...sections]
  }

  const sections: PaletteSection[] = []
  const titles = matchTitles(text, findables.titles, LIMITS.titles).flatMap((match) => {
    const item = findables.items.get(match.path)
    if (item === undefined) return []
    if (item.kind === 'note') return [noteItem(item, match.highlights)]
    if (item.kind === 'entry') return [entryItem(item.entry, match.highlights)]
    return []
  })
  if (titles.length > 0) {
    sections.push({ id: 'titles', heading: input.headings.titles, items: titles })
  }
  const commands = matchCommands(text, input.commands).slice(0, LIMITS.commands)
  if (commands.length > 0) {
    sections.push({
      id: 'commands',
      heading: input.headings.commands,
      items: commands.map((command) => ({ kind: 'command', id: `command:${command.id}`, command })),
    })
  }
  const shown = new Set(
    titles.map((item) =>
      pathKey(item.kind === 'entry' ? item.entry.path : item.kind === 'note' ? item.path : ''),
    ),
  )
  const hits = (input.hits ?? [])
    .filter((hit) => !shown.has(pathKey(hit.path)))
    .slice(0, LIMITS.hits)
  if (hits.length > 0) {
    sections.push({
      id: 'hits',
      heading: input.headings.hits,
      items: hits.map((hit) => {
        const entry = findables.byFile.get(pathKey(hit.path))
        return {
          kind: 'hit',
          id: `hit:${hit.path}`,
          path: hit.path,
          // An entry's file is named by the entry ('Backend', not 'backend').
          title: entry?.title ?? hit.title,
          snippet: hit.snippet,
          highlights: hit.highlights,
          titleHighlights: entry === undefined ? hit.titleHighlights : [],
          ...(hit.marker === undefined ? {} : { marker: hit.marker }),
          ...(entry === undefined ? {} : { entry }),
        }
      }),
    })
  }
  const folded = foldText(text)
  const exists = input.notes.some(
    (note) => foldText(note.title) === folded && !findables.byFile.has(pathKey(note.path)),
  )
  if (!exists && noteFileName(text) !== null) {
    sections.push({
      id: 'create',
      heading: input.headings.create,
      items: [{ kind: 'create', id: 'create', title: text }],
    })
  }
  return sections
}

/** Splits `text` into plain and highlighted pieces, for <mark>. Ranges may overlap or be unsorted. */
export function highlightPieces(
  text: string,
  ranges: readonly TextRange[],
): { text: string; marked: boolean }[] {
  const sorted = [...ranges]
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start)
  const pieces: { text: string; marked: boolean }[] = []
  let at = 0
  for (const range of sorted) {
    const start = Math.max(range.start, at)
    const end = Math.min(range.end, text.length)
    if (end <= start) continue
    if (start > at) pieces.push({ text: text.slice(at, start), marked: false })
    pieces.push({ text: text.slice(start, end), marked: true })
    at = end
  }
  if (at < text.length) pieces.push({ text: text.slice(at), marked: false })
  return pieces
}

export interface SearchRunner {
  /** Asks for the hits of `query` after the delay; earlier requests are abandoned. */
  query(query: string): void
  dispose(): void
}

/**
 * Debounced full-text search where only the latest question is answered: a response to a query
 * that was replaced (typed over, or answered out of order by the worker) is dropped.
 */
export function createSearchRunner(options: {
  search: (query: string) => Promise<SearchHit[]>
  onResult: (query: string, hits: SearchHit[] | null) => void
  delayMs: number
}): SearchRunner {
  let timer: ReturnType<typeof setTimeout> | null = null
  let latest = 0
  let disposed = false
  return {
    query(query) {
      const mine = ++latest
      if (timer !== null) clearTimeout(timer)
      timer = null
      const { commandsOnly, text } = parseQuery(query)
      if (commandsOnly || text === '') {
        options.onResult(query, [])
        return
      }
      timer = setTimeout(() => {
        timer = null
        options.search(text).then(
          (hits) => {
            if (!disposed && mine === latest) options.onResult(query, hits)
          },
          () => {
            if (!disposed && mine === latest) options.onResult(query, [])
          },
        )
      }, options.delayMs)
    },
    dispose() {
      disposed = true
      if (timer !== null) clearTimeout(timer)
    },
  }
}
