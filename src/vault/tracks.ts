import { ulid } from 'ulid'
import { VaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { isLinkTarget } from './links'
import { createWithUniqueName, firstFreeName, noteFileName, splitExtension } from './names'
import { pathKey } from './paths'
import { scanBody, type WikiLink } from './scan'

// Tracks: notes under tracks/ with `type: track`, `id`, `title`, whose list items each hold a
// wikilink to what to study, in order. Progress is never written in the track (restriction 33):
// it comes from the log. No YAML library here: page code may import this module.

export const TRACKS_DIR = 'tracks'
export const TRACK_TYPE = 'track'
/** Items read from one track; the rest are left out. */
export const MAX_TRACK_ITEMS = 1000

/** True for a Markdown file anywhere under tracks/. */
export function isTrackPath(path: VaultPath): boolean {
  const parts = path.split('/')
  return (
    parts.length >= 2 &&
    pathKey(parts[0] ?? '') === TRACKS_DIR &&
    path.toLowerCase().endsWith('.md')
  )
}

/** One item of a track as written. */
export interface TrackEntry {
  /** The link target as written. */
  target: string
  /** The heading the link points into (`[[Nota#Seção]]`), if any. */
  heading?: string
  /** The link's alias, if any. */
  alias?: string
  /** The rest of the item's line, as the owner's note on it. */
  text: string
  /** 0-based line in the body. */
  line: number
}

const LIST_ITEM = /^[ \t]*(?:>[ \t]?)*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/u
const EDGES = /^[\s\-–—:|,;.]+|[\s\-–—:|,;]+$/gu

/**
 * The items of a track body, in order: every list item (nested ones flattened in place) whose first
 * line holds a wikilink; the first link of the line is the item and the rest of the line its text.
 * Links in code, comments and embeds ('![[…]]') are not items. At most `limit` items are read.
 * Never throws.
 */
export function readTrackItems(body: string, limit: number = MAX_TRACK_ITEMS): TrackEntry[] {
  const scan = scanBody(body)
  const links: WikiLink[] = scan.links.map((parsed) => parsed.link).filter((link) => !link.embed)
  const items: TrackEntry[] = []
  let next = 0
  let start = body.startsWith('﻿') ? 1 : 0
  for (let line = 0; start <= body.length && items.length < limit; line++) {
    const newline = body.indexOf('\n', start)
    const end = newline === -1 ? body.length : newline
    while (next < links.length && (links[next]?.start ?? 0) < start) next++
    const marker = LIST_ITEM.exec(body.slice(start, end))
    const link = links[next]
    if (marker !== null && link !== undefined && link.end <= end && link.target !== '') {
      const content = body.slice(start + marker[0].length, end).replace(/\r$/u, '')
      const offset = link.start - start - marker[0].length
      const text = (content.slice(0, offset) + ' ' + content.slice(offset + link.raw.length))
        .replace(EDGES, '')
        .replace(/\s+/gu, ' ')
        .trim()
      const entry: TrackEntry = { target: link.target, text, line }
      if (link.heading !== undefined && link.heading !== '') entry.heading = link.heading
      const alias = link.alias?.trim()
      if (alias !== undefined && alias !== '') entry.alias = alias
      items.push(entry)
    }
    if (newline === -1) break
    start = newline + 1
  }
  return items
}

/** A value given to createTrack that a track cannot hold. */
export class TrackInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TrackInputError'
  }
}

/** A track ready to be written: its file name (numbered when taken) and its whole text. */
export interface TrackPlan {
  name: { stem: string; ext: string }
  text: string
  id: string
}

/** One line of a track's list: `- [[target]]`. */
export function trackItemLine(target: string): string {
  if (!isLinkTarget(target)) throw new TrackInputError(`"${target}" cannot be written as a link`)
  return `- [[${target}]]`
}

/**
 * A description as one paragraph that cannot turn into items: no list marker at its start, no
 * link between notes (each would be read as a step of the track).
 */
