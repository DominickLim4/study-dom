import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { MusicProvider } from '@/vault'
import type { AccountsSnapshot, MusicAccounts } from './accounts/accounts'
import { accountErrorCode, type AccountErrorCode } from './accounts/errors'
import { EMPTY_LIST, loadMorePlaylists, type PlaylistList } from './accounts/playlists'
import { useMusic } from './MusicContext'
import { musicStrings } from './strings'

// The linked accounts as the screens see them: the device's account state (Client IDs, link
// status, the last login's outcome) and, per provider, the playlists loaded so far. Lists are
// loaded on demand and kept while the app is open, so the dock and Settings share them; they are
// dropped when the link ends or the player is turned off.

export type PlaylistsState = { list: PlaylistList; epoch: number } & (
  { status: 'idle' | 'loading' | 'ready' } | { status: 'error'; code: AccountErrorCode }
)

const IDLE: PlaylistsState = { status: 'idle', list: EMPTY_LIST, epoch: 0 }

/** A fresh list; the epoch moves on, so a page still on its way for the old one is dropped. */
const restart = (state: PlaylistsState): PlaylistsState => ({ ...IDLE, epoch: state.epoch + 1 })

export interface MusicAccountsController {
  accounts: MusicAccounts
  snapshot: AccountsSnapshot
  /** The address to register as the redirect URI in both providers' consoles. */
  redirectUri: string
  /** The app's origin, to register as Google's authorized JavaScript origin. */
  origin: string
  playlists: Record<MusicProvider, PlaylistsState>
  /** Loads the first page, or the next one. */
  loadMore: (provider: MusicProvider) => void
}

const MusicAccountsContext = createContext<MusicAccountsController | null>(null)

export interface MusicAccountsProviderProps {
  accounts: MusicAccounts
  redirectUri: string
  origin: string
  children: ReactNode
}

export function MusicAccountsProvider({
  accounts,
  redirectUri,
  origin,
  children,
}: MusicAccountsProviderProps) {
  const { enabled } = useMusic()
  const snapshot = useSyncExternalStore(accounts.subscribe, accounts.getSnapshot)
  const [playlists, setPlaylists] = useState<Record<MusicProvider, PlaylistsState>>({
    spotify: IDLE,
    youtube: IDLE,
  })
  const latest = useRef(playlists)
  useEffect(() => {
    latest.current = playlists
  }, [playlists])

  // A list belongs to the link it was loaded with: a new link, an ended one or the player turned
  // off starts it over.
  const spotifyStatus = snapshot.accounts.spotify.status
  const youtubeStatus = snapshot.accounts.youtube.status
  const [seen, setSeen] = useState({ spotifyStatus, youtubeStatus, enabled })
  if (
    seen.spotifyStatus !== spotifyStatus ||
    seen.youtubeStatus !== youtubeStatus ||
    seen.enabled !== enabled
  ) {
    setSeen({ spotifyStatus, youtubeStatus, enabled })
    setPlaylists((current) => ({
      spotify:
        enabled && spotifyStatus === 'linked' && seen.spotifyStatus === 'linked'
          ? current.spotify
          : restart(current.spotify),
      youtube:
        enabled && youtubeStatus === 'linked' && seen.youtubeStatus === 'linked'
          ? current.youtube
          : restart(current.youtube),
    }))
  }

  /** Pages on their way, so a second click before the next render does not ask twice. */
  const inFlight = useRef(new Set<MusicProvider>())
  const loadMore = useCallback(
    (provider: MusicProvider) => {
      const current = latest.current[provider]
      if (current.status === 'loading' || inFlight.current.has(provider)) return
      inFlight.current.add(provider)
      const { list, epoch } = current
      const set = (state: PlaylistsState) => {
        setPlaylists((all) => {
          if (all[provider].epoch !== epoch) return all
          const next = { ...all, [provider]: state }
          latest.current = next
          return next
        })
      }
      set({ status: 'loading', list, epoch })
      loadMorePlaylists(accounts.get, provider, list, musicStrings.accounts.untitled)
        .then(
          (next) => {
            set({ status: 'ready', list: next, epoch })
          },
          (error: unknown) => {
            set({ status: 'error', list, code: accountErrorCode(error), epoch })
          },
        )
        .finally(() => {
          inFlight.current.delete(provider)
        })
    },
    [accounts],
  )

  const controller = useMemo<MusicAccountsController>(
    () => ({ accounts, snapshot, redirectUri, origin, playlists, loadMore }),
    [accounts, loadMore, origin, playlists, redirectUri, snapshot],
  )
  return <MusicAccountsContext value={controller}>{children}</MusicAccountsContext>
}

/** The linked accounts, or null where the app gave none (tests, development pages). */
export function useMusicAccounts(): MusicAccountsController | null {
  return useContext(MusicAccountsContext)
}
