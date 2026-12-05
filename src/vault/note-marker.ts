import { isVaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import {
  frontmatterKeyRaw,
  frontmatterYamlOf,
  setFrontmatterYaml,
  type FrontmatterEditResult,
  type FrontmatterRefusal,
  type FrontmatterValue,
} from './frontmatter-edit'
import { splitFrontmatter } from './notes'

// A note's importance marker: one line of its frontmatter, `marker: <value>`, like the per-note
// font. The value is a word or a one-line list of words:
//
//   marker: alta                 a level: alta, media or baixa
//   marker: fixada               pinned
//   marker: ["fixada","media"]   both
//
// Reading is lenient (case and accents aside, 'Média' is 'media'; a level and 'fixada' in any
// order; words it does not know are ignored; with two levels the first counts). Writing changes
// only that line (see setFrontmatterYaml): every other key, comment, line break and the body stay
// byte for byte, and words of the line this version does not know are kept. Pure text rules, no
// YAML library: page code may use it. The index reads the same key with its YAML reader
// (NoteMeta.marker).

export const MARKER_KEY = 'marker'
export const IMPORTANCE_LEVELS = ['alta', 'media', 'baixa'] as const
export type Importance = (typeof IMPORTANCE_LEVELS)[number]
export const PINNED_WORD = 'fixada'

export interface NoteMarker {
  /** null: no level. */
  importance: Importance | null
  /** Shown in the "Fixadas" section at the top. */
  pinned: boolean
}

export const NO_MARKER: Readonly<NoteMarker> = Object.freeze({ importance: null, pinned: false })

/** A word written plain as an item of the line, kept when this version does not know it. */
const KEPT_WORD = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,39}$/u
/** Words read from one value at most (a longer line is not a marker a person wrote). */
const MAX_WORDS = 20

function fold(word: string): string {
  return word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function isImportance(word: string): word is Importance {
  return (IMPORTANCE_LEVELS as readonly string[]).includes(word)
}

function isKnownWord(word: string): boolean {
  const folded = fold(word)
  return folded === PINNED_WORD || isImportance(folded)
}

function markerOfWords(words: readonly string[]): NoteMarker {
  let importance: Importance | null = null
  let pinned = false
  for (const word of words.slice(0, MAX_WORDS)) {
    const folded = fold(word)
    if (folded === PINNED_WORD) pinned = true
    else if (importance === null && isImportance(folded)) importance = folded
  }
  return { importance, pinned }
}

/** The items of a value: a list's strings, or a text's words. */
function itemsOf(value: unknown): string[] {
  if (typeof value === 'string') return value.split(/[\s,]+/u).filter((word) => word !== '')
  if (!Array.isArray(value)) return []
  return (value as unknown[]).filter((item): item is string => typeof item === 'string')
}

/**
 * The marker a frontmatter value means, as a YAML reader gives it (a text or a list of texts);
 * NO_MARKER for anything else.
 */
export function markerOfValue(value: unknown): NoteMarker {
  return markerOfWords(itemsOf(value).flatMap((item) => itemsOf(item)))
}

function unquote(item: string): string {
  const trimmed = item.trim()
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replaceAll("''", "'")
  }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      return typeof parsed === 'string' ? parsed : trimmed
    } catch {
      return trimmed.slice(1, -1)
    }
  }
  return trimmed
}

