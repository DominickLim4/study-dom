import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type Ref } from 'react'
import type { ReadingsData } from '@/features/readings'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useOpenVault, useSession } from '@/session'
import { Button, Spinner } from '@/ui'
import {
  createReading,
  writeReadingStatus,
  type IndexedReading,
  type ReadingInput,
  type ReadingStatus,
  type VaultIndex,
} from '@/vault'
import { registerCommands } from './commands/registry'
import { useEventsHost } from './events-host'
import { OfflineHint } from './offline/OfflineContext'
import { usePaneScope } from './panes/panes-host'
import { navigate, routeHref } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Leituras (the reading queue), composed here: the feature draws the shelves and the "Nova
// leitura" form; this host reads the queue from the index, writes a reading's state line when the
// person moves it, and records "studied" when it is marked as read. Not to be confused with
// reading-host, the settings of how text reads on screen.

type ReadingsModule = typeof import('@/features/readings')

let modulePromise: Promise<ReadingsModule> | null = null

export function loadReadingsModule(): Promise<ReadingsModule> {
  modulePromise ??= import('@/features/readings').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

// "Nova leitura" asked for from the palette: the screen opens its form once it is shown.
let creating = false
const creatingListeners = new Set<() => void>()

function setCreating(open: boolean): void {
  if (creating === open) return
  creating = open
  for (const listener of [...creatingListeners]) listener()
}

function useCreating(): boolean {
  return useSyncExternalStore(
    (listener) => {
      creatingListeners.add(listener)
      return () => {
        creatingListeners.delete(listener)
      }
    },
    () => creating,
  )
}

/** Any note may become a reading or stop being one: its type is in its frontmatter. */
function affectsReadings(changed: VaultPath[]): boolean {
  return changed.some((path) => /\.md$/iu.test(path))
}

function useReadingsModule() {
  const [module, setModule] = useState<ReadingsModule | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    loadReadingsModule().then(
      (loaded) => {
        if (current) setModule(() => loaded)
      },
      () => {
        if (current) setFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [attempt])
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])
  return { module, failed, retry }
}

/** A state the person just chose, and the state it moved from. */
interface PendingMove {
  from: ReadingStatus
  to: ReadingStatus
}

/**
 * The queue with the states the person just chose shown already, before the index catches up. A
 * move counts only while the index still shows the state it moved from: once the index has the
 * new state, or another (the note changed elsewhere), the index is right.
 */
function withPending(
  readings: IndexedReading[],
  pending: ReadonlyMap<VaultPath, PendingMove>,
): IndexedReading[] {
  if (pending.size === 0) return readings
  return readings.map((reading) => {
    const move = pending.get(reading.path)
    return move?.from === reading.status ? { ...reading, status: move.to } : reading
  })
}

