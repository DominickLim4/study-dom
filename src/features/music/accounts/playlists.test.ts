import { describe, expect, it } from 'vitest'
import type { MusicProvider } from '@/vault'
import { MusicAccountError } from './errors'
import {
  EMPTY_LIST,
  PLAYLIST_CAP,
  filterPlaylists,
  loadMorePlaylists,
  playlistsUrl,
  type AuthorizedGet,
} from './playlists'
import { plainName, spotifyPlaylists, youtubePlaylists } from './schemas'

const UNTITLED = 'Sem nome'

/** A base62 id of 22 characters, different for each number. */
function spotifyId(n: number): string {
  return `p${String(n).padStart(21, '0')}`
}

function spotifyPage(offset: number, count: number, total: number) {
  return {
    href: 'x',
    limit: 50,
    offset,
    total,
    previous: null,
    next: offset + count < total ? 'https://api.spotify.com/v1/me/playlists?offset=next' : null,
    items: Array.from({ length: count }, (_, i) => ({
      id: spotifyId(offset + i),
      name: `Lista ${String(offset + i)}`,
      owner: { display_name: 'Pessoa', id: 'pessoa' },
      items: { href: 'x', total: 3 },
      collaborative: false,
      public: false,
    })),
  }
}

function fakeGet(answers: (url: string) => unknown): AuthorizedGet & { urls: string[] } {
  const urls: string[] = []
  const get = (_provider: MusicProvider, url: string) => {
    urls.push(url)
    return Promise.resolve(answers(url))
  }
  return Object.assign(get, { urls })
}

describe('Spotify playlists', () => {
  it('pages by offset, built by the app, never by the answer’s next link', async () => {
    const get = fakeGet((url) => {
      const offset = Number(new URL(url).searchParams.get('offset'))
      return spotifyPage(offset, Math.min(50, 70 - offset), 70)
    })
    const first = await loadMorePlaylists(get, 'spotify', EMPTY_LIST, UNTITLED)
    expect(first.playlists).toHaveLength(50)
    expect(first.next).toEqual({ offset: 50 })
    const second = await loadMorePlaylists(get, 'spotify', first, UNTITLED)
    expect(second.playlists).toHaveLength(70)
    expect(second.next).toBeNull()
    expect(get.urls).toEqual([
      'https://api.spotify.com/v1/me/playlists?limit=50&offset=0',
      'https://api.spotify.com/v1/me/playlists?limit=50&offset=50',
    ])
    // Nothing more to ask for.
    expect(await loadMorePlaylists(get, 'spotify', second, UNTITLED)).toBe(second)
    expect(get.urls).toHaveLength(2)
    expect(second.playlists[0]).toEqual({
      item: { provider: 'spotify', kind: 'playlist', id: spotifyId(0), name: 'Lista 0' },
      owner: 'Pessoa',
      count: 3,
    })
  })

  it('stops at the cap', async () => {
    const get = fakeGet((url) => {
      const offset = Number(new URL(url).searchParams.get('offset'))
      return spotifyPage(offset, 50, 10_000)
    })
    let list = EMPTY_LIST
    for (let i = 0; i < 20 && (i === 0 || list.next !== null); i++) {
      list = await loadMorePlaylists(get, 'spotify', list, UNTITLED)
    }
    expect(list.playlists).toHaveLength(PLAYLIST_CAP)
    expect(list.next).toBeNull()
    expect(list.capped).toBe(true)
    expect(get.urls).toHaveLength(PLAYLIST_CAP / 50)
  })

  it('skips entries it cannot show, and repeated ones', () => {
    const page = spotifyPlaylists(
      {
        items: [
          null,
          { id: 'short', name: 'Id inválido' },
          { id: spotifyId(1), name: 42 },
          { id: spotifyId(2), name: '  <b>Negrito</b>‮  ', owner: null, tracks: { total: 9 } },
          { id: spotifyId(3), name: '', owner: { display_name: null, id: 'dono' } },
        ],
        next: null,
        offset: 0,
        total: 5,
      },
      UNTITLED,
    )
    expect(page?.skipped).toBe(3)
    expect(page?.playlists).toEqual([
      {
        item: { provider: 'spotify', kind: 'playlist', id: spotifyId(2), name: '<b>Negrito</b>' },
        owner: null,
        count: 9,
      },
      {
        item: { provider: 'spotify', kind: 'playlist', id: spotifyId(3), name: UNTITLED },
        owner: 'dono',
        count: null,
      },
    ])
  })

  it.each([
    ['not an object', 'nope'],
    ['no items', { next: null, offset: 0, total: 0 }],
    ['items not a list', { items: {}, next: null, offset: 0, total: 0 }],
    ['too many items', { items: Array.from({ length: 51 }), next: null, offset: 0, total: 0 }],
    ['a negative offset', { items: [], next: null, offset: -1, total: 0 }],
  ])('calls a page with %s unexpected', async (_name, answer) => {
    expect(spotifyPlaylists(answer, UNTITLED)).toBeNull()
    const get = fakeGet(() => answer)
    await expect(loadMorePlaylists(get, 'spotify', EMPTY_LIST, UNTITLED)).rejects.toEqual(
      new MusicAccountError('unexpected'),
    )
  })

  it('does not loop on a page that says there is more but sends nothing', async () => {
    const get = fakeGet(() => ({ items: [], next: 'x', offset: 0, total: 100 }))
    const list = await loadMorePlaylists(get, 'spotify', EMPTY_LIST, UNTITLED)
    expect(list).toMatchObject({ loaded: true, playlists: [], next: null })
  })
})

