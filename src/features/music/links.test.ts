import { describe, expect, it } from 'vitest'
import type { MusicSource } from '@/vault'
import { MAX_LINK_LENGTH, recognizeLink, type LinkRejection } from './links'

const SP = '37i9dQZF1DXcBWIGoYBM5M'
const VIDEO = 'M7lc1UVf-VE'
const LIST = 'PL6NdkXsPL07Il2hEQGcLI4dg_LTg7xA2L'
const ALBUM_LIST = 'OLAK5uy_kDlzRK3FAnMw8Ty-ASD1W0OSCPvyNr7wE'

const spotify = (kind: Extract<MusicSource, { provider: 'spotify' }>['kind']): MusicSource => ({
  provider: 'spotify',
  kind,
  id: SP,
})
const video: MusicSource = { provider: 'youtube', kind: 'video', id: VIDEO }
const playlist = (id = LIST): MusicSource => ({ provider: 'youtube', kind: 'playlist', id })

describe('recognizeLink: accepted', () => {
  it.each<[string, MusicSource]>([
    [`https://open.spotify.com/playlist/${SP}`, spotify('playlist')],
    [`https://open.spotify.com/playlist/${SP}?si=abc123&utm_source=copy-link`, spotify('playlist')],
    [`https://open.spotify.com/intl-pt/album/${SP}?si=x`, spotify('album')],
    [`https://open.spotify.com/intl-pt-BR/track/${SP}`, spotify('track')],
    [`https://open.spotify.com/artist/${SP}/`, spotify('artist')],
    [`https://open.spotify.com/episode/${SP}#t=10`, spotify('episode')],
    [`https://open.spotify.com/show/${SP}`, spotify('show')],
    [`https://open.spotify.com/embed/playlist/${SP}?utm_source=generator`, spotify('playlist')],
    [`open.spotify.com/playlist/${SP}`, spotify('playlist')],
    [`  https://OPEN.SPOTIFY.COM/playlist/${SP}  `, spotify('playlist')],
    [`spotify:playlist:${SP}`, spotify('playlist')],
    [`spotify:track:${SP}`, spotify('track')],
    [`https://www.youtube.com/watch?v=${VIDEO}`, video],
    [`https://youtube.com/watch?v=${VIDEO}&t=42s`, video],
    [`https://m.youtube.com/watch?v=${VIDEO}`, video],
    [`https://youtu.be/${VIDEO}?si=share`, video],
    [`https://www.youtube.com/embed/${VIDEO}`, video],
    [`https://www.youtube.com/shorts/${VIDEO}`, video],
    [`https://music.youtube.com/watch?v=${VIDEO}&feature=share`, video],
    [`https://www.youtube.com/playlist?list=${LIST}`, playlist()],
    [`https://music.youtube.com/playlist?list=${ALBUM_LIST}`, playlist(ALBUM_LIST)],
    [`https://www.youtube.com/watch?v=${VIDEO}&list=${LIST}&index=3`, playlist()],
    [`https://youtu.be/${VIDEO}?list=${LIST}`, playlist()],
    [`https://music.youtube.com/watch?v=${VIDEO}&list=RDAMVM${VIDEO}`, video],
    [`https://www.youtube.com/embed/videoseries?list=${LIST}`, playlist()],
    [`https://www.youtube-nocookie.com/embed/${VIDEO}`, video],
  ])('%s', (input, source) => {
    expect(recognizeLink(input)).toEqual({ ok: true, source })
  })
})

describe('recognizeLink: refused', () => {
  it.each<[string, LinkRejection]>([
    ['', 'empty'],
    ['   ', 'empty'],
    ['x'.repeat(MAX_LINK_LENGTH + 1), 'too-long'],
    [`https://open.spotify.com/playlist/${SP}?q=${'a'.repeat(MAX_LINK_LENGTH)}`, 'too-long'],
    ['lo-fi para estudar', 'not-a-link'],
    [`ouça https://open.spotify.com/playlist/${SP}`, 'not-a-link'],
    ['javascript:alert(1)//open.spotify.com/playlist/x', 'not-a-link'],
    ['data:text/html,<script>alert(1)</script>', 'not-a-link'],
    [`file:///open.spotify.com/playlist/${SP}`, 'not-a-link'],
    ['https://', 'not-a-link'],
    [`https://evil.example/playlist/${SP}`, 'unknown-service'],
    [`https://open.spotify.com.evil.example/playlist/${SP}`, 'unknown-service'],
    [`https://open.spotify.com@evil.example/playlist/${SP}`, 'unknown-service'],
    [`https://evil.example/?u=https://open.spotify.com/playlist/${SP}`, 'unknown-service'],
    [`https://openspotify.com/playlist/${SP}`, 'unknown-service'],
    [`https://youtube.com.evil.example/watch?v=${VIDEO}`, 'unknown-service'],
    [`https://xn--youtube-9ya.com/watch?v=${VIDEO}`, 'unknown-service'],
    [`https://user:pass@open.spotify.com/playlist/${SP}`, 'unsupported'],
    [`https://evil@www.youtube.com/watch?v=${VIDEO}`, 'unsupported'],
    [`https://open.spotify.com:8443/playlist/${SP}`, 'unsupported'],
    [`https://open.spotify.com/playlist%2F${SP}`, 'unsupported'],
    [`https://open.spotify.com/playlist/..%2F..%2Fevil`, 'unsupported'],
    [`https://www.youtube.com/embed/%2e%2e`, 'unsupported'],
    [`https://open.spotify.com/user/someone/playlist/${SP}`, 'unsupported'],
    [`https://open.spotify.com/playlist/${SP}/extra`, 'unsupported'],
    [`https://open.spotify.com/collection/tracks`, 'unsupported'],
    [`https://open.spotify.com/`, 'unsupported'],
    [`spotify:user:someone:playlist:${SP}`, 'unsupported'],
    [`spotify:audiobook:${SP}`, 'unsupported'],
    [`https://spotify.link/AbCdEf`, 'short-link'],
    [`https://www.youtube.com/@LofiGirl`, 'unsupported'],
    [`https://www.youtube.com/results?search_query=lofi`, 'unsupported'],
    [`https://www.youtube.com/watch`, 'unsupported'],
    [`https://youtu.be/`, 'unsupported'],
    [`https://open.spotify.com/playlist/${SP.slice(1)}`, 'invalid-id'],
    [`https://open.spotify.com/playlist/${SP}%22onload%3D`, 'invalid-id'],
    [`spotify:track:${SP}<`, 'invalid-id'],
    [`https://www.youtube.com/watch?v=${VIDEO}x`, 'invalid-id'],
    [`https://www.youtube.com/watch?v=abc"><img`, 'invalid-id'],
    [`https://www.youtube.com/watch?v=${VIDEO}%26autoplay%3D1`, 'invalid-id'],
    [`https://www.youtube.com/playlist?list=WL`, 'invalid-id'],
    [`https://www.youtube.com/playlist?list=PL/../../evil`, 'invalid-id'],
    [`https://youtu.be/${VIDEO}/../../x`, 'invalid-id'],
  ])('%s → %s', (input, reason) => {
    expect(recognizeLink(input)).toEqual({ ok: false, reason })
  })

  it('takes a huge input without trouble', () => {
    const huge = `https://open.spotify.com/playlist/${SP}`.repeat(200_000)
    const started = performance.now()
    expect(recognizeLink(huge)).toEqual({ ok: false, reason: 'too-long' })
    expect(performance.now() - started).toBeLessThan(50)
  })
})
