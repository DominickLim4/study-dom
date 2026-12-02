import type { VaultFS } from '@/platform/types'
import { readSettingsFile, sectionOf, updateSettingsFile, type JsonObject } from './settings'

// "Minhas músicas": the music the person saved by link, kept in `.studydom/settings.json` under
// `music.items` so it follows the vault to every device. Each entry is a provider, a kind, the
// provider's id and a name the person gave; the order of the list is the order of the array.
//
// The file is input that may come from another device or an import: every entry is checked, and
// one that fails (or repeats an earlier one, or passes the cap) is skipped when reading but kept in
// the file, in its place, by every write. Nothing here knows about players, URLs or the network.

export const MUSIC_PROVIDERS = ['spotify', 'youtube'] as const
export type MusicProvider = (typeof MUSIC_PROVIDERS)[number]

export const SPOTIFY_KINDS = ['playlist', 'album', 'track', 'artist', 'episode', 'show'] as const
export type SpotifyKind = (typeof SPOTIFY_KINDS)[number]
export const YOUTUBE_KINDS = ['playlist', 'video'] as const
export type YoutubeKind = (typeof YOUTUBE_KINDS)[number]

/** What a link points at: the only parts of a pasted link that the app keeps or uses. */
export type MusicSource =
  | { provider: 'spotify'; kind: SpotifyKind; id: string }
  | { provider: 'youtube'; kind: YoutubeKind; id: string }

export type MusicItem = MusicSource & { name: string }

export const MUSIC_LIMITS = {
  /** Saved items shown and accepted. */
  items: 100,
  /** UTF-16 code units of a name, after spaces are collapsed. */
  name: 80,
} as const

/** Spotify ids are base62, 22 characters. */
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/
/** YouTube video ids: 11 characters of the URL-safe base64 alphabet. */
const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
/** YouTube playlist ids (PL…, OLAK5uy_…, UU…, RD…): the same alphabet, 10 to 64 characters. */
const YOUTUBE_PLAYLIST_ID = /^[A-Za-z0-9_-]{10,64}$/

/** The provider's id is well formed for that provider and kind. */
export function isValidSourceId(source: MusicSource): boolean {
  if (source.provider === 'spotify') return SPOTIFY_ID.test(source.id)
  return (source.kind === 'video' ? YOUTUBE_VIDEO_ID : YOUTUBE_PLAYLIST_ID).test(source.id)
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value)
}

/** The source in a value, or null: a known provider, a kind of that provider and a valid id. */
export function sourceOf(value: unknown): MusicSource | null {
  if (typeof value !== 'object' || value === null) return null
  const { provider, kind, id } = value as Record<string, unknown>
  if (typeof id !== 'string') return null
  let source: MusicSource
  if (provider === 'spotify' && isOneOf(SPOTIFY_KINDS, kind)) source = { provider, kind, id }
  else if (provider === 'youtube' && isOneOf(YOUTUBE_KINDS, kind)) source = { provider, kind, id }
  else return null
  return isValidSourceId(source) ? source : null
}

/** The same source, whatever its name: the identity of a saved item. */
export function musicKey(source: MusicSource): string {
  return `${source.provider}:${source.kind}:${source.id}`
}

// Control characters (C0, DEL, C1) and the bidirectional overrides and isolates, which could make
// a name read differently from what it is.
const HIDDEN_CHARACTERS = /[\p{Cc}\u{202a}-\u{202e}\u{2066}-\u{2069}]/gu

/** A name as it is stored: hidden characters dropped, spaces collapsed; null when empty or long. */
export function cleanMusicName(name: string): string | null {
  const cleaned = name.replace(HIDDEN_CHARACTERS, ' ').replace(/\s+/gu, ' ').trim()
  if (cleaned.length === 0 || cleaned.length > MUSIC_LIMITS.name) return null
  return cleaned
}

/** A saved item in a value, or null when anything in it is invalid. */
export function musicItemOf(value: unknown): MusicItem | null {
  const source = sourceOf(value)
  if (source === null) return null
  const { name } = value as Record<string, unknown>
  if (typeof name !== 'string' || cleanMusicName(name) !== name) return null
  return { ...source, name }
}

export interface MusicLibrary {
  items: MusicItem[]
  /** Entries in the file that are not shown (invalid, repeated or past the cap); kept in it. */
  skipped: number
  /** The settings file exists but is not readable as JSON: nothing can be saved over it. */
  unreadable: boolean
}