function descriptionText(description: string): string {
  const text = description.replace(/\s+/gu, ' ').trim()
  if (text === '') return ''
  return text.replace(/\[\[/gu, '\\[\\[').replace(/^(#|[-*+]\s|\d{1,9}[.)]\s|>)/u, '\\$1')
}

/**
 * The file of a new track, without writing anything: frontmatter `type: track`, a new id and the
 * title; the description as a paragraph; then an item `- [[target]]` for each target. Throws
 * VaultFsError('invalid-path') for a title with no usable character and TrackInputError for a
 * target a wikilink cannot hold.
 */
export function planTrack(
  input: { title: string; description?: string; targets?: readonly string[] },
  now: Date = new Date(),
): TrackPlan {
  const name = trackFileName(input.title)
  const items = (input.targets ?? []).map(trackItemLine)
  const description = descriptionText(input.description ?? '')
  return trackPlan(
    name,
    input.title,
    `${description === '' ? '' : `${description}\n${items.length === 0 ? '' : '\n'}`}${items
      .map((line) => `${line}\n`)
      .join('')}`,
    now,
  )
}

function trackFileName(title: string): string {
  const name = noteFileName(title)
  if (name === null) {
    throw new VaultFsError('invalid-path', TRACKS_DIR, {
      detail: 'the title has no character a file name can hold',
    })
  }
  return name
}

function trackPlan(name: string, title: string, body: string, now: Date): TrackPlan {
  const id = ulid(now.getTime())
  const heading = title.replace(/\s+/gu, ' ').trim() || splitExtension(name).stem
  const text = `---\ntype: ${TRACK_TYPE}\nid: ${id}\ntitle: ${JSON.stringify(heading)}\n---\n${body}`
  return { name: splitExtension(name), text, id }
}

/**
 * A new track file named after `title` (frontmatter `type: track`, a new id and the title) with
 * `body` as its body. Throws VaultFsError('invalid-path') for a title with no usable character.
 */
export function planTrackFile(title: string, body: string, now: Date = new Date()): TrackPlan {
  return trackPlan(trackFileName(title), title, body, now)
}

/** Where a track planned now would be written (see firstFreeName): what a preview shows. */
export function plannedTrackPath(fs: VaultFS, plan: TrackPlan): Promise<VaultPath> {
  return firstFreeName(fs, TRACKS_DIR, plan.name)
}

/** Writes a planned track, exactly as planned, under the first free name in tracks/. */
export function createPlannedTrack(
  fs: VaultFS,
  plan: TrackPlan,
): Promise<{ path: VaultPath; id: string; stat: Stat }> {
  return createWithUniqueName(fs, TRACKS_DIR, plan.name, async (path) => {
    const stat = await fs.write(path, plan.text, { ifUnchanged: null })
    return { path, id: plan.id, stat }
  })
}

/**
 * Creates a track named after `title` in tracks/ (numbered when the name is taken), with a new id
 * and an item `- [[target]]` for each target. Throws VaultFsError('invalid-path') for a title with
 * no usable character and TrackInputError for a target a wikilink cannot hold.
 */
export async function createTrack(
  fs: VaultFS,
  title: string,
  targets: readonly string[] = [],
  now: Date = new Date(),
): Promise<{ path: VaultPath; id: string; stat: Stat }> {
  return createPlannedTrack(fs, planTrack({ title, targets }, now))
}

/** An item of a new list of items: one kept from the track (its 0-based body line), or a new one. */
export type TrackItemChoice = { line: number } | { target: string }

/**
 * The body of a track with its items replaced by `choices`, in that order. Lines that are not
 * items stay where they are. A kept item keeps its line as written (its alias and note), without
 * the indentation; a new one is `- [[target]]`. The list goes where the first item was, or at the
 * end when there was none. Throws TrackInputError for a kept line that is not an item, or a target
 * a wikilink cannot hold.
 */
export function rewriteTrackItems(body: string, choices: readonly TrackItemChoice[]): string {
  const lines = body.split('\n')
  const itemLines = new Set(readTrackItems(body).map((item) => item.line))
  const list = choices.map((choice) => {
    if ('target' in choice) return trackItemLine(choice.target)
    if (!itemLines.has(choice.line)) {
      throw new TrackInputError(`line ${String(choice.line + 1)} is not an item of the track`)
    }
    return (lines[choice.line] ?? '').replace(/\r$/u, '').replace(/^[ \t]+/u, '')
  })
  const kept: string[] = []
  let at = -1
  lines.forEach((line, index) => {
    if (itemLines.has(index)) {
      if (at === -1) at = kept.length
      return
    }
    kept.push(line)
  })
  if (at !== -1) {
    kept.splice(at, 0, ...list)
    return kept.join('\n')
  }
  if (list.length === 0) return body
  // No list yet: after the text, apart from it by a blank line.
  while (kept.length > 0 && (kept[kept.length - 1] ?? '').trim() === '') kept.pop()
  return `${kept.length === 0 ? '' : `${kept.join('\n')}\n\n`}${list.join('\n')}\n`
}
