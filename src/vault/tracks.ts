import { ulid } from 'ulid'
import { VaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { isLinkTarget } from './links'
import { createWithUniqueName, noteFileName, splitExtension } from './names'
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
 * Links in code, comments and embeds ('![[…]]') are not items. Never throws.
 */
export function readTrackItems(body: string): TrackEntry[] {
  const scan = scanBody(body)
  const links: WikiLink[] = scan.links.map((parsed) => parsed.link).filter((link) => !link.embed)
  const items: TrackEntry[] = []
  let next = 0
  let start = body.startsWith('﻿') ? 1 : 0
  for (let line = 0; start <= body.length && items.length < MAX_TRACK_ITEMS; line++) {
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
  const name = noteFileName(title)
  if (name === null) {
    throw new VaultFsError('invalid-path', TRACKS_DIR, {
      detail: 'the title has no character a file name can hold',
    })
  }
  for (const target of targets) {
    if (!isLinkTarget(target)) throw new TrackInputError(`"${target}" cannot be written as a link`)
  }
  const id = ulid(now.getTime())
  const heading = title.replace(/\s+/gu, ' ').trim() || splitExtension(name).stem
  const text = `---\ntype: ${TRACK_TYPE}\nid: ${id}\ntitle: ${JSON.stringify(heading)}\n---\n${targets
    .map((target) => `- [[${target}]]\n`)
    .join('')}`
  return createWithUniqueName(fs, TRACKS_DIR, splitExtension(name), async (path) => {
    const stat = await fs.write(path, text, { ifUnchanged: null })
    return { path, id, stat }
  })
}
