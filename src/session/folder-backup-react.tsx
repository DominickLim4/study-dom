import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import type { FolderBackup, FolderBackupSnapshot } from './folder-backup'

const FolderBackupContext = createContext<FolderBackup | null>(null)

export function FolderBackupProvider({
  backup,
  children,
}: {
  backup: FolderBackup | undefined
  children: ReactNode
}) {
  return <FolderBackupContext value={backup ?? null}>{children}</FolderBackupContext>
}

const noSubscription = () => () => undefined
const unsupported: FolderBackupSnapshot = { status: 'unsupported' }
const noSnapshot = () => unsupported

/**
 * The automatic copy into a folder and where it stands; null without a FolderBackupProvider (a
 * test or a development page that does not set it up).
 */
export function useFolderBackup(): { backup: FolderBackup; snapshot: FolderBackupSnapshot } | null {
  const backup = useContext(FolderBackupContext)
  const snapshot = useSyncExternalStore(
    backup?.subscribe ?? noSubscription,
    backup?.getSnapshot ?? noSnapshot,
    backup?.getSnapshot ?? noSnapshot,
  )
  return backup === null ? null : { backup, snapshot }
}