/** A one-line flow list as written, without the comment after it (the line keeps it as value). */
function flowList(raw: string): string | null {
  let quote: string | null = null
  for (let index = 1; index < raw.length; index++) {
    const char = raw[index]
    if (quote !== null) {
      if (char === '\\' && quote === '"') index++
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") quote = char
    else if (char === ']') {
      const rest = raw.slice(index + 1)
      return rest.trim() === '' || /^[ \t]+#/u.test(rest) ? raw.slice(0, index + 1) : null
    }
  }
  return null
}

/** The items of a value as written on its line: a one-line list's items, or a text. */
function writtenItems(written: string): string[] {
  const raw = written.startsWith('[') ? (flowList(written) ?? written) : written
  if (raw.startsWith('[') && raw.endsWith(']')) {
    try {
      return itemsOf(JSON.parse(raw) as unknown)
    } catch {
      const inner = raw.slice(1, -1)
      // A nested list or mapping is not a marker.
      if (/[[\]{}]/u.test(inner)) return []
      return inner
        .split(',')
        .map(unquote)
        .filter((item) => item !== '')
    }
  }
  return [unquote(raw)]
}

function markerOfWritten(raw: string | null): NoteMarker {
  if (raw === null) return { ...NO_MARKER }
  return markerOfValue(writtenItems(raw))
}

/** The marker of a note, from its whole text; NO_MARKER without one it can read on its line. */
export function noteMarkerOf(text: string): NoteMarker {
  return markerOfWritten(frontmatterKeyRaw(text, MARKER_KEY))
}

export function sameMarker(a: NoteMarker, b: NoteMarker): boolean {
  return a.importance === b.importance && a.pinned === b.pinned
}

/**
 * The value to write for `marker`, given what the line holds now (`currentRaw`, as written; see
 * frontmatterKeyRaw): a word when there is one, a list when there are more, null for no marker.
 * Words of the current line this version does not know are kept after the marker's own.
 * Pass it to the note buffer's setFrontmatterValue(MARKER_KEY, …) for a note open in the editor.
 */
export function noteMarkerValue(
  marker: NoteMarker,
  currentRaw: string | null = null,
): FrontmatterValue | null {
  const words: string[] = []
  if (marker.pinned) words.push(PINNED_WORD)
  if (marker.importance !== null) words.push(marker.importance)
  const kept = currentRaw === null ? [] : writtenItems(currentRaw)
  for (const item of kept) {
    if (KEPT_WORD.test(item) && !isKnownWord(item) && !words.includes(item)) words.push(item)
  }
  if (words.length === 0) return null
  return words.length === 1 ? (words[0] ?? null) : words
}

function checkMarker(marker: NoteMarker): void {
  if (marker.importance !== null && !isImportance(marker.importance)) {
    throw new TypeError(`not an importance level: ${String(marker.importance)}`)
  }
}

/**
 * The note `text` with its marker set to `marker` (NO_MARKER removes the line), changing only the
 * `marker` line of the frontmatter (creating the frontmatter if there is none, removing it if it
 * held only that line). Refused, nothing changed, when that line cannot be edited on its own.
 */
export function withNoteMarker(text: string, marker: NoteMarker): FrontmatterEditResult {
  checkMarker(marker)
  const raw = frontmatterKeyRaw(text, MARKER_KEY)
  if (raw !== null && sameMarker(markerOfWritten(raw), marker)) {
    return { ok: true, text, changed: false }
  }
  const value = noteMarkerValue(marker, raw)
  return setFrontmatterYaml(text, MARKER_KEY, value === null ? null : frontmatterYamlOf(value))
}

export type MarkerWriteResult =
  /** Written, or already so (nothing written); the note's stat now. */
  | { status: 'saved'; marker: NoteMarker; stat: Stat }
  /** No such note (moved, deleted, or a folder took its place); nothing written. */
  | { status: 'missing' }
  /** The frontmatter cannot be edited line by line (see FrontmatterRefusal); nothing written. */
  | { status: 'refused'; reason: FrontmatterRefusal }
  /** The note changed again under every attempt; nothing written. */
  | { status: 'changed' }

/** Attempts in a row when another tab or device keeps changing the note meanwhile. */
const MAX_ATTEMPTS = 3

/**
 * Sets the marker of the note at `path`. Each attempt reads the note, changes only its `marker`
 * line and writes it only over the version read (`ifUnchanged`). When the note changed in between,
 * the line is set again on the newer version, so that change is kept along with the marker; the
 * body is never rewritten (checked before writing). Whoever holds unsaved text of the note (the
 * editor) must save it first: the session's setNoteMarker does. A path that is not a note throws
 * TypeError; other storage errors are passed on.
 */
export async function writeNoteMarker(
  fs: VaultFS,
  path: VaultPath,
  marker: NoteMarker,
): Promise<MarkerWriteResult> {
  if (!/\.md$/iu.test(path)) throw new TypeError(`not a note: ${path}`)
  checkMarker(marker)
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let read: { text: string; stat: Stat }
    try {
      read = await fs.readText(path)
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return { status: 'missing' }
      throw error
    }
    const edited = withNoteMarker(read.text, marker)
    if (!edited.ok) return { status: 'refused', reason: edited.reason }
    if (!edited.changed) return { status: 'saved', marker: { ...marker }, stat: read.stat }
    if (
      splitFrontmatter(edited.text).body !== splitFrontmatter(read.text).body ||
      !sameMarker(noteMarkerOf(edited.text), marker)
    ) {
      throw new Error(`the marker of ${path} could not be written on its own line; nothing written`)
    }
    try {
      const stat = await fs.write(path, edited.text, { ifUnchanged: read.stat })
      return { status: 'saved', marker: { ...marker }, stat }
    } catch (error) {
      if (isVaultFsError(error, 'exists') || isVaultFsError(error, 'not-found')) {
        return { status: 'missing' }
      }
      if (!isVaultFsError(error, 'changed')) throw error
    }
  }
  return { status: 'changed' }
}

/** A note counts as important with a level or pinned (the tree's "Só importantes"). */
export function isImportant(marker: NoteMarker): boolean {
  return marker.pinned || marker.importance !== null
}

const RANK: Record<Importance, number> = { alta: 0, media: 1, baixa: 2 }
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** Pinned first, then alta, media, baixa, no level; then by title as a person reads it. */
export function compareMarked(
  a: { marker: NoteMarker; title: string },
  b: { marker: NoteMarker; title: string },
): number {
  if (a.marker.pinned !== b.marker.pinned) return a.marker.pinned ? -1 : 1
  const rank = (marker: NoteMarker) => (marker.importance === null ? 3 : RANK[marker.importance])
  return rank(a.marker) - rank(b.marker) || collator.compare(a.title, b.title)
}
