import type { VaultPath } from '@/platform/types'
import { isCoursePath } from './course-format'
import { isDeckPath } from './deck-format'
import { basename } from './paths'
import { isProblemPath } from './problem-format'
import { isQuestionTopicPath } from './question-format'
import { isTrackPath } from './tracks'

// The vault's health: what to tidy, derived from what the index already knows (no file is read for
// it, nothing is written). A pure function over plain facts, so the index's worker computes it and
// the screens only show it.
//
// The rules:
// - broken link: a wikilink of a note that resolves to no file (the vault's link rule). A course's
//   outline and a roadmap are left out: their own screens say which lessons are still to write and
//   which items point to nothing (the latter are listed here as roadmap items).
// - orphan note: a plain note with no link out to another file and no link in from another note.
//   A link to itself or to nothing does not count. Left out: notes that live by their date or on
//   their own screen (the daily notes, the blog, roadmaps, lessons and courses, problem statements,
//   flashcard packs, readings, topics of the question bank), a note the index could not read (its
//   links are unknown) and an empty one (listed as an empty file instead).
// - cards: a card block that cannot be reviewed; a card id written in more than one note (one
//   card, several sources: a copied block or a conflict copy).
// - empty file: any file of 0 bytes (folders and the vault's own files aside).
// - problems with issues, roadmap items that point to nothing, readings with something wrong.
//
// A topic of the question bank is otherwise checked as a lesson is: its links, its card blocks and
// its emptiness. Its quiz blocks that cannot be read are not listed here: Questões counts them on
// the topic ("N questões com problema"), as a course's screen does for a lesson's activities.

/** The kinds of finding, in the order the report lists them. */
export const HEALTH_KINDS = [
  'broken-link',
  'orphan',
  'broken-card',
  'duplicate-card',
  'empty-file',
  'problem',
  'track-item',
  'reading',
] as const
export type HealthKind = (typeof HEALTH_KINDS)[number]

/**
 * What a note is, for the orphan rule: 'note' is a plain note of the person's; the others live by
 * their date or on a screen of their own ('topic': a topic of the question bank, in Questões).
 */
export type NoteRole =
  | 'note'
  | 'daily'
  | 'blog'
  | 'track'
  | 'lesson'
  | 'course'
  | 'problem'
  | 'deck'
  | 'reading'
  | 'topic'

const DAILY = /^daily\/\d{4}-\d{2}-\d{2}\.md$/iu

function topFolder(path: VaultPath): string {
  const slash = path.indexOf('/')
  return slash === -1 ? '' : path.slice(0, slash).toLowerCase()
}

/** What the note at `path` is, from its place and from its frontmatter's type. */
export function noteRole(path: VaultPath, facts: { lesson: boolean; reading: boolean }): NoteRole {
  if (DAILY.test(path)) return 'daily'
  if (topFolder(path) === 'blog') return 'blog'
  if (isTrackPath(path)) return 'track'
  if (isCoursePath(path)) return 'course'
  if (isProblemPath(path)) return 'problem'
  if (isDeckPath(path)) return 'deck'
  if (isQuestionTopicPath(path)) return 'topic'
  if (facts.lesson) return 'lesson'
  if (facts.reading) return 'reading'
  return 'note'
}

export interface HealthLink {
  target: string
  heading?: string
  embed: boolean
  /** 0-based line in the note's body. */
  line: number
  /** The file it points to now; null when nothing matches. */
  resolved: VaultPath | null
  /** The plain text around the link. */
  context: string
}

/** What the report needs of one note. */
export interface HealthNote {
  path: VaultPath
  role: NoteRole
  /** False when the index could not read it (its links and cards are unknown). */
  readable: boolean
  size: number
  links: HealthLink[]
  /** How many other notes link to it. */
  incoming: number
  /** Its valid cards' ids and lines. */
  cards: { id: string; line: number }[]
  brokenCards: { line: number; message: string }[]
}

export interface HealthInput {
  notes: HealthNote[]
  /** Every file and folder of the vault, as the tree lists them. */
  files: { path: VaultPath; kind: 'file' | 'dir'; size: number }[]
  problems: {
    path: VaultPath
    dir: VaultPath
    title: string
    issues: { field: string; message: string }[]
  }[]
  tracks: {
    path: VaultPath
    title: string
    items: { target: string; line: number; kind: string }[]
  }[]
  readings: { path: VaultPath; title: string; issues: { field: string; message: string }[] }[]
}

