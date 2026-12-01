import { useCallback, useEffect, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useIndexData } from '@/session'
import { localDate, type IndexedTask, type IndexStatus, type VaultIndex } from '@/vault'
import { watchDay } from './day-clock'

export type TaskData =
  | { status: 'loading' }
  /** The first reading of the vault is under way; tasks come when it ends. */
  | { status: 'building'; indexed: number; total: number }
  | { status: 'error' }
  | { status: 'ready'; tasks: IndexedTask[] }

const readStatus = (index: VaultIndex): Promise<IndexStatus> => index.status()
const anyNote = (changed: VaultPath[]) => changed.length > 0

/** Every task of the vault from the index, read again whenever a note changes or on `refresh`. */
export function useTaskData(): { data: TaskData; refresh: () => void } {
  const [version, setVersion] = useState(0)
  // A new reader for each `version`: useIndexData reads the index again when its reader changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const readTasks = useMemo(() => (index: VaultIndex) => index.tasks(), [version])
  const tasks = useIndexData(readTasks, anyNote)
  const status = useIndexData(readStatus)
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

/** Today's local date, 'AAAA-MM-DD'; follows midnight and a page shown again on another day. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDate(new Date()))
  // Given the date first shown: a day that turned before the effect ran is reported at once.
  const [shown] = useState(today)
  useEffect(() => watchDay(setToday, undefined, shown), [shown])
  return today
}
