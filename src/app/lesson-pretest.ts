import {
  parsePretestEnabled,
  parsePretestSeen,
  withPretestSeen,
  type PretestControls,
  type PretestState,
} from '@/features/courses/reader/pretest'
import type { LocalStore } from '@/platform/types'

// "Antes de ler" on the device (keys and values documented in features/courses/reader/pretest.ts):
// read once when the vault opens; every change is saved before it is shown, one after another,
// and a device that refuses to save still gets the change for this page.

const ENABLED_KEY = 'lesson-pretest'
const seenKey = (vaultId: string) => `lesson-pretest-seen:${vaultId}`

export function createPretestStore(local: LocalStore, vaultId: string): PretestControls {
  let value: PretestState | null = null
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const listener of [...listeners]) listener()
  }
  let queue: Promise<void> = Promise.all([
    local.get<unknown>(ENABLED_KEY),
    local.get<unknown>(seenKey(vaultId)),
  ]).then(
    ([enabled, seen]) => {
      value = { enabled: parsePretestEnabled(enabled), seen: parsePretestSeen(seen) }
      emit()
    },
    () => {
      value = { enabled: true, seen: [] }
      emit()
    },
  )
  const change = (
    next: (current: PretestState) => PretestState,
    save: (changed: PretestState) => Promise<void>,
  ): Promise<void> => {
    queue = queue.then(async () => {
      const current = value ?? { enabled: true, seen: [] }
      const changed = next(current)
      if (changed === current) return
      await save(changed).catch(() => undefined)
      value = changed
      emit()
    })
    return queue
  }
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setEnabled: (enabled) =>
      change(
        (current) => (current.enabled === enabled ? current : { ...current, enabled }),
        () => local.set(ENABLED_KEY, { v: 1, enabled }),
      ),
    markSeen: (key) =>
      change(
        (current) => {
          const seen = withPretestSeen(current.seen, key)
          return seen === current.seen ? current : { ...current, seen }
        },
        (changed) => local.set(seenKey(vaultId), { v: 1, lessons: changed.seen }),
      ),
  }
}
