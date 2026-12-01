import { useCallback, useMemo, useState } from 'react'
import { useIndexData } from '@/session'
import type { IndexStatus, IndexedProblem, VaultIndex } from '@/vault'

export type ProblemsData =
  | { status: 'loading' }
  /** The first reading of the vault is under way; problems come when it ends. */
  | { status: 'building'; indexed: number; total: number }
  | { status: 'error' }
  | { status: 'ready'; problems: IndexedProblem[] }

const readStatus = (index: VaultIndex): Promise<IndexStatus> => index.status()

/** Every problem of the vault from the index, read again on every change it reports. */
export function useProblemsData(): { data: ProblemsData; refresh: () => void } {
  const [version, setVersion] = useState(0)
  // A new reader for each `version`: useIndexData reads the index again when its reader changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const read = useMemo(() => (index: VaultIndex) => index.problems(), [version])
  const problems = useIndexData(read)
  const status = useIndexData(readStatus)
  const refresh = useCallback(() => {
    setVersion((value) => value + 1)
  }, [])

  let data: ProblemsData
  if (problems.status === 'ready') data = { status: 'ready', problems: problems.value }
  else if (problems.status === 'error' || status.status === 'error') data = { status: 'error' }
  else if (status.status === 'ready' && status.value.phase === 'error') data = { status: 'error' }
  else if (status.status === 'ready' && status.value.phase === 'scanning') {
    data = { status: 'building', indexed: status.value.indexed, total: status.value.total }
  } else data = { status: 'loading' }
  return { data, refresh }
}
