import { useEffect, useState } from 'react'
import { taskFacts } from '@/features/tasks'
import { useVaultIndex } from '@/session'
import { trackIndexChanges, type VaultIndex } from '@/vault'
import type { NavCounts } from './NavList'

/** Changes reach the counts at most this often: a save while typing does not reread every task. */
const EVERY_MS = 2000
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

async function readCounts(index: VaultIndex, today: string): Promise<NavCounts> {
  const [tasks, queue] = await Promise.all([
    index.tasks(),
    index.reviewQueue(new Date().toISOString(), TIME_ZONE),
  ])
  // The same numbers Início states: tasks due today or late, and the reviews of today's queue.
  return { tasks: taskFacts(tasks, today).today, review: queue.counts.due + queue.fresh.length }
}

/** The sidebar's quiet counts: Tarefas for today, Revisão due; read again after changes. */
export function useNavCounts(today: string, logVersion: number): NavCounts {
  const index = useVaultIndex()
  const [counts, setCounts] = useState<{ index: VaultIndex; value: NavCounts } | null>(null)

  useEffect(() => {
    if (index === null) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const read = () => {
      timer = null
      readCounts(index, today).then(
        (value) => {
          if (alive) setCounts({ index, value })
        },
        () => {
          // A count that cannot be read is not shown; the screens say what failed.
          if (alive) setCounts({ index, value: {} })
        },
      )
    }
    read()
    // Only changes, and the index turning ready again (never the progress of a scan).
    const changes = trackIndexChanges()
    const stop = index.subscribe((event) => {
      if (!changes(event)) return
      timer ??= setTimeout(read, EVERY_MS)
    })
    return () => {
      alive = false
      if (timer !== null) clearTimeout(timer)
      stop()
    }
  }, [index, today, logVersion])

  return counts !== null && counts.index === index ? counts.value : {}
}
