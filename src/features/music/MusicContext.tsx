import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { isVaultFsError } from '@/platform/types'
import { useOpenVault } from '@/session'
import {
  changeMusicLibrary,
  isMusicLibraryError,
  musicKey,
  readMusicLibrary,
  type MusicChange,
  type MusicItem,
  type MusicLibrary,
} from '@/vault'
import type { PlayerEvent, PlayerState } from './embed'
import type { PlayerHandle } from './PlayerFrame'
import { musicStrings } from './strings'

// The music player's state for the whole app: the saved list (read from the vault), what is
// loaded in the player, whether the dock is open, and what the player last said. The shell mounts
// the dock once and never again; everything here survives navigation, pane changes, theme changes
// and the sidebar. With the player off on this device nothing is loaded and no frame exists.

export type DockState = 'closed' | 'open' | 'minimized'

export type LibraryState =
  { status: 'loading' } | { status: 'error' } | ({ status: 'ready' } & MusicLibrary)

export interface PlayerStatus {
  /** The player answered our messages: play and pause from the app work. */
  ready: boolean
  state: PlayerState
}

const NO_PLAYER: PlayerStatus = { ready: false, state: 'idle' }

export type MusicTone = 'positive' | 'negative'

export interface MusicController {
  enabled: boolean
  online: boolean
  appOrigin: string
  /** Whether YouTube's player plays in this window (not in the app on a Mac). */
  youtubePlays: boolean
  library: LibraryState
  current: MusicItem | null
  /** A YouTube player taken down when minimized (it could not be paused): reopening reloads it. */
  parked: boolean
  dock: DockState
  listOpen: boolean
  adding: boolean
  player: PlayerStatus
  playerRef: { current: PlayerHandle | null }
  onPlayerEvent: (event: PlayerEvent) => void
  refresh: () => void
  openDock: () => void
  minimize: () => void
  closeDock: () => void
  toggleDock: () => void
  setListOpen: (open: boolean) => void
  startAdding: () => void
  stopAdding: () => void
  play: (item: MusicItem) => void
  togglePlay: () => void
  /** Applies a change to the saved list; false (and an announcement) when it failed. */
  change: (change: MusicChange) => Promise<boolean>
  /** The add form's link field registers itself here, so commands that open it can focus it. */
  setAddField: (element: HTMLInputElement | null) => void
  /** Focuses the add form's link field, once it is on screen. */
  focusAddField: () => void
}

const MusicContext = createContext<MusicController | null>(null)

export interface MusicProviderProps {
  /** The player is on, on this device. */
  enabled: boolean
  /** What the browser says about the network. */
  online: boolean
  /** The app's origin, for the YouTube player's `origin` parameter. */
  appOrigin: string
  /** Whether YouTube's player plays in this window (not in the app on a Mac). */
  youtubePlays?: boolean
  announce: (message: string, tone: MusicTone) => void
  children: ReactNode
}

function changeFailure(error: unknown): string {
  if (isMusicLibraryError(error)) return musicStrings.library.errors[error.code]
  if (isVaultFsError(error)) return musicStrings.library.errors.storage
  return musicStrings.library.errors.storage
}

