import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { focusedPlace, go, useModuleHost } from '@/kernel'
import { useOpenVault, useSession } from '@/session'
import { TracksContext, type Tracks } from './context'
import { tracksLabels as text } from './labels'
import { trackPlace } from './places'
import { newCategoryShown, provideGuide, provideStudied, type GuideMode } from './requests'

// Roadmaps' provider, mounted around the shell while a vault is open: it records what the screens
// and the palette mark (a note studied, a block of a roadmap), marks the note of the focused pane
// as studied from the palette, and shows the "Novo roadmap" guide when asked (its code, with its
// templates, arrives the first time it opens). Light: the first load carries it.

type Creator = typeof import('./create')

let loadingCreator: Promise<Creator> | null = null

/** The guide's code, kept once it arrived; a failed load is forgotten, so the next try loads. */
function loadCreator(): Promise<Creator> {
  loadingCreator ??= import('./create').catch((error: unknown) => {
    loadingCreator = null
    throw error
  })
  return loadingCreator
}

export function TracksProvider({ children }: { children: ReactNode }) {
  const host = useModuleHost()
  const session = useSession()
  const vault = useOpenVault()
  const [creator, setCreator] = useState<Creator | null>(null)
  const [creating, setCreating] = useState<{ open: boolean; mode: GuideMode }>({
    open: false,
    mode: 'new',
  })

  // Read when a record is made, so a new host never makes new functions for the screens.
  const latest = useRef(host)
  useLayoutEffect(() => {
    latest.current = host
  })

  const markStudied = useCallback<Tracks['markStudied']>(async (noteId, title) => {
    const say = latest.current.announce
    try {
      const result = await latest.current.record((log, device) =>
        log.newStudiedEvent({ note: noteId }, device),
      )
      if (result.status === 'failed') say(text.recordFailed, 'negative')
      else if (result.status === 'queued') say(text.studiedQueued, 'positive')
      else say(text.studied(title), 'positive')
    } catch {
      say(text.recordFailed, 'negative')
    }
  }, [])

  const markNode = useCallback<Tracks['markNode']>(async (track, node, status) => {
    try {
      const result = await latest.current.record((log, device) =>
        log.newRoadmapNodeEvent({ track, node, status }, device),
      )
      return result.status
    } catch {
      return 'failed'
    }
  }, [])

  // "Marcar nota como estudada" from the palette: the note the focused pane shows.
  useEffect(
    () =>
      provideStudied(async () => {
        const place = focusedPlace()
        if (place?.name !== 'note') {
          latest.current.announce(text.notNote, 'negative')
          return
        }
        const meta = await session
          .index()
          ?.note(place.path)
          .catch(() => null)
        if (meta?.id === undefined) {
          latest.current.announce(text.noId, 'negative')
          return
        }
        await markStudied(meta.id, meta.title)
      }),
    [markStudied, session],
  )

  const { announce } = host
  useEffect(
    () =>
      provideGuide((mode) => {
        loadCreator().then(
          (module) => {
            setCreator(module)
            setCreating({ open: true, mode })
          },
          () => {
            announce(text.loadFailed, 'negative')
          },
        )
      }),
    [announce],
  )

  // Nothing asked for outlives the vault it was asked in.
  useEffect(
    () => () => {
      newCategoryShown()
    },
    [],
  )

  const tracks = useMemo<Tracks>(() => ({ markStudied, markNode }), [markNode, markStudied])
  return (
    <TracksContext value={tracks}>
      {children}
      {creator === null ? null : (
        <creator.RoadmapGuide
          key={`${vault.info.vaultId}:${creating.mode}`}
          open={creating.open}
          mode={creating.mode}
          local={host.local}
          announce={(message, tone = 'positive') => {
            announce(message, tone)
          }}
          onClose={() => {
            setCreating((previous) => ({ ...previous, open: false }))
          }}
          onCreated={(path, title) => {
            go(trackPlace(path))
            announce(text.created(title), 'positive')
          }}
        />
      )}
    </TracksContext>
  )
}