interface Entries {
  /** The `music.items` array as it is in the file (an absent or non-array value reads as []). */
  raw: unknown[]
  /** Positions in `raw` of the entries shown, in order. */
  shown: number[]
  items: MusicItem[]
}

function entriesOf(file: JsonObject): Entries {
  const value = sectionOf(file, 'music')['items']
  const raw = Array.isArray(value) ? (value as unknown[]) : []
  const shown: number[] = []
  const items: MusicItem[] = []
  const seen = new Set<string>()
  raw.forEach((entry, position) => {
    if (items.length >= MUSIC_LIMITS.items) return
    const item = musicItemOf(entry)
    if (item === null || seen.has(musicKey(item))) return
    seen.add(musicKey(item))
    shown.push(position)
    items.push(item)
  })
  return { raw, shown, items }
}

function libraryOf(entries: Entries, unreadable: boolean): MusicLibrary {
  return { items: entries.items, skipped: entries.raw.length - entries.items.length, unreadable }
}

/** The saved music of the vault; storage errors are passed on. */
export async function readMusicLibrary(fs: VaultFS): Promise<MusicLibrary> {
  const { file, unreadable } = await readSettingsFile(fs)
  return libraryOf(entriesOf(file), unreadable)
}

export type MusicChange =
  | { op: 'add'; item: MusicItem }
  | { op: 'rename'; key: string; name: string }
  | { op: 'remove'; key: string }
  /** To a position in the list as it is shown. */
  | { op: 'move'; key: string; to: number }

export type MusicLibraryErrorCode =
  /** The list already has as many items as it may. */
  | 'full'
  /** The same source is already saved. */
  | 'duplicate'
  /** No saved item has that key (another device removed it, say). */
  | 'not-found'
  /** The item or the name is not valid. */
  | 'invalid'
  /** The settings file is not JSON; writing would replace what is in it. */
  | 'unreadable'

export class MusicLibraryError extends Error {
  readonly code: MusicLibraryErrorCode
  constructor(code: MusicLibraryErrorCode) {
    super(`music library: ${code}`)
    this.name = 'MusicLibraryError'
    this.code = code
  }
}

export function isMusicLibraryError(
  error: unknown,
  code?: MusicLibraryErrorCode,
): error is MusicLibraryError {
  return error instanceof MusicLibraryError && (code === undefined || error.code === code)
}

/** The entries after a change, as the array to write; throws MusicLibraryError. */
function changed(entries: Entries, change: MusicChange): unknown[] {
  const { raw, shown, items } = entries
  if (change.op === 'add') {
    const item = musicItemOf(change.item)
    if (item === null) throw new MusicLibraryError('invalid')
    if (items.some((saved) => musicKey(saved) === musicKey(item))) {
      throw new MusicLibraryError('duplicate')
    }
    if (items.length >= MUSIC_LIMITS.items) throw new MusicLibraryError('full')
    return [...raw, { name: item.name, provider: item.provider, kind: item.kind, id: item.id }]
  }
  const index = items.findIndex((item) => musicKey(item) === change.key)
  const position = shown[index]
  if (position === undefined) throw new MusicLibraryError('not-found')
  switch (change.op) {
    case 'rename': {
      const name = cleanMusicName(change.name)
      if (name === null) throw new MusicLibraryError('invalid')
      // The entry keeps any field this version does not know.
      const next = [...raw]
      next[position] = { ...(raw[position] as JsonObject), name }
      return next
    }
    case 'remove':
      return raw.filter((_, at) => at !== position)
    case 'move': {
      const to = Math.max(0, Math.min(items.length - 1, Math.trunc(change.to)))
      const order = [...shown]
      order.splice(index, 1)
      order.splice(to, 0, position)
      // The shown entries take the same slots in their new order; skipped ones stay where they are.
      const next = [...raw]
      shown.forEach((slot, at) => {
        next[slot] = raw[order[at] ?? slot]
      })
      return next
    }
  }
}

/**
 * Applies one change to the saved list and returns the list as written. The write follows the
 * settings file's discipline (conditional on the version read, reapplied over a concurrent change,
 * unknown keys kept); entries that are skipped when reading stay in the file where they were. An
 * unreadable file is never written over.
 */
export async function changeMusicLibrary(fs: VaultFS, change: MusicChange): Promise<MusicLibrary> {
  return updateSettingsFile(fs, (file, unreadable) => {
    if (unreadable) throw new MusicLibraryError('unreadable')
    const items = changed(entriesOf(file), change)
    const next = { ...file, music: { ...sectionOf(file, 'music'), items } }
    return { next, result: libraryOf(entriesOf(next), false) }
  })
}