export function MusicProvider({
  enabled,
  online,
  appOrigin,
  youtubePlays = true,
  announce,
  children,
}: MusicProviderProps) {
  const vault = useOpenVault()
  const [library, setLibrary] = useState<LibraryState>({ status: 'loading' })
  const [current, setCurrent] = useState<MusicItem | null>(null)
  const [parked, setParked] = useState(false)
  const [dock, setDock] = useState<DockState>('closed')
  const [listOpen, setListOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [player, setPlayer] = useState<PlayerStatus>(NO_PLAYER)
  const playerRef = useRef<PlayerHandle | null>(null)
  const addFieldRef = useRef<HTMLInputElement | null>(null)
  const setAddField = useCallback((element: HTMLInputElement | null) => {
    addFieldRef.current = element
  }, [])
  const focusAddField = useCallback(() => {
    // The field appears with the next render.
    requestAnimationFrame(() => {
      addFieldRef.current?.focus()
    })
  }, [])
  /** Play as soon as the player says it is ready (an item chosen by the person). */
  const playWhenReady = useRef(false)
  const latestAnnounce = useRef(announce)
  useEffect(() => {
    latestAnnounce.current = announce
  }, [announce])

  const refresh = useCallback(() => {
    void readMusicLibrary(vault.fs).then(
      (read) => {
        setLibrary({ status: 'ready', ...read })
      },
      () => {
        setLibrary({ status: 'error' })
      },
    )
  }, [vault])

  useEffect(() => {
    refresh()
  }, [refresh])

  const unload = useCallback(() => {
    setCurrent(null)
    setParked(false)
    setPlayer(NO_PLAYER)
    playWhenReady.current = false
  }, [])

  // Turning the player off takes everything down at once: no frame stays behind.
  const [wasEnabled, setWasEnabled] = useState(enabled)
  if (wasEnabled !== enabled) {
    setWasEnabled(enabled)
    if (!enabled) {
      setCurrent(null)
      setParked(false)
      setPlayer(NO_PLAYER)
      setDock('closed')
      setAdding(false)
    }
  }

  const onPlayerEvent = useCallback((event: PlayerEvent) => {
    if (event.type === 'ready') {
      setPlayer((status) => ({ ...status, ready: true }))
      if (playWhenReady.current) {
        playWhenReady.current = false
        playerRef.current?.send('play')
      }
      return
    }
    setPlayer((status) => ({ ...status, state: event.state }))
  }, [])

  const openDock = useCallback(() => {
    if (!enabled) return
    setDock('open')
    setParked(false)
  }, [enabled])

  const minimize = useCallback(() => {
    if (current?.provider === 'youtube' && !parked) {
      // YouTube does not allow a player that plays out of sight: pause it, or take it down when
      // it does not take commands.
      const playing = player.state === 'playing' || player.state === 'buffering'
      if (playerRef.current?.send('pause') === true) {
        if (playing) latestAnnounce.current(musicStrings.dock.youtubePaused, 'positive')
      } else {
        setParked(true)
        setPlayer(NO_PLAYER)
        latestAnnounce.current(musicStrings.dock.youtubeStopped, 'positive')
      }
    }
    setDock('minimized')
  }, [current, parked, player.state])

  const closeDock = useCallback(() => {
    unload()
    setDock('closed')
    setAdding(false)
  }, [unload])

  const toggleDock = useCallback(() => {
    if (dock === 'open') {
      if (current === null) closeDock()
      else minimize()
    } else openDock()
  }, [closeDock, current, dock, minimize, openDock])

  const play = useCallback(
    (item: MusicItem) => {
      if (!enabled) return
      setDock('open')
      setAdding(false)
      if (current !== null && musicKey(current) === musicKey(item) && !parked) {
        playerRef.current?.send('play')
        return
      }
      setCurrent(item)
      setParked(false)
      setPlayer(NO_PLAYER)
      setListOpen(false)
      playWhenReady.current = true
      latestAnnounce.current(musicStrings.dock.loaded(item.name), 'positive')
    },
    [current, enabled, parked],
  )

  const togglePlay = useCallback(() => {
    if (current === null) return
    if (player.state === 'playing' || player.state === 'buffering') {
      playerRef.current?.send('pause')
      return
    }
    // A YouTube player plays only in sight: show the dock first, play once it is drawn.
    if (current.provider === 'youtube' && dock !== 'open') {
      openDock()
      if (parked) {
        playWhenReady.current = true
        return
      }
      requestAnimationFrame(() => {
        playerRef.current?.send('play')
      })
      return
    }
    playerRef.current?.send('play')
  }, [current, dock, openDock, parked, player.state])

  const startAdding = useCallback(() => {
    if (!enabled) return
    setDock('open')
    setParked(false)
    setListOpen(true)
    setAdding(true)
  }, [enabled])

  const stopAdding = useCallback(() => {
    setAdding(false)
  }, [])

  const change = useCallback(
    async (next: MusicChange) => {
      try {
        const written = await changeMusicLibrary(vault.fs, next)
        setLibrary({ status: 'ready', ...written })
        // What is loaded follows a rename; it keeps playing after a removal.
        if (next.op === 'rename') {
          setCurrent((item) =>
            item !== null && musicKey(item) === next.key
              ? (written.items.find((saved) => musicKey(saved) === next.key) ?? item)
              : item,
          )
        }
        return true
      } catch (error) {
        latestAnnounce.current(changeFailure(error), 'negative')
        if (isMusicLibraryError(error, 'not-found')) refresh()
        return false
      }
    },
    [refresh, vault],
  )

  const controller = useMemo<MusicController>(
    () => ({
      enabled,
      online,
      appOrigin,
      youtubePlays,
      library,
      current,
      parked,
      dock,
      listOpen,
      adding,
      player,
      playerRef,
      onPlayerEvent,
      refresh,
      openDock,
      minimize,
      closeDock,
      toggleDock,
      setListOpen,
      startAdding,
      stopAdding,
      play,
      togglePlay,
      change,
      setAddField,
      focusAddField,
    }),
    [
      adding,
      appOrigin,
      youtubePlays,
      change,
      closeDock,
      current,
      dock,
      enabled,
      focusAddField,
      library,
      listOpen,
      minimize,
      onPlayerEvent,
      online,
      openDock,
      parked,
      play,
      player,
      refresh,
      setAddField,
      startAdding,
      stopAdding,
      toggleDock,
      togglePlay,
    ],
  )

  return <MusicContext value={controller}>{children}</MusicContext>
}

export function useMusic(): MusicController {
  const controller = useContext(MusicContext)
  if (controller === null) throw new Error('useMusic outside MusicProvider')
  return controller
}
