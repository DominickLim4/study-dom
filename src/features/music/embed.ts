import { isValidSourceId, type MusicProvider, type MusicSource } from '@/vault'

// The providers' embedded players: the address of each, built from a validated source only, and
// the messages the app exchanges with them over postMessage. No provider script is ever loaded
// into the app's page; the players run in their own cross-origin frames. The message formats were
// checked in Chromium and WebKit on 2026-12-02 (experiment M0): YouTube's `enablejsapi` protocol
// and the one Spotify's embed speaks with its iframe API. A player that never says it is ready
// is still usable through its own controls; the app just shows no play/pause of its own.

/** Where each player is loaded from; also the only origin a message is accepted from. */
export const PLAYER_ORIGINS: Record<MusicProvider, string> = {
  spotify: 'https://open.spotify.com',
  // The privacy-enhanced host: no cookies until the person plays something.
  youtube: 'https://www.youtube-nocookie.com',
}

/** The frame's `allow` list: what the providers' own embed snippets ask for. */
export const PLAYER_ALLOW: Record<MusicProvider, string> = {
  spotify: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
  youtube: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
}

/**
 * YouTube identifies the embedding site by the Referer header and refuses to play without it
 * (error 153); this policy sends the app's origin only, never the path or the hash.
 */
export const PLAYER_REFERRER_POLICY = 'strict-origin-when-cross-origin'

/** The app's own origin as YouTube's `origin` parameter wants it; null when it is not http(s). */
function originParam(appOrigin: string): string | null {
  try {
    const url = new URL(appOrigin)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null
  } catch {
    return null
  }
}

/**
 * The player's address for a source. The id is checked again here, so a source that did not come
 * through link recognition or the settings reader still cannot become some other address.
 */
export function embedUrl(source: MusicSource, appOrigin: string): string {
  if (!isValidSourceId(source)) throw new TypeError('invalid music source')
  const id = encodeURIComponent(source.id)
  if (source.provider === 'spotify') {
    return `${PLAYER_ORIGINS.spotify}/embed/${source.kind}/${id}`
  }
  const url =
    source.kind === 'video'
      ? new URL(`/embed/${id}`, PLAYER_ORIGINS.youtube)
      : new URL('/embed', PLAYER_ORIGINS.youtube)
  if (source.kind === 'playlist') {
    url.searchParams.set('listType', 'playlist')
    url.searchParams.set('list', source.id)
  }
  url.searchParams.set('enablejsapi', '1')
  const origin = originParam(appOrigin)
  if (origin !== null) url.searchParams.set('origin', origin)
  url.searchParams.set('playsinline', '1')
  return url.href
}

/**
 * A YouTube source's own page on YouTube, for the browser: where the app cannot play it (the app
 * on a Mac). Built from the checked id only, as the player's address is.
 */
export function youtubePageUrl(source: MusicSource): string {
  if (source.provider !== 'youtube' || !isValidSourceId(source)) {
    throw new TypeError('invalid YouTube source')
  }
  const url = new URL('https://www.youtube.com/')
  if (source.kind === 'playlist') {
    url.pathname = '/playlist'
    url.searchParams.set('list', source.id)
  } else {
    url.pathname = '/watch'
    url.searchParams.set('v', source.id)
  }
  return url.href
}

export type PlayerState = 'idle' | 'playing' | 'paused' | 'buffering' | 'ended'

export type PlayerEvent = { type: 'ready' } | { type: 'state'; state: PlayerState }

/** YouTube's message strings are small; a huge one is not from the player we talk to. */
const MAX_MESSAGE_LENGTH = 256 * 1024

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

const YOUTUBE_STATES: Record<number, PlayerState> = {
  [-1]: 'idle',
  0: 'ended',
  1: 'playing',
  2: 'paused',
  3: 'buffering',
  5: 'idle',
}

function youtubeState(value: unknown): PlayerEvent | null {
  if (typeof value !== 'number') return null
  const state = YOUTUBE_STATES[value]
  return state === undefined ? null : { type: 'state', state }
}

function readYoutube(data: unknown): PlayerEvent | null {
  if (typeof data !== 'string' || data.length > MAX_MESSAGE_LENGTH) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return null
  }
  const message = record(parsed)
  if (message === null) return null
  switch (message['event']) {
    case 'onReady':
    case 'initialDelivery':
      return { type: 'ready' }
    case 'onStateChange':
      return youtubeState(message['info'])
    case 'infoDelivery':
      return youtubeState(record(message['info'])?.['playerState'])
    default:
      return null
  }
}

function readSpotify(data: unknown): PlayerEvent | null {
  const message = record(data)
  if (message === null) return null
  switch (message['type']) {
    case 'ready':
      return { type: 'ready' }
    case 'playback_started':
      return { type: 'state', state: 'playing' }
    case 'playback_update': {
      const payload = record(message['payload'])
      if (payload === null || typeof payload['isPaused'] !== 'boolean') return null
      if (payload['isBuffering'] === true) return { type: 'state', state: 'buffering' }
      return { type: 'state', state: payload['isPaused'] ? 'paused' : 'playing' }
    }
    default:
      return null
  }
}

/**
 * What a message from a player says, or null. The caller has already checked that the message
 * came from the frame it loaded (its window) and from PLAYER_ORIGINS[provider].
 */
export function readPlayerMessage(provider: MusicProvider, data: unknown): PlayerEvent | null {
  return provider === 'youtube' ? readYoutube(data) : readSpotify(data)
}

/** Sent until the player answers: YouTube only talks to a page that said it listens. */
export function handshakeMessage(provider: MusicProvider): unknown {
  return provider === 'youtube'
    ? JSON.stringify({ event: 'listening', id: 1, channel: 'widget' })
    : null
}

export type PlayerCommand = 'play' | 'pause'

export function commandMessage(provider: MusicProvider, command: PlayerCommand): unknown {
  if (provider === 'youtube') {
    const func = command === 'play' ? 'playVideo' : 'pauseVideo'
    return JSON.stringify({ event: 'command', func, args: [], id: 1, channel: 'widget' })
  }
  return { command: command === 'play' ? 'resume' : 'pause' }
}
