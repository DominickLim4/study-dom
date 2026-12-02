import { SPOTIFY_KINDS, isValidSourceId, type MusicSource, type SpotifyKind } from '@/vault'

// Recognizes a pasted link to music: Spotify (open.spotify.com URLs and spotify: URIs) and YouTube
// or YouTube Music (playlists and videos). Only the provider, the kind and an id that passes the
// provider's strict pattern come out of it; nothing else of the pasted text is ever used, and the
// player's address is built by the app from those three parts alone (see embed.ts).

export type LinkRejection =
  /** Nothing was pasted. */
  | 'empty'
  /** Longer than any real link. */
  | 'too-long'
  /** Not a web address or a spotify: URI. */
  | 'not-a-link'
  /** An address of some other site. */
  | 'unknown-service'
  /** A Spotify or YouTube address, but not of something that can be played here. */
  | 'unsupported'
  /** A shortened link (spotify.link): only the provider can expand it. */
  | 'short-link'
  /** The kind is right but the id is not a valid one. */
  | 'invalid-id'

export type LinkResult = { ok: true; source: MusicSource } | { ok: false; reason: LinkRejection }

/** Longer than any share link of either service, with its tracking parameters. */
export const MAX_LINK_LENGTH = 2048

const SPOTIFY_HOSTS = new Set(['open.spotify.com', 'play.spotify.com'])
const SPOTIFY_SHORT_HOSTS = new Set(['spotify.link', 'spotify.app.link'])
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'www.youtube-nocookie.com',
])
const YOUTU_BE = 'youtu.be'
/** Locale segments Spotify puts before the kind: /intl-pt/, /intl-pt-BR/. */
const SPOTIFY_LOCALE = /^intl-[a-z]{2}(-[A-Za-z]{2,4})?$/

const reject = (reason: LinkRejection): LinkResult => ({ ok: false, reason })

function accept(source: MusicSource): LinkResult {
  return isValidSourceId(source) ? { ok: true, source } : reject('invalid-id')
}

function isSpotifyKind(value: string | undefined): value is SpotifyKind {
  return value !== undefined && (SPOTIFY_KINDS as readonly string[]).includes(value)
}

function spotifyUri(text: string): LinkResult {
  // spotify:playlist:<id>; the older spotify:user:<name>:playlist:<id> is not accepted.
  const parts = text.split(':')
  if (parts.length !== 3) return reject('unsupported')
  const [, kind, id = ''] = parts
  if (!isSpotifyKind(kind)) return reject('unsupported')
  return accept({ provider: 'spotify', kind, id })
}

function spotifyPath(segments: string[]): LinkResult {
  let rest = segments
  if (rest[0] !== undefined && SPOTIFY_LOCALE.test(rest[0])) rest = rest.slice(1)
  if (rest[0] === 'embed') rest = rest.slice(1)
  const [kind, id, ...more] = rest
  if (!isSpotifyKind(kind) || id === undefined || more.length > 0) return reject('unsupported')
  return accept({ provider: 'spotify', kind, id })
}

/** A playlist id from `list=`, or null; mixes made on the fly (RD…) are left to the video. */
function playlistParam(url: URL): string | null {
  const list = url.searchParams.get('list')
  if (list === null || list.startsWith('RD')) return null
  return list
}

function youtubeVideo(id: string, url: URL): LinkResult {
  const list = playlistParam(url)
  if (list !== null) return accept({ provider: 'youtube', kind: 'playlist', id: list })
  return accept({ provider: 'youtube', kind: 'video', id })
}

function youtubePath(segments: string[], url: URL): LinkResult {
  const [first, second, ...more] = segments
  if (more.length > 0) return reject('unsupported')
  if (first === 'playlist' && second === undefined) {
    const list = url.searchParams.get('list')
    return list === null
      ? reject('unsupported')
      : accept({ provider: 'youtube', kind: 'playlist', id: list })
  }
  if (first === 'watch' && second === undefined) {
    const v = url.searchParams.get('v')
    if (v !== null) return youtubeVideo(v, url)
    const list = playlistParam(url)
    return list === null
      ? reject('unsupported')
      : accept({ provider: 'youtube', kind: 'playlist', id: list })
  }
  if (first === 'embed' && second === 'videoseries') {
    const list = url.searchParams.get('list')
    return list === null
      ? reject('unsupported')
      : accept({ provider: 'youtube', kind: 'playlist', id: list })
  }
  if ((first === 'embed' || first === 'shorts' || first === 'live') && second !== undefined) {
    return youtubeVideo(second, url)
  }
  return reject('unsupported')
}

/** The address in the text, if it is one; a bare host (open.spotify.com/…) is read as https. */
function parseUrl(text: string): URL | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return url
}

/**
 * Path segments, or null when one of them hides a slash, a backslash or a dot segment behind
 * percent-encoding: such a path is never what a share button produces.
 */
function segmentsOf(url: URL): string[] | null {
  const segments = url.pathname.split('/').filter((segment) => segment.length > 0)
  for (const segment of segments) {
    if (/%(2f|5c|2e)/i.test(segment) || segment === '.' || segment === '..') return null
  }
  return segments
}

/** What a pasted text points at, or why it cannot be played. */
export function recognizeLink(input: string): LinkResult {
  if (input.length > MAX_LINK_LENGTH) return reject('too-long')
  const text = input.trim()
  if (text.length === 0) return reject('empty')
  if (/\s/.test(text)) return reject('not-a-link')
  if (text.toLowerCase().startsWith('spotify:')) return spotifyUri(text)
  const url = parseUrl(text)
  if (url === null) return reject('not-a-link')
  const host = url.hostname.toLowerCase()
  const known =
    SPOTIFY_HOSTS.has(host) ||
    SPOTIFY_SHORT_HOSTS.has(host) ||
    YOUTUBE_HOSTS.has(host) ||
    host === YOUTU_BE
  if (!known) return reject('unknown-service')
  // A user name, a password or a port never appear in a share link; refuse rather than guess.
  if (url.username !== '' || url.password !== '' || url.port !== '') return reject('unsupported')
  if (SPOTIFY_SHORT_HOSTS.has(host)) return reject('short-link')
  const segments = segmentsOf(url)
  if (segments === null) return reject('unsupported')
  if (SPOTIFY_HOSTS.has(host)) return spotifyPath(segments)
  if (host === YOUTU_BE) {
    const [id, ...more] = segments
    if (id === undefined || more.length > 0) return reject('unsupported')
    return youtubeVideo(id, url)
  }
  return youtubePath(segments, url)
}