export type HealthFinding =
  | {
      kind: 'broken-link'
      path: VaultPath
      title: string
      target: string
      heading?: string
      embed: boolean
      line: number
      /** Which mention of this target in the note it is (0 for the first), case aside. */
      occurrence: number
      context: string
    }
  | { kind: 'orphan'; path: VaultPath; title: string }
  | { kind: 'broken-card'; path: VaultPath; title: string; line: number; message: string }
  | {
      kind: 'duplicate-card'
      id: string
      sources: { path: VaultPath; title: string; line: number }[]
    }
  | { kind: 'empty-file'; path: VaultPath; title: string }
  | {
      kind: 'problem'
      path: VaultPath
      dir: VaultPath
      title: string
      issues: { field: string; message: string }[]
    }
  | { kind: 'track-item'; path: VaultPath; title: string; target: string; line: number }
  | {
      kind: 'reading'
      path: VaultPath
      title: string
      issues: { field: string; message: string }[]
    }

export interface HealthGroup {
  kind: HealthKind
  count: number
  findings: HealthFinding[]
}

export interface HealthReport {
  /** Only the kinds with findings, in HEALTH_KINDS order. */
  groups: HealthGroup[]
  /** Every finding of every group. */
  total: number
}

/** Roles whose links are checked by their own screen. */
const OWN_LINKS: ReadonlySet<NoteRole> = new Set(['course', 'track'])

const byPath = (a: { path: VaultPath }, b: { path: VaultPath }) =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : 0

function titleOf(path: VaultPath): string {
  return basename(path).replace(/\.md$/iu, '')
}

const targetKey = (target: string) => target.normalize('NFC').toLowerCase()

function brokenLinks(note: HealthNote): HealthFinding[] {
  if (OWN_LINKS.has(note.role)) return []
  const seen = new Map<string, number>()
  const found: HealthFinding[] = []
  for (const link of note.links) {
    const key = targetKey(link.target)
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    if (link.resolved !== null) continue
    const finding: HealthFinding = {
      kind: 'broken-link',
      path: note.path,
      title: titleOf(note.path),
      target: link.target,
      embed: link.embed,
      line: link.line,
      occurrence,
      context: link.context,
    }
    if (link.heading !== undefined) finding.heading = link.heading
    found.push(finding)
  }
  return found.sort((a, b) => ('line' in a && 'line' in b ? a.line - b.line : 0))
}

function isOrphan(note: HealthNote): boolean {
  // Only a plain note: every other role lives by its date or on its own screen.
  if (note.role !== 'note') return false
  if (!note.readable || note.size === 0 || note.incoming > 0) return false
  return !note.links.some((link) => link.resolved !== null && link.resolved !== note.path)
}

function duplicateCards(notes: readonly HealthNote[]): HealthFinding[] {
  const sources = new Map<string, { path: VaultPath; title: string; line: number }[]>()
  for (const note of notes) {
    for (const card of note.cards) {
      const list = sources.get(card.id) ?? []
      list.push({ path: note.path, title: titleOf(note.path), line: card.line })
      sources.set(card.id, list)
    }
  }
  return [...sources]
    .filter(([, list]) => list.length > 1)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, list]) => ({ kind: 'duplicate-card', id, sources: list.sort(byPath) }))
}

/** What to tidy in the vault, by kind (see the rules at the top of this file). */
export function vaultHealth(input: HealthInput): HealthReport {
  const notes = [...input.notes].sort(byPath)
  const found: Record<HealthKind, HealthFinding[]> = {
    'broken-link': notes.flatMap(brokenLinks),
    orphan: notes
      .filter(isOrphan)
      .map((note) => ({ kind: 'orphan', path: note.path, title: titleOf(note.path) })),
    'broken-card': notes.flatMap((note) =>
      note.brokenCards.map((card) => ({
        kind: 'broken-card' as const,
        path: note.path,
        title: titleOf(note.path),
        line: card.line,
        message: card.message,
      })),
    ),
    'duplicate-card': duplicateCards(notes),
    'empty-file': input.files
      .filter((file) => file.kind === 'file' && file.size === 0)
      .sort(byPath)
      .map((file) => ({ kind: 'empty-file', path: file.path, title: basename(file.path) })),
    problem: input.problems
      .filter((problem) => problem.issues.length > 0)
      .sort(byPath)
      .map(({ path, dir, title, issues }) => ({
        kind: 'problem',
        path,
        dir,
        title,
        issues: issues.map((issue) => ({ ...issue })),
      })),
    'track-item': [...input.tracks].sort(byPath).flatMap((track) =>
      track.items
        .filter((item) => item.kind === 'unresolved')
        .map((item) => ({
          kind: 'track-item' as const,
          path: track.path,
          title: track.title,
          target: item.target,
          line: item.line,
        })),
    ),
    reading: input.readings
      .filter((reading) => reading.issues.length > 0)
      .sort(byPath)
      .map(({ path, title, issues }) => ({
        kind: 'reading',
        path,
        title,
        issues: issues.map((issue) => ({ ...issue })),
      })),
  }
  const groups = HEALTH_KINDS.filter((kind) => found[kind].length > 0).map((kind) => ({
    kind,
    count: found[kind].length,
    findings: found[kind],
  }))
  return { groups, total: groups.reduce((sum, group) => sum + group.count, 0) }
}