describe('YouTube playlists', () => {
  const yt = (n: number) => `PL${String(n).padStart(30, '0')}`

  it('pages by a checked page token', async () => {
    const get = fakeGet((url) => {
      const token = new URL(url).searchParams.get('pageToken')
      return {
        kind: 'youtube#playlistListResponse',
        pageInfo: { totalResults: 2, resultsPerPage: 1 },
        ...(token === null ? { nextPageToken: 'CAEQAA' } : {}),
        items: [
          {
            id: yt(token === null ? 1 : 2),
            snippet: { title: token === null ? 'Estudo' : 'Foco', channelTitle: 'Canal' },
            contentDetails: { itemCount: 12 },
          },
        ],
      }
    })
    const first = await loadMorePlaylists(get, 'youtube', EMPTY_LIST, UNTITLED)
    expect(first.next).toEqual({ pageToken: 'CAEQAA' })
    const second = await loadMorePlaylists(get, 'youtube', first, UNTITLED)
    expect(second.playlists.map((entry) => entry.item.name)).toEqual(['Estudo', 'Foco'])
    expect(second.playlists[0]).toMatchObject({ owner: 'Canal', count: 12 })
    expect(get.urls).toEqual([
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet%2CcontentDetails&mine=true&maxResults=50',
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet%2CcontentDetails&mine=true&maxResults=50&pageToken=CAEQAA',
    ])
  })

  it.each([
    ['another kind', { kind: 'youtube#videoListResponse', items: [] }],
    [
      'a page token of other characters',
      {
        kind: 'youtube#playlistListResponse',
        items: [],
        nextPageToken: '../../x?y',
      },
    ],
    ['no items', { kind: 'youtube#playlistListResponse' }],
  ])('calls a page with %s unexpected', async (_name, answer) => {
    expect(youtubePlaylists(answer, UNTITLED)).toBeNull()
    await expect(
      loadMorePlaylists(
        fakeGet(() => answer),
        'youtube',
        EMPTY_LIST,
        UNTITLED,
      ),
    ).rejects.toEqual(new MusicAccountError('unexpected'))
  })

  it('skips an entry whose id could break out of the player address', () => {
    const page = youtubePlaylists(
      {
        kind: 'youtube#playlistListResponse',
        items: [
          { id: 'PL"><script>alert(1)</script>', snippet: { title: 'x' } },
          { id: yt(3), snippet: { title: 'Ok' } },
        ],
      },
      UNTITLED,
    )
    expect(page?.skipped).toBe(1)
    expect(page?.playlists.map((entry) => entry.item.id)).toEqual([yt(3)])
  })
})

describe('names and the filter', () => {
  it('cuts long names and drops hidden characters', () => {
    expect(plainName('a'.repeat(200))).toBe('a'.repeat(80))
    expect(plainName(`${'a'.repeat(79)}😀`)).toBe('a'.repeat(79))
    expect(plainName('\u0000⁦ \t ')).toBeNull()
  })

  it('filters by name or owner, ignoring case and accents', () => {
    const page = spotifyPlaylists(spotifyPage(0, 3, 3), UNTITLED)
    const lists = page?.playlists ?? []
    expect(filterPlaylists(lists, '  ')).toBe(lists)
    expect(filterPlaylists(lists, 'LISTA 1').map((entry) => entry.item.name)).toEqual(['Lista 1'])
    expect(filterPlaylists(lists, 'péssoa')).toHaveLength(3)
    expect(filterPlaylists(lists, 'nada')).toEqual([])
  })

  it('builds the first page’s address without a cursor', () => {
    expect(playlistsUrl('spotify', null)).toBe(
      'https://api.spotify.com/v1/me/playlists?limit=50&offset=0',
    )
  })
})
