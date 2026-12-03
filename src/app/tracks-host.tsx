import {
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { ItemTarget, TrackGuideMode, TracksServices } from '@/features/tracks'
import type { NoteAccessoryProps } from '@/features/notes'
import { useOpenVault, useSession } from '@/session'
import { registerCommands } from './commands/registry'
import { useEventsHost } from './events-host'
import { usePaneActions } from './panes/pane-actions'
import { usePanes } from './panes/panes-host'
import { navigate, routeHref, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Tracks for the whole app: the feature loads on first use; the bar shown with a track's note
// loads it when such a note is first shown. "Marcar nota como estudada" records a `studied` event
// through the device's outbox.

type TracksModule = typeof import('@/features/tracks')

let modulePromise: Promise<TracksModule> | null = null

function loadTracksModule(): Promise<TracksModule> {
  modulePromise ??= import('@/features/tracks').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

const LazyTrackBar = lazy(() => loadTracksModule().then((module) => ({ default: module.TrackBar })))

interface TracksHost {
  ensure: () => Promise<TracksModule>
  loaded: TracksModule | null
  services: TracksServices
  /** The bar shown with a track's note, for the notes runtime. */
  accessory: (props: NoteAccessoryProps) => ReactNode
  openNew: () => void
  /** Records the note at the focused pane, or the one given, as studied. */
  markStudied: (noteId: string, title: string) => Promise<void>
  bridgeRef: { current: { openBeside: (route: Route) => Promise<void> } | null }
}

const TracksHostContext = createContext<TracksHost | null>(null)

function routeOf(target: ItemTarget): Route {
  switch (target.kind) {
    case 'note':
      return { name: 'note', path: target.path }
    case 'problem':
      return { name: 'problem', dir: target.dir }
    case 'course':
      return { name: 'course', dir: target.dir }
    case 'drawing':
      return { name: 'drawing', path: target.path }
    case 'file':
      return { name: 'file', path: target.path }
  }
}

export function TracksHostProvider({ children }: { children: ReactNode }) {
  const events = useEventsHost()
  const announce = useAnnounce()
  const vault = useOpenVault()
  const bridgeRef = useRef<{ openBeside: (route: Route) => Promise<void> } | null>(null)
  const [loaded, setLoaded] = useState<TracksModule | null>(null)
  const [guide, setGuide] = useState<{ open: boolean; mode: TrackGuideMode }>({
    open: false,
    mode: { kind: 'new' },
  })

  const ensure = useCallback(() => {
    const promise = loadTracksModule()
    promise.then(setLoaded, () => undefined)
    return promise
  }, [])

  const latest = useRef({ events, announce })
  useLayoutEffect(() => {
    latest.current = { events, announce }
  })
  const markStudied = useCallback(async (noteId: string, title: string) => {
    const { events: log, announce: say } = latest.current
    try {
      const result = await log.record((module, device) =>
        module.newStudiedEvent({ note: noteId }, device),
      )
      if (result.status === 'failed') say(strings.tracks.recordFailed, 'negative')
      else if (result.status === 'queued') say(strings.tracks.studiedQueued, 'positive')
      else say(strings.tracks.studied(title), 'positive')
    } catch {
      say(strings.tracks.recordFailed, 'negative')
    }
  }, [])

  const openGuide = useCallback(
    (mode: TrackGuideMode) => {
      ensure().then(
        () => {
          setGuide({ open: true, mode })
        },
        () => {
          announce(strings.tracks.loadFailed, 'negative')
        },
      )
    },
    [announce, ensure],
  )

  const services = useMemo<TracksServices>(() => {
    const go = (route: Route, beside: boolean) => {
      if (beside && bridgeRef.current !== null) void bridgeRef.current.openBeside(route)
      else navigate(route)
    }
    return {
      trackHref: (path) => routeHref({ name: 'track', path }),
      openTrack: (path, beside) => {
        go({ name: 'track', path }, beside)
      },
      editTrack: (path, beside) => {
        go({ name: 'note', path }, beside)
      },
      editItems: (path) => {
        openGuide({ kind: 'edit', path })
      },
      openItem: (target, beside) => {
        go(routeOf(target), beside)
      },
      markStudied,
    }
  }, [markStudied, openGuide])

  const accessory = useMemo(() => {
    function TrackSlot(props: NoteAccessoryProps) {
      return <LazyTrackBar path={props.path} placement={props.placement} services={services} />
    }
    return TrackSlot
  }, [services])

  const openNew = useCallback(() => {
    openGuide({ kind: 'new' })
  }, [openGuide])

  const host = useMemo<TracksHost>(
    () => ({ ensure, loaded, services, accessory, openNew, markStudied, bridgeRef }),
    [accessory, ensure, loaded, markStudied, openNew, services],
  )
  return (
    <TracksHostContext value={host}>
      {children}
      {loaded === null ? null : (
        <loaded.TrackGuide
          key={vault.info.vaultId}
          open={guide.open}
          mode={guide.mode}
          onClose={() => {
            setGuide((previous) => ({ ...previous, open: false }))
          }}
          onCreated={(path, title) => {
            navigate({ name: 'track', path })
            announce(strings.tracks.created(title), 'positive')
          }}
          onSaved={() => {
            announce(strings.tracks.itemsSaved, 'positive')
          }}
        />
      )}
    </TracksHostContext>
  )
}

export function useTracksHost(): TracksHost {
  const host = useContext(TracksHostContext)
  if (host === null) throw new Error('useTracksHost needs a TracksHostProvider above it')
  return host
}

/** The tracks commands of the palette, and the pane actions the tracks use; in the shell. */
export function useTracksCommands(): void {
  const { openNew, markStudied, bridgeRef } = useTracksHost()
  const session = useSession()
  const panes = usePanes()
  const actions = usePaneActions()
  const announce = useAnnounce()
  useEffect(() => {
    bridgeRef.current = { openBeside: actions.openBeside }
    return () => {
      bridgeRef.current = null
    }
  }, [actions, bridgeRef])

  useEffect(() => {
    const focusedNote = () => {
      const layout = panes.store.getSnapshot()
      const route = layout.panes.find((pane) => pane.id === layout.focused)?.route
      return route?.name === 'note' ? route.path : null
    }
    return registerCommands([
      {
        id: 'nav.tracks',
        title: strings.commands.goTracks,
        group: strings.commands.groups.navigation,
        keywords: ['trilhas', 'trilha', 'roteiro', 'tracks'],
        run: () => {
          navigate({ name: 'tracks' })
        },
      },
      {
        id: 'tracks.new',
        title: strings.commands.newTrack,
        group: strings.commands.groups.tracks,
        keywords: ['trilha', 'nova', 'criar', 'roteiro', 'track'],
        run: openNew,
      },
      {
        id: 'tracks.studied',
        title: strings.commands.markStudied,
        group: strings.commands.groups.tracks,
        keywords: ['estudada', 'marcar', 'nota', 'trilha', 'studied'],
        run: async () => {
          const path = focusedNote()
          if (path === null) {
            announce(strings.tracks.notNote, 'negative')
            return
          }
          const meta = await session
            .index()
            ?.note(path)
            .catch(() => null)
          if (meta?.id === undefined) {
            announce(strings.tracks.noId, 'negative')
            return
          }
          await markStudied(meta.id, meta.title)
        },
        when: () => focusedNote() !== null,
      },
    ])
  }, [announce, markStudied, openNew, panes.store, session])
}
