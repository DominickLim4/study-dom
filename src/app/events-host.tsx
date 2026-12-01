import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react'
import type { LocalStore } from '@/platform/types'
import { useOpenVault } from '@/session'
import type { LogEvent, RecordResult } from '@/vault'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// The one way the app writes to the event log: this device's id and its outbox (restriction 31).
// An event that cannot reach the vault waits in the outbox and is written when a vault opens
// again. Attempts, activity answers and finished lessons all go through here. The writing code
// loads after the first screen (see event-log.ts).

export type EventLog = typeof import('./event-log')

let modulePromise: Promise<EventLog> | null = null

function loadEventLog(): Promise<EventLog> {
  modulePromise ??= import('./event-log').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

interface EventsHost {
  /** Records the event `make` builds (with the log's constructors) for this device's id. */
  record: (make: (log: EventLog, device: string) => LogEvent) => Promise<RecordResult>
}

const EventsHostContext = createContext<EventsHost | null>(null)

export function EventsHostProvider({
  local,
  children,
}: {
  local: LocalStore
  children: ReactNode
}) {
  const vault = useOpenVault()
  const announce = useAnnounce()
  const vaultId = vault.info.vaultId
  const ready = useMemo(() => {
    const promise = loadEventLog().then(async (log) => ({
      log,
      outbox: log.createEventOutbox(local, vaultId),
      device: await log.deviceId(local),
    }))
    promise.catch(() => undefined)
    return promise
  }, [local, vaultId])

  const record = useCallback(
    async (make: (log: EventLog, device: string) => LogEvent): Promise<RecordResult> => {
      const { log, outbox, device } = await ready
      return log.recordEvent(vault.fs, outbox, device, make(log, device))
    },
    [ready, vault],
  )

  useEffect(() => {
    let current = true
    ready
      .then(({ log, outbox }) => log.flushOutbox(vault.fs, outbox))
      .then(
        (result) => {
          if (current && result.written > 0) {
            announce(strings.events.outboxWritten(result.written), 'positive')
          }
        },
        () => undefined,
      )
    return () => {
      current = false
    }
  }, [announce, ready, vault])

  const host = useMemo(() => ({ record }), [record])
  return <EventsHostContext value={host}>{children}</EventsHostContext>
}

export function useEventsHost(): EventsHost {
  const host = useContext(EventsHostContext)
  if (host === null) throw new Error('useEventsHost needs an EventsHostProvider above it')
  return host
}
