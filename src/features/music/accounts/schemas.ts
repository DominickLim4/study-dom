import { z } from 'zod'
import { cleanMusicName, MUSIC_LIMITS, sourceOf, type MusicItem } from '@/vault'

// What the app accepts from the providers. Every response is checked here before anything of it
// is used; a response of another shape is "unexpected" and nothing of it is kept. Names coming
// from a provider are plain text, cleaned like the names the person types (hidden characters out,
// spaces collapsed) and cut to the same length; ids pass the same check as a pasted link's.

/** Spotify's token endpoint, on a code exchange or a refresh. */
export const spotifyTokenSchema = z.object({
  access_token: z.string().min(1).max(4096),
  token_type: z.string().regex(/^bearer$/i),
  expires_in: z.number().int().positive().max(86_400),
  // A refresh may or may not send a new refresh token; when it does, it replaces the old one.
  refresh_token: z.string().min(1).max(4096).optional(),
  scope: z.string().max(2048).optional(),
})
export type SpotifyToken = z.infer<typeof spotifyTokenSchema>

/** An OAuth error body (RFC 6749 §5.2): only the code is read, never the description. */
export const oauthErrorSchema = z.object({ error: z.string().max(64) })

const spotifyCountSchema = z.object({ total: z.number().int().nonnegative() }).nullable()

const spotifyPlaylistSchema = z.object({
  id: z.string(),
  name: z.string(),
  owner: z
    .object({ display_name: z.string().nullable().optional(), id: z.string().optional() })
    .nullable()
    .optional(),
  // February 2026: `tracks` is deprecated in favour of `items`; either may carry the count.
  items: spotifyCountSchema.optional(),
  tracks: spotifyCountSchema.optional(),
})

/** GET /v1/me/playlists: a page of simplified playlists. */
export const spotifyPlaylistPageSchema = z.object({
  items: z.array(z.unknown()).max(50),
  next: z.string().nullable(),
  offset: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
})

const youtubePlaylistSchema = z.object({
  id: z.string(),
  snippet: z.object({ title: z.string(), channelTitle: z.string().optional() }),
  contentDetails: z.object({ itemCount: z.number().int().nonnegative() }).optional(),
})

/** GET /youtube/v3/playlists?mine=true: a page of playlists. */
export const youtubePlaylistPageSchema = z.object({
  kind: z.literal('youtube#playlistListResponse'),
  items: z.array(z.unknown()).max(50),
  nextPageToken: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,256}$/)
    .optional(),
  pageInfo: z.object({ totalResults: z.number().int().nonnegative() }).partial().optional(),
})

/** Google's API error body: the reasons, never the message. */
export const googleErrorSchema = z.object({
  error: z.object({
    errors: z.array(z.object({ reason: z.string().max(128) }).partial()).optional(),
  }),
})

/** A playlist of the person's account, ready to be played or saved. */
export interface AccountPlaylist {
  item: MusicItem & { kind: 'playlist' }
  /** Who made it, as the provider names them; null when not given. */
  owner: string | null
  /** How many items it has, when the provider says. */
  count: number | null
}

/** A provider's text as a name: cleaned, cut to the saved names' length, null when empty. */
export function plainName(text: string): string | null {
  const collapsed = text
    .slice(0, MUSIC_LIMITS.name * 8)
    .replace(/[\p{Cc}\u{202a}-\u{202e}\u{2066}-\u{2069}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  let cut = collapsed.slice(0, MUSIC_LIMITS.name)
  // Never leave half of a surrogate pair at the end.
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1)
  return cleanMusicName(cut)
}

function playlist(
  provider: 'spotify' | 'youtube',
  id: string,
  title: string,
  owner: string | null | undefined,
  count: number | null,
  untitled: string,
): AccountPlaylist | null {
  const source = sourceOf({ provider, kind: 'playlist', id })
  if (source?.kind !== 'playlist') return null
  const name = plainName(title) ?? untitled
  return {
    item: { ...source, kind: 'playlist', name },
    owner: owner === null || owner === undefined ? null : plainName(owner),
    count,
  }
}

export interface PlaylistPage {
  playlists: AccountPlaylist[]
  /** Entries left out: malformed, or with an id that is not a valid one. */
  skipped: number
}

/** The playlists in a Spotify page; null when the page itself is not of the expected shape. */
export function spotifyPlaylists(
  value: unknown,
  untitled: string,
): (PlaylistPage & { more: boolean; offset: number }) | null {
  const page = spotifyPlaylistPageSchema.safeParse(value)
  if (!page.success) return null
  const playlists: AccountPlaylist[] = []
  let skipped = 0
  for (const entry of page.data.items) {
    const parsed = spotifyPlaylistSchema.safeParse(entry)
    const data = parsed.success ? parsed.data : null
    const found =
      data === null
        ? null
        : playlist(
            'spotify',
            data.id,
            data.name,
            data.owner?.display_name ?? data.owner?.id ?? null,
            data.items?.total ?? data.tracks?.total ?? null,
            untitled,
          )
    if (found === null) skipped += 1
    else playlists.push(found)
  }
  return { playlists, skipped, more: page.data.next !== null, offset: page.data.offset }
}

/** The playlists in a YouTube page; null when the page itself is not of the expected shape. */
export function youtubePlaylists(
  value: unknown,
  untitled: string,
): (PlaylistPage & { nextPageToken: string | null }) | null {
  const page = youtubePlaylistPageSchema.safeParse(value)
  if (!page.success) return null
  const playlists: AccountPlaylist[] = []
  let skipped = 0
  for (const entry of page.data.items) {
    const parsed = youtubePlaylistSchema.safeParse(entry)
    const data = parsed.success ? parsed.data : null
    const found =
      data === null
        ? null
        : playlist(
            'youtube',
            data.id,
            data.snippet.title,
            data.snippet.channelTitle,
            data.contentDetails?.itemCount ?? null,
            untitled,
          )
    if (found === null) skipped += 1
    else playlists.push(found)
  }
  return { playlists, skipped, nextPageToken: page.data.nextPageToken ?? null }
}