export function ReadingsRoute({
  reading,
  headingRef,
}: {
  /** The reading to open the screen at (see ReadingsScreen's highlight). */
  reading?: VaultPath | undefined
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { module, failed, retry } = useReadingsModule()
  const vault = useOpenVault()
  const session = useSession()
  const events = useEventsHost()
  const announce = useAnnounce()
  const pane = usePaneScope()
  const open = useCreating()

  const [attempt, setAttempt] = useState(0)
  const read = useMemo(
    () => (index: VaultIndex) => index.readings(),
    // A new reader for each attempt: useIndexData reads again when its reader changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attempt],
  )
  const measured = useIndexData(read, affectsReadings)
  const [pending, setPending] = useState<ReadonlyMap<VaultPath, PendingMove>>(new Map())

  const forget = useCallback((path: VaultPath) => {
    setPending((current) => {
      if (!current.has(path)) return current
      const next = new Map(current)
      next.delete(path)
      return next
    })
  }, [])

  const openNote = useCallback(
    (path: VaultPath) => {
      pane.navigate({ name: 'note', path })
    },
    [pane],
  )

  const setStatus = useCallback(
    (reading: IndexedReading, status: ReadingStatus) => {
      const path = reading.path
      const wasRead = reading.status === 'lido'
      // The state the index shows (the screen may show a move not yet indexed).
      const indexed =
        measured.status === 'ready'
          ? (measured.value.find((candidate) => candidate.path === path)?.status ?? reading.status)
          : reading.status
      setPending((current) => new Map(current).set(path, { from: indexed, to: status }))
      const run = async () => {
        // An edit of the annotation still waiting to be saved goes first: the write below is
        // conditional on the file as it is now.
        if (!(await session.flushPending(path))) {
          forget(path)
          announce(strings.readings.unsaved, 'negative')
          return
        }
        const result = await writeReadingStatus(vault.fs, path, status)
        if (result.status !== 'saved') {
          forget(path)
          announce(strings.readings[result.status], 'negative')
          return
        }
        const shelf = module?.readingStrings.shelf[status] ?? status
        if (status !== 'lido' || wasRead || reading.id === undefined) {
          announce(strings.readings.moved(reading.title, shelf), 'positive')
          return
        }
        const id = reading.id
        const recorded = await events
          .record((log, device) => log.newStudiedEvent({ note: id }, device))
          .catch(() => ({ status: 'failed' as const }))
        if (recorded.status === 'failed') announce(strings.readings.recordFailed, 'negative')
        else if (recorded.status === 'queued') announce(strings.readings.studiedQueued, 'positive')
        else announce(strings.readings.moved(reading.title, shelf), 'positive')
      }
      run().catch(() => {
        forget(path)
        announce(strings.readings.failed, 'negative')
      })
    },
    [announce, events, forget, measured, module, session, vault],
  )

  const create = useCallback(
    async (input: ReadingInput) => {
      const created = await createReading(vault.fs, input)
      announce(strings.readings.created(input.title.trim()), 'positive', {
        action: {
          label: strings.readings.openCreated,
          run: () => {
            openNote(created.path)
          },
        },
      })
    },
    [announce, openNote, vault],
  )

  if (module === null) {
    return (
      <div className="notes-loading" aria-busy={!failed}>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {strings.nav.readings}
          </h1>
          {failed ? (
            <div className="notes-loading-status" role="alert">
              <p>{strings.readings.loadFailed}</p>
              <OfflineHint onOnline={retry} />
              <Button size="sm" onClick={retry}>
                {strings.notes.retry}
              </Button>
            </div>
          ) : (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.readings.loading}
            </p>
          )}
        </div>
      </div>
    )
  }

  const data: ReadingsData =
    measured.status === 'ready'
      ? { status: 'ready', readings: withPending(measured.value, pending) }
      : measured.status === 'error'
        ? { status: 'error' }
        : { status: 'loading' }

  const { ReadingsScreen } = module
  return (
    <ReadingsScreen
      headingRef={headingRef}
      data={data}
      onRetry={() => {
        setAttempt((value) => value + 1)
      }}
      noteHref={(path) => routeHref({ name: 'note', path })}
      onOpenNote={(path) => {
        openNote(path)
      }}
      onSetStatus={setStatus}
      creating={open}
      onCreatingChange={setCreating}
      onCreate={create}
      {...(reading === undefined ? {} : { highlight: reading })}
    />
  )
}

/** The palette's ways to the reading queue: go there, and add a reading from anywhere. */
export function useReadingsCommands(): void {
  useEffect(
    () =>
      registerCommands([
        {
          id: 'nav.readings',
          title: strings.commands.goReadings,
          group: strings.commands.groups.navigation,
          keywords: [
            'leituras',
            'leitura',
            'fila',
            'ler',
            'artigos',
            'vídeos',
            'livros',
            'reading',
          ],
          run: () => {
            navigate({ name: 'readings' })
          },
        },
        {
          id: 'readings.new',
          title: strings.commands.newReading,
          group: strings.commands.groups.readings,
          keywords: ['leitura', 'nova', 'criar', 'artigo', 'vídeo', 'livro', 'link', 'ler depois'],
          run: () => {
            setCreating(true)
            navigate({ name: 'readings' })
          },
        },
      ]),
    [],
  )
}
