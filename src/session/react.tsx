import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { Platform } from '@/platform/types'
import type { Vault } from '@/vault'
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
  children: ReactNode
}

export function SessionProvider({ session, storage, children }: SessionProviderProps) {
  return <SessionContext value={{ session, storage }}>{children}</SessionContext>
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
