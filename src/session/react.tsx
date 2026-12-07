import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { Platform, VaultPath } from '@/platform/types'
import { trackIndexChanges, type IndexStatus, type Vault, type VaultIndex } from '@/vault'
import { FolderBackupProvider } from './folder-backup-react'
import type { FolderBackup } from './folder-backup'
import type { Session, SessionSnapshot } from './session'
import { measureVault, type VaultStats } from './stats'

interface SessionContextValue {
  session: Session
  storage: Platform['storage']
}

const SessionContext = createContext<SessionContextValue | null>(null)

export interface SessionProviderProps {
  session: Session
  /** Storage questions (usage, quota) that do not go through the vault. */
  storage: Platform['storage']
  /** The automatic copy into a folder (useFolderBackup); without it, none. */
  folderBackup?: FolderBackup | undefined
  children: ReactNode
}

export function SessionProvider({
  session,
  storage,
  folderBackup,
  children,
}: SessionProviderProps) {
  return (
    <SessionContext value={{ session, storage }}>
      <FolderBackupProvider backup={folderBackup}>{children}</FolderBackupProvider>
    </SessionContext>
  )
}

function useSessionContext(): SessionContextValue {
  const value = useContext(SessionContext)
  if (value === null) throw new Error('useSession needs a SessionProvider above it')
  return value
}

/** The session's actions. */
export function useSession(): Session {
  return useSessionContext().session
}

/** The session's state; re-renders when it changes. */
export function useSessionSnapshot(): SessionSnapshot {
  const { session } = useSessionContext()
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
}

/** The open vault. Only for screens rendered while the session is ready. */
export function useOpenVault(): Vault {
  const { state } = useSessionSnapshot()
  if (state.status !== 'ready') throw new Error('useOpenVault is only for an open vault')
  return state.vault
}

export type Measured<T> =
  { status: 'loading' } | { status: 'ready'; value: T } | { status: 'error'; detail: string }

/** Files and bytes in the open vault, measured again whenever the vault changes. */
export function useVaultStats(): Measured<VaultStats> {
  const vault = useOpenVault()
  const [measured, setMeasured] = useState<Measured<VaultStats>>({ status: 'loading' })

  useEffect(() => {
    let current = true
    const measure = () => {
      measureVault(vault.fs).then(
        (value) => {
          if (current) setMeasured({ status: 'ready', value })
        },
        (error: unknown) => {
          if (current) setMeasured({ status: 'error', detail: String(error) })
        },
      )
    }
    measure()
    const stop = vault.fs.watch(measure)
    return () => {
      current = false
      stop()
    }
  }, [vault])

  return measured
}

export interface StorageEstimate {
  usage: number
  quota: number
}

/**
 * What the browser reports for this site's storage; null when it cannot tell. Measured again
 * whenever `basis` changes (pass what the usage depends on, such as the vault's stats).
 */
export function useStorageEstimate(basis?: unknown): Measured<StorageEstimate | null> {
  const { storage } = useSessionContext()
  const [estimate, setEstimate] = useState<Measured<StorageEstimate | null>>({ status: 'loading' })

  useEffect(() => {
    let current = true
    storage.estimate().then(
      (value) => {
        if (current) setEstimate({ status: 'ready', value })
      },
      (error: unknown) => {
        if (current) setEstimate({ status: 'error', detail: String(error) })
      },
    )
    return () => {
      current = false
    }
  }, [storage, basis])

  return estimate
}

/** The index of the open vault, or null while there is none; re-renders when it is replaced. */
export function useVaultIndex(): VaultIndex | null {
  const session = useSession()
  return useSyncExternalStore(session.subscribeIndex, session.index, session.index)
}

/**
 * What `read` gets from the index, read again whenever the index is replaced, reports a change
 * (only changes `affects` accepts, when given; `['']` always counts) or turns ready again. The
 * progress events of a scan name no change and are no reason to read again: a query waits for the
 * scan to end anyway (useIndexStatus follows the progress). While reading again the last value
 * stays. Pass `read` and `affects` memoized: they are effect dependencies.
 */
export function useIndexData<T>(
  read: (index: VaultIndex) => Promise<T>,
  affects?: (changed: VaultPath[]) => boolean,
): Measured<T> {
  const index = useVaultIndex()
  const [measured, setMeasured] = useState<{ index: VaultIndex; value: Measured<T> } | null>(null)

  useEffect(() => {
    if (index === null) return
    let current = true
    let version = 0
    const fetch = () => {
      const mine = ++version
      read(index).then(
        (value) => {
          if (current && mine === version) setMeasured({ index, value: { status: 'ready', value } })
        },
        (error: unknown) => {
          if (current && mine === version) {
            setMeasured({ index, value: { status: 'error', detail: String(error) } })
          }
        },
      )
    }
    fetch()
    const changes = trackIndexChanges()
    const stop = index.subscribe((event) => {
      if (!changes(event)) return
      // Turning ready again names nothing, and counts for every reader.
      const named = event.changed
      if (named.length === 0 || named.includes('') || affects === undefined || affects(named)) {
        fetch()
      }
    })
    return () => {
      current = false
      stop()
    }
  }, [index, read, affects])

  // A value read from an index that was since replaced still shows until the new one answers.
  return measured?.value ?? { status: 'loading' }
}

/**
 * The index's status, following every event it sends, progress included ("Lendo 120 de 2.000").
 * It comes with each event: nothing is asked of the worker for it.
 */
export function useIndexStatus(): Measured<IndexStatus> {
  const index = useVaultIndex()
  const [measured, setMeasured] = useState<Measured<IndexStatus> | null>(null)

  useEffect(() => {
    if (index === null) return
    let current = true
    let heard = false
    index.status().then(
      (value) => {
        if (current && !heard) setMeasured({ status: 'ready', value })
      },
      (error: unknown) => {
        if (current && !heard) setMeasured({ status: 'error', detail: String(error) })
      },
    )
    const stop = index.subscribe((event) => {
      heard = true
      setMeasured({ status: 'ready', value: event.status })
    })
    return () => {
      current = false
      stop()
    }
  }, [index])

  // The status of an index that was since replaced still shows until the new one answers.
  return measured ?? { status: 'loading' }
}
