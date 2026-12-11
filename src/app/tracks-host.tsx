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
import type { ItemTarget, TracksServices } from '@/features/tracks'
import type { LocalStore } from '@/platform/types'
import type { NoteAccessoryProps } from '@/features/notes'
import { useOpenVault, useSession } from '@/session'
import { registerCommands } from '@/kernel'
import { useEventsHost } from './events-host'
import { usePaneActions } from './panes/pane-actions'
import { usePanes } from './panes/panes-host'
import { navigate, routeHref, routeOfPlace, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Roadmaps (tracks) for the whole app: the feature loads on first use; the bar shown with a track's
// note loads it when such a note is first shown; the "Novo roadmap" guide (with its templates) loads
// on its own the first time it opens, also as "Importar roadmap…" (straight to the paste). "Marcar nota como estudada" records a `studied` event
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

type CreateModule = typeof import('@/features/tracks/create')

let createPromise: Promise<CreateModule> | null = null

function loadCreateModule(): Promise<CreateModule> {
  createPromise ??= import('@/features/tracks/create').catch((error: unknown) => {
    createPromise = null
    throw error
  })
  return createPromise
}

const LazyTrackBar = lazy(() => loadTracksModule().then((module) => ({ default: module.TrackBar })))

interface TracksHost {
  ensure: () => Promise<TracksModule>
  loaded: TracksModule | null
  services: TracksServices
  /** The bar shown with a track's note, for the notes runtime. */
  accessory: (props: NoteAccessoryProps) => ReactNode
  openNew: () => void
  /** "Importar roadmap…": the guide straight on the paste, for a roadmap the person already has. */
  openImport: () => void
  /** Records the note at the focused pane, or the one given, as studied. */
  markStudied: (noteId: string, title: string) => Promise<void>
  /** Where the list remembers its closed categories, on this device. */
  local: LocalStore
  /** "Nova categoria…" asked for from the palette, until the list shows it. */
  newCategoryPending: boolean
  requestNewCategory: () => void
  newCategoryShown: () => void
  bridgeRef: { current: { openBeside: (route: Route) => Promise<void> } | null }
}

const TracksHostContext = createContext<TracksHost | null>(null)

function routeOf(target: ItemTarget): Route {
  switch (target.kind) {
    case 'note':
      return { name: 'note', path: target.path }
    case 'problem':
      return routeOfPlace({ name: 'item', path: `${target.dir}/problem.md` })
    case 'course':
      return target.module === undefined
        ? { name: 'course', dir: target.dir }
        : { name: 'course', dir: target.dir, module: target.module }
    case 'drawing':
      return { name: 'drawing', path: target.path }
    case 'file':
      return { name: 'file', path: target.path }
  }
}

export function TracksHostProvider({
  local,
  children,
}: {
  /** Where the "Gerar com IA" form and reply wait, on this device. */
  local: LocalStore
  children: ReactNode
}) {
  const events = useEventsHost()
  const announce = useAnnounce()
  const vault = useOpenVault()
  const bridgeRef = useRef<{ openBeside: (route: Route) => Promise<void> } | null>(null)
  const [loaded, setLoaded] = useState<TracksModule | null>(null)
  const [creator, setCreator] = useState<CreateModule | null>(null)
  const [creating, setCreating] = useState<{ open: boolean; mode: 'new' | 'import' }>({
    open: false,
    mode: 'new',
  })
  const [newCategoryPending, setNewCategoryPending] = useState(false)
  const requestNewCategory = useCallback(() => {
    setNewCategoryPending(true)
    navigate({ name: 'tracks' })
  }, [])
  const newCategoryShown = useCallback(() => {
    setNewCategoryPending(false)
  }, [])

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
      openItem: (target, beside) => {
        go(routeOf(target), beside)
      },
      markStudied,
      markNode: async (track, node, status) => {
        try {
          const result = await latest.current.events.record((module, device) =>
            module.newRoadmapNodeEvent({ track, node, status }, device),
          )
          return result.status
        } catch {
          return 'failed'
        }
      },
      announce: (message, tone) => {
        latest.current.announce(message, tone)
      },
    }
  }, [markStudied])

  const accessory = useMemo(() => {
    function TrackSlot(props: NoteAccessoryProps) {
      return <LazyTrackBar path={props.path} placement={props.placement} services={services} />
    }
    return TrackSlot
  }, [services])

  const openCreator = useCallback(
    (mode: 'new' | 'import') => {
      loadCreateModule().then(
        (module) => {
          setCreator(module)
          setCreating({ open: true, mode })
        },
        () => {
          announce(strings.tracks.loadFailed, 'negative')
        },
      )
    },
    [announce],
  )
  const openNew = useCallback(() => {
    openCreator('new')
  }, [openCreator])
  const openImport = useCallback(() => {
    openCreator('import')
  }, [openCreator])

  const host = useMemo<TracksHost>(
    () => ({
      ensure,
      loaded,
      services,
      accessory,
      openNew,
      openImport,
      markStudied,
      local,
      newCategoryPending,
      requestNewCategory,
      newCategoryShown,
      bridgeRef,
    }),
    [
      accessory,
      ensure,
      loaded,
      local,
      markStudied,
      newCategoryPending,
      newCategoryShown,
      openImport,
      openNew,
      requestNewCategory,
      services,
    ],
  )
  return (
    <TracksHostContext value={host}>
      {children}
      {creator === null ? null : (
        <creator.RoadmapGuide
          key={`${vault.info.vaultId}:${creating.mode}`}
          open={creating.open}
          mode={creating.mode}
          local={local}
          announce={(message, tone = 'positive') => {
            announce(message, tone)
          }}
          onClose={() => {
            setCreating((previous) => ({ ...previous, open: false }))
          }}
          onCreated={(path, title) => {
            navigate({ name: 'track', path })
            announce(strings.tracks.created(title), 'positive')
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
  const { openNew, openImport, markStudied, requestNewCategory, bridgeRef } = useTracksHost()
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
        keywords: ['roadmaps', 'roadmap', 'trilhas', 'trilha', 'mapa', 'tracks'],
        run: () => {
          navigate({ name: 'tracks' })
        },
      },
      {
        id: 'tracks.new',
        title: strings.commands.newTrack,
        group: strings.commands.groups.tracks,
        keywords: [
          'roadmap',
          'novo',
          'criar',
          'modelo',
          'ia',
          'mapa',
          'trilha',
          'roteiro',
          'track',
        ],
        run: openNew,
      },
      {
        id: 'tracks.import',
        title: strings.commands.importTrack,
        group: strings.commands.groups.tracks,
        keywords: ['roadmap', 'importar', 'colar', 'claude', 'chatgpt', 'ia', 'trilha', 'import'],
        run: openImport,
      },
      {
        id: 'tracks.newCategory',
        title: strings.commands.newTrackCategory,
        group: strings.commands.groups.tracks,
        keywords: ['roadmap', 'categoria', 'nova', 'grupo', 'seção', 'organizar', 'category'],
        run: requestNewCategory,
      },
      {
        id: 'tracks.studied',
        title: strings.commands.markStudied,
        group: strings.commands.groups.tracks,
        keywords: ['estudada', 'marcar', 'nota', 'roadmap', 'trilha', 'studied'],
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
  }, [announce, markStudied, openImport, openNew, panes.store, requestNewCategory, session])
}
