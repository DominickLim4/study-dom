import { useCallback, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useIndexStatus } from '@/session'
import type { IndexedTask, VaultIndex } from '@/vault'

export type TaskData =
  | { status: 'loading' }
  /** The first reading of the vault is under way; tasks come when it ends. */
  | { status: 'building'; indexed: number; total: number }
  | { status: 'error' }
  | { status: 'ready'; tasks: IndexedTask[] }

const anyNote = (changed: VaultPath[]) => changed.length > 0

/** Every task of the vault from the index, read again whenever a note changes or on `refresh`. */
export function useTaskData(): { data: TaskData; refresh: () => void } {
  const [version, setVersion] = useState(0)
  // A new reader for each `version`: useIndexData reads the index again when its reader changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const readTasks = useMemo(() => (index: VaultIndex) => index.tasks(), [version])
  const tasks = useIndexData(readTasks, anyNote)
  const status = useIndexStatus()
  const refresh = useCallback(() => {
    setVersion((value) => value + 1)
  }, [])

  let data: TaskData
  if (tasks.status === 'ready') data = { status: 'ready', tasks: tasks.value }
  else if (tasks.status === 'error') data = { status: 'error' }
  else if (status.status === 'error') data = { status: 'error' }
  else if (status.status === 'ready' && status.value.phase === 'error') data = { status: 'error' }
  else if (status.status === 'ready' && status.value.phase === 'scanning') {
    data = { status: 'building', indexed: status.value.indexed, total: status.value.total }
  } else data = { status: 'loading' }
  return { data, refresh }
}
