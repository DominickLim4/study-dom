import type { VaultPath } from '@/platform/types'
import {
  foldText,
  matchTitles,
  noteFileName,
  type NoteMarker,
  type SearchHit,
  type TextRange,
} from '@/vault'
import type { Command } from './registry'

// What the palette lists for a query, in the order it lists it:
// - nothing typed: the notes opened last, then every command by group;
// - '>' first: commands only;
// - otherwise: notes whose title matches (cheap, every keystroke), then matching commands, then
//   notes whose text matches (from the index, arriving later and never replacing what is above),
//   then the offer to create a note with that title when no note is called exactly that.

export const COMMAND_PREFIX = '>'
export const LIMITS = { recent: 6, titles: 8, commands: 4, hits: 8 } as const

export interface NoteRef {
  path: VaultPath
  title: string
}

export type PaletteItem =
  | { kind: 'note'; id: string; path: VaultPath; title: string; highlights: TextRange[] }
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
  /** Paths opened last, newest first. */
  recent: readonly VaultPath[]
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

function titleOf(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
}

export function paletteSections(input: PaletteInput): PaletteSection[] {
  const { commandsOnly, text } = parseQuery(input.query)
  if (commandsOnly) return groupCommands(matchCommands(text, input.commands))

  if (text === '') {
    const known = new Set(input.notes.map((note) => note.path))
    const recent = input.recent
      .filter((path) => input.notes.length === 0 || known.has(path))
      .slice(0, LIMITS.recent)
      .map((path): PaletteItem => ({
        kind: 'note',
        id: `note:${path}`,
        path,
        title: titleOf(path),
        highlights: [],
      }))
    const sections = groupCommands(input.commands)
    return recent.length === 0
      ? sections
      : [{ id: 'recent', heading: input.headings.recent, items: recent }, ...sections]
  }

  const sections: PaletteSection[] = []
  const titles = matchTitles(text, input.notes, LIMITS.titles)
  if (titles.length > 0) {
    sections.push({
      id: 'titles',
      heading: input.headings.titles,
      items: titles.map((match) => ({
        kind: 'note',
        id: `note:${match.path}`,
        path: match.path,
        title: match.title,
        highlights: match.highlights,
      })),
    })
  }
  const commands = matchCommands(text, input.commands).slice(0, LIMITS.commands)
  if (commands.length > 0) {
    sections.push({
      id: 'commands',
      heading: input.headings.commands,
      items: commands.map((command) => ({ kind: 'command', id: `command:${command.id}`, command })),
    })
  }
  const shown = new Set(titles.map((match) => match.path))
  const hits = (input.hits ?? []).filter((hit) => !shown.has(hit.path)).slice(0, LIMITS.hits)
  if (hits.length > 0) {
    sections.push({
      id: 'hits',
      heading: input.headings.hits,
      items: hits.map((hit) => ({
        kind: 'hit',
        id: `hit:${hit.path}`,
        path: hit.path,
        title: hit.title,
        snippet: hit.snippet,
        highlights: hit.highlights,
        titleHighlights: hit.titleHighlights,
        ...(hit.marker === undefined ? {} : { marker: hit.marker }),
      })),
    })
  }
  const folded = foldText(text)
  const exists = input.notes.some((note) => foldText(note.title) === folded)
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
