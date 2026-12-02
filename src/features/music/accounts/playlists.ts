import type { MusicProvider } from '@/vault'
import { MusicAccountError } from './errors'
import { GOOGLE, SPOTIFY } from './providers'
import { spotifyPlaylists, youtubePlaylists, type AccountPlaylist } from './schemas'

// The person's playlists, a page at a time, up to a cap. The next page's address is built by the
// app (Spotify: an offset; YouTube: a page token checked by the schema), never taken from the
// provider's answer, so an authorized request only ever goes to the two addresses below.

/** At most this many playlists are listed; "Carregar mais" stops there. */
export const PLAYLIST_CAP = 500
const PAGE_SIZE = 50

/** Where the next page starts: an offset (Spotify) or a page token (YouTube). */
export type PlaylistCursor = { offset: number } | { pageToken: string } | null

export interface PlaylistList {
  /** At least one page was read. */
  loaded: boolean
  playlists: AccountPlaylist[]
  /** The next page to ask for; null when there is none or the cap was reached. */
  next: PlaylistCursor
  /** Entries the provider sent that could not be shown. */
  skipped: number
  /** The cap stopped the list before its end. */
  capped: boolean
}

export const EMPTY_LIST: PlaylistList = {
  loaded: false,
  playlists: [],
  next: null,
  skipped: 0,
  capped: false,
}

export type AuthorizedGet = (provider: MusicProvider, url: string) => Promise<unknown>

export function playlistsUrl(provider: MusicProvider, cursor: PlaylistCursor): string {
  if (provider === 'spotify') {
    const url = new URL('me/playlists', SPOTIFY.api)
    url.searchParams.set('limit', String(PAGE_SIZE))
    url.searchParams.set(
      'offset',
      String(cursor !== null && 'offset' in cursor ? cursor.offset : 0),
    )
    return url.href
  }
  const url = new URL('playlists', GOOGLE.api)
  url.searchParams.set('part', 'snippet,contentDetails')
  url.searchParams.set('mine', 'true')
  url.searchParams.set('maxResults', String(PAGE_SIZE))
  if (cursor !== null && 'pageToken' in cursor) url.searchParams.set('pageToken', cursor.pageToken)
  return url.href
}

/**
 * The list so far with the next page added. `untitled` names a playlist that has no name.
 * Rejects with a MusicAccountError ('unexpected' for an answer of another shape).
 */
export async function loadMorePlaylists(
  get: AuthorizedGet,
  provider: MusicProvider,
  list: PlaylistList,
  untitled: string,
): Promise<PlaylistList> {
  if (list.loaded && list.next === null) return list
  const value = await get(provider, playlistsUrl(provider, list.next))
  let page: { playlists: AccountPlaylist[]; skipped: number }
  let next: PlaylistCursor
  if (provider === 'spotify') {
    const read = spotifyPlaylists(value, untitled)
    if (read === null) throw new MusicAccountError('unexpected')
    page = read
    const fetched = read.playlists.length + read.skipped
    next = read.more && fetched > 0 ? { offset: read.offset + fetched } : null
  } else {
    const read = youtubePlaylists(value, untitled)
    if (read === null) throw new MusicAccountError('unexpected')
    page = read
    next = read.nextPageToken === null ? null : { pageToken: read.nextPageToken }
  }
  const seen = new Set(list.playlists.map((entry) => entry.item.id))
  const fresh = page.playlists.filter((entry) => {
    if (seen.has(entry.item.id)) return false
    seen.add(entry.item.id)
    return true
  })
  const all = [...list.playlists, ...fresh]
  const capped = all.length >= PLAYLIST_CAP && next !== null
  return {
    loaded: true,
    playlists: all.slice(0, PLAYLIST_CAP),
    next: all.length >= PLAYLIST_CAP ? null : next,
    skipped: list.skipped + page.skipped,
    capped: capped || all.length > PLAYLIST_CAP,
  }
}

/** The playlists whose name or owner contains the filter, ignoring case and accents. */
export function filterPlaylists(playlists: AccountPlaylist[], filter: string): AccountPlaylist[] {
  const fold = (text: string) =>
    text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR')
  const wanted = fold(filter.trim())
  if (wanted === '') return playlists
  return playlists.filter(
    (entry) => fold(entry.item.name).includes(wanted) || fold(entry.owner ?? '').includes(wanted),
  )
}
