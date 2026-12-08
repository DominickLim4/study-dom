import { describe, expect, it } from 'vitest'
import type { MusicSource } from '@/vault'
import {
  PLAYER_ORIGINS,
  commandMessage,
  embedUrl,
  handshakeMessage,
  readPlayerMessage,
  youtubePageUrl,
} from './embed'

const APP = 'https://dominicklim4.github.io'
const SP = '37i9dQZF1DXcBWIGoYBM5M'

describe('embedUrl', () => {
  it.each<[MusicSource, string]>([
    [
      { provider: 'spotify', kind: 'playlist', id: SP },
      `https://open.spotify.com/embed/playlist/${SP}`,
    ],
    [
      { provider: 'spotify', kind: 'episode', id: SP },
      `https://open.spotify.com/embed/episode/${SP}`,
    ],
    [
      { provider: 'youtube', kind: 'video', id: 'M7lc1UVf-VE' },
      'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?enablejsapi=1&origin=https%3A%2F%2Fdominicklim4.github.io&playsinline=1',
    ],
    [
      { provider: 'youtube', kind: 'playlist', id: 'PL6NdkXsPL07Il2hEQGcLI4dg_LTg7xA2L' },
      'https://www.youtube-nocookie.com/embed?listType=playlist&list=PL6NdkXsPL07Il2hEQGcLI4dg_LTg7xA2L&enablejsapi=1&origin=https%3A%2F%2Fdominicklim4.github.io&playsinline=1',
    ],
  ])('%j', (source, url) => {
    expect(embedUrl(source, `${APP}/study-dom/#/notas`)).toBe(url)
  })

  it('always lands on the provider it names', () => {
    const youtube = new URL(
      embedUrl({ provider: 'youtube', kind: 'video', id: 'a_b-c_d-e_f' }, APP),
    )
    expect(youtube.origin).toBe(PLAYER_ORIGINS.youtube)
    expect(youtube.pathname).toBe('/embed/a_b-c_d-e_f')
  })

  it('refuses a source whose id is not valid, wherever it came from', () => {
    const forged = [
      { provider: 'spotify', kind: 'playlist', id: '../../evil.example/x' },
      { provider: 'spotify', kind: 'playlist', id: `${SP}?x` },
      { provider: 'youtube', kind: 'video', id: '//evil.example' },
      { provider: 'youtube', kind: 'playlist', id: 'PL&origin=evil' },
    ] as MusicSource[]
    for (const source of forged) expect(() => embedUrl(source, APP)).toThrow(TypeError)
  })

  it('leaves out an origin that is not a web origin', () => {
    const url = new URL(
      embedUrl({ provider: 'youtube', kind: 'video', id: 'M7lc1UVf-VE' }, 'about:blank'),
    )
    expect(url.searchParams.has('origin')).toBe(false)
    expect(url.searchParams.get('enablejsapi')).toBe('1')
  })
})

describe('player messages', () => {
  const yt = (value: unknown) => readPlayerMessage('youtube', JSON.stringify(value))

  it('reads what the YouTube player says', () => {
    expect(yt({ event: 'onReady', id: 1, channel: 'widget' })).toEqual({ type: 'ready' })
    expect(yt({ event: 'initialDelivery', info: {} })).toEqual({ type: 'ready' })
    expect(yt({ event: 'infoDelivery', info: { playerState: 1 } })).toEqual({
      type: 'state',
      state: 'playing',
    })
    expect(yt({ event: 'infoDelivery', info: { playerState: 2 } })).toMatchObject({
      state: 'paused',
    })
    expect(yt({ event: 'infoDelivery', info: { playerState: 3 } })).toMatchObject({
      state: 'buffering',
    })
    expect(yt({ event: 'infoDelivery', info: { playerState: 0 } })).toMatchObject({
      state: 'ended',
    })
    expect(yt({ event: 'infoDelivery', info: { playerState: -1 } })).toMatchObject({
      state: 'idle',
    })
    expect(yt({ event: 'onStateChange', info: 1 })).toMatchObject({ state: 'playing' })
    expect(yt({ event: 'infoDelivery', info: { currentTime: 3 } })).toBeNull()
    expect(yt({ event: 'infoDelivery', info: { playerState: 42 } })).toBeNull()
    expect(yt({ event: 'onError', info: 153 })).toBeNull()
    expect(readPlayerMessage('youtube', 'not json')).toBeNull()
    expect(readPlayerMessage('youtube', { event: 'onReady' })).toBeNull()
    expect(readPlayerMessage('youtube', JSON.stringify([1]))).toBeNull()
    expect(readPlayerMessage('youtube', `"${'x'.repeat(300_000)}"`)).toBeNull()
  })

  it('reads what the Spotify player says', () => {
    expect(readPlayerMessage('spotify', { type: 'ready' })).toEqual({ type: 'ready' })
    expect(readPlayerMessage('spotify', { type: 'playback_started', payload: {} })).toMatchObject({
      state: 'playing',
    })
    const update = (payload: unknown) =>
      readPlayerMessage('spotify', { type: 'playback_update', payload })
    expect(update({ isPaused: false, isBuffering: false })).toMatchObject({ state: 'playing' })
    expect(update({ isPaused: true, isBuffering: false })).toMatchObject({ state: 'paused' })
    expect(update({ isPaused: false, isBuffering: true })).toMatchObject({ state: 'buffering' })
    expect(update({ isPaused: 'no' })).toBeNull()
    expect(update(null)).toBeNull()
    expect(readPlayerMessage('spotify', JSON.stringify({ type: 'ready' }))).toBeNull()
    expect(readPlayerMessage('spotify', null)).toBeNull()
  })

  it('speaks each player’s commands', () => {
    expect(JSON.parse(handshakeMessage('youtube') as string)).toEqual({
      event: 'listening',
      id: 1,
      channel: 'widget',
    })
    expect(handshakeMessage('spotify')).toBeNull()
    expect(JSON.parse(commandMessage('youtube', 'play') as string)).toMatchObject({
      event: 'command',
      func: 'playVideo',
    })
    expect(JSON.parse(commandMessage('youtube', 'pause') as string)).toMatchObject({
      func: 'pauseVideo',
    })
    expect(commandMessage('spotify', 'play')).toEqual({ command: 'resume' })
    expect(commandMessage('spotify', 'pause')).toEqual({ command: 'pause' })
  })
})

describe("a YouTube source's own page", () => {
  it('is the video or the playlist on youtube.com, from the checked id only', () => {
    expect(youtubePageUrl({ provider: 'youtube', kind: 'video', id: 'M7lc1UVf-VE' })).toBe(
      'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    )
    expect(
      youtubePageUrl({
        provider: 'youtube',
        kind: 'playlist',
        id: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG',
      }),
    ).toBe('https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG')
  })

  it('is refused for an id that did not pass the checks, and for another service', () => {
    expect(() => youtubePageUrl({ provider: 'youtube', kind: 'video', id: 'x"><script>' })).toThrow(
      TypeError,
    )
    expect(() =>
      youtubePageUrl({ provider: 'spotify', kind: 'track', id: '4uLU6hMCjMI75M1A2tKUQC' }),
    ).toThrow(TypeError)
  })
})
