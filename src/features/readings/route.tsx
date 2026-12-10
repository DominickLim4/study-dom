import { useCallback, useMemo, useState } from 'react'
import { placeHref, useModuleHost, usePane, type ScreenProps } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useOpenVault, useSession } from '@/session'
import {
  createReading,
  writeReadingStatus,
  type IndexedReading,
  type ReadingInput,
  type ReadingStatus,
  type VaultIndex,
} from '@/vault'
import { setCreating, useCreating } from './creating'
import type { ReadingsLocation } from './module'
import { ReadingsScreen, type ReadingsData } from './ReadingsScreen'
import { readingStrings } from './strings'

// Leituras' screen as the shell loads it (on demand, from ./module): it reads the queue from the
// index, writes a reading's state line when the person moves it, and records "studied" when it is
// marked as read. The shelves and the "Nova leitura" form are ReadingsScreen's.

const text = readingStrings.outcome

/** Any note may become a reading or stop being one: its type is in its frontmatter. */
function affectsReadings(changed: VaultPath[]): boolean {
  return changed.some((path) => /\.md$/iu.test(path))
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

export function ReadingsRoute({ location, headingRef }: ScreenProps<ReadingsLocation>) {
  const vault = useOpenVault()
  const session = useSession()
  const host = useModuleHost()
  const { announce } = host
  const pane = usePane()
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
      pane.go({ name: 'note', path })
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
          announce(text.unsaved, 'negative')
          return
        }
        const result = await writeReadingStatus(vault.fs, path, status)
        if (result.status !== 'saved') {
          forget(path)
          announce(text[result.status], 'negative')
          return
        }
        const shelf = readingStrings.shelf[status]
        if (status !== 'lido' || wasRead || reading.id === undefined) {
          announce(text.moved(reading.title, shelf), 'positive')
          return
        }
        const id = reading.id
        const recorded = await host
          .record((log, device) => log.newStudiedEvent({ note: id }, device))
          .catch(() => ({ status: 'failed' as const }))
        if (recorded.status === 'failed') announce(text.recordFailed, 'negative')
        else if (recorded.status === 'queued') announce(text.studiedQueued, 'positive')
        else announce(text.moved(reading.title, shelf), 'positive')
      }
      run().catch(() => {
        forget(path)
        announce(text.failed, 'negative')
      })
    },
    [announce, forget, host, measured, session, vault],
  )

  const create = useCallback(
    async (input: ReadingInput) => {
      const created = await createReading(vault.fs, input)
      announce(text.created(input.title.trim()), 'positive', {
        action: {
          label: text.openCreated,
          run: () => {
            openNote(created.path)
          },
        },
      })
    },
    [announce, openNote, vault],
  )

  const data: ReadingsData =
    measured.status === 'ready'
      ? { status: 'ready', readings: withPending(measured.value, pending) }
      : measured.status === 'error'
        ? { status: 'error' }
        : { status: 'loading' }

  return (
    <ReadingsScreen
      headingRef={headingRef}
      data={data}
      onRetry={() => {
        setAttempt((value) => value + 1)
      }}
      noteHref={(path) => placeHref({ name: 'note', path })}
      onOpenNote={(path) => {
        openNote(path)
      }}
      onSetStatus={setStatus}
      creating={open}
      onCreatingChange={setCreating}
      onCreate={create}
      {...(location.reading === null ? {} : { highlight: location.reading })}
    />
  )
}
