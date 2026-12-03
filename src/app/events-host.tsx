import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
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
  /** This device's id in the log. */
  device: () => Promise<string>
  /** The log's writing module, once loaded. */
  log: () => Promise<EventLog>
  /** Tells the screens that read the log's totals that it changed by other means. */
  changed: () => void
}

const EventsHostContext = createContext<EventsHost | null>(null)
/**
 * Changes after each event this page records, and once more a moment later: the index does not
 * report every log change (a focus session touches no note), so screens that show the log's
 * totals read it again on this.
 */
const LogVersionContext = createContext(0)

/** The index has had time to read the log once the write reached it from the page. */
const SETTLE_MS = 1200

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

  const [version, setVersion] = useState(0)
  const changed = useCallback(() => {
    setVersion((value) => value + 1)
    setTimeout(() => {
      setVersion((value) => value + 1)
    }, SETTLE_MS)
  }, [])
  const record = useCallback(
    async (make: (log: EventLog, device: string) => LogEvent): Promise<RecordResult> => {
      const { log, outbox, device } = await ready
      const result = await log.recordEvent(vault.fs, outbox, device, make(log, device))
      if (result.status !== 'failed') changed()
      return result
    },
    [changed, ready, vault],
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

  const host = useMemo(
    () => ({
      record,
      device: () => ready.then(({ device }) => device),
      log: () => ready.then(({ log }) => log),
      changed,
    }),
    [changed, ready, record],
  )
  return (
    <EventsHostContext value={host}>
      <LogVersionContext value={version}>{children}</LogVersionContext>
    </EventsHostContext>
  )
}

/** A number that changes whenever this page wrote to the event log (see LogVersionContext). */
export function useLogVersion(): number {
  return useContext(LogVersionContext)
}

export function useEventsHost(): EventsHost {
  const host = useContext(EventsHostContext)
  if (host === null) throw new Error('useEventsHost needs an EventsHostProvider above it')
  return host
}
