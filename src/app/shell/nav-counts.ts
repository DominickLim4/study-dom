import { useEffect, useMemo, useState } from 'react'
import { useModules, type ModuleCount } from '@/kernel'
import type { VaultFS } from '@/platform/types'
import { useOpenVault, useVaultIndex } from '@/session'
import { trackIndexChanges, type VaultIndex } from '@/vault'
import { touchesFolders } from './touches-folders'

/** The quiet numbers of the navigation, by area; an area without one is left out. */
export type NavCounts = Readonly<Record<string, number>>

/** Changes reach the counts at most this often: a save while typing does not reread every task. */
const EVERY_MS = 2000
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

type Reading = Pick<ModuleCount, 'read' | 'log' | 'anywhere'>

interface Counter {
  area: string
  count: Reading
  folders: readonly string[]
}

// The counts of the app's own areas, read as a module's: Revisão, the reviews of today's queue (the
// same number Início states).
const APP_COUNTERS: readonly Counter[] = [
  {
    area: 'review',
    count: {
      read: ({ index }) =>
        index
          .reviewQueue(new Date().toISOString(), TIME_ZONE)
          .then((queue) => queue.counts.due + queue.fresh.length),
      log: true,
      anywhere: true,
    },
    folders: [],
  },
]

const NONE: NavCounts = {}

/**
 * The navigation's counts: the app's own and each module's `nav.count`, by area. Read when the vault
 * opens; a few seconds after a change of the index in the area's folders (in any, with `anywhere`),
 * gathering the changes that follow; at once when the event log changes (`logVersion`, which only
 * grows), for the counts with `log`; and at once when the day turns. A count that cannot be read is
 * left out; the screens say what failed.
 */
export function useNavCounts(today: string, logVersion: number): NavCounts {
  const modules = useModules()
  const index = useVaultIndex()
  const vault = useOpenVault()
  const [state, setState] = useState<{ index: VaultIndex; fs: VaultFS; value: NavCounts } | null>(
    null,
  )

  const counters = useMemo(
    () => [
      ...APP_COUNTERS,
      ...modules.modules.flatMap((definition) => {
        const count = definition.nav?.count
        return count === undefined
          ? []
          : [{ area: definition.id, count, folders: definition.folders ?? [] }]
      }),
    ],
    [modules],
  )

  // Reads `list` with this index and day, keeping each number by its area.
  const reader = useMemo(() => {
    if (index === null) return null
    const open = index
    const fs = vault.fs
    const keep = (area: string, value: number | null) => {
      setState((previous) => {
        const kept = previous?.index === open && previous.fs === fs ? previous.value : NONE
        const next: Record<string, number> = Object.fromEntries(
          Object.entries(kept).filter(([key]) => key !== area),
        )
        if (value !== null) next[area] = value
        return { index: open, fs, value: next }
      })
    }
    return (list: Iterable<Counter>, alive: () => boolean) => {
      for (const counter of list) {
        // A read that throws instead of rejecting is a failure like any other.
        new Promise<number>((resolve) => {
          resolve(counter.count.read({ fs, index: open }, today))
        }).then(
          (value) => {
            if (alive()) keep(counter.area, value)
          },
          () => {
            if (alive()) keep(counter.area, null)
          },
        )
      }
    }
  }, [index, vault, today])

  useEffect(() => {
    if (index === null || reader === null) return undefined
    let alive = true
    const isAlive = () => alive
    let timer: ReturnType<typeof setTimeout> | null = null
    const pending = new Set<Counter>()
    reader(counters, isAlive)
    // Only changes, and the index turning ready again (never the progress of a scan).
    const changes = trackIndexChanges()
    const stop = index.subscribe((event) => {
      if (!changes(event)) return
      const touched = counters.filter(
        (counter) =>
          counter.count.anywhere === true || touchesFolders(event.changed, counter.folders),
      )
      if (touched.length === 0) return
      for (const counter of touched) pending.add(counter)
      timer ??= setTimeout(() => {
        timer = null
        const due = [...pending]
        pending.clear()
        reader(due, isAlive)
      }, EVERY_MS)
    })
    return () => {
      alive = false
      if (timer !== null) clearTimeout(timer)
      stop()
    }
  }, [index, reader, counters])

  // The log changed (an attempt, a review): the counts that read it, read again.
  useEffect(() => {
    if (reader === null || logVersion === 0) return undefined
    let alive = true
    reader(
      counters.filter((counter) => counter.count.log === true),
      () => alive,
    )
    return () => {
      alive = false
    }
    // Only a change of the log reads again here; the rest is read above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logVersion])

  return state !== null && state.index === index && state.fs === vault.fs ? state.value : NONE
}
