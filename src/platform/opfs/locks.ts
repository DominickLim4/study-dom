import { VaultFsError } from '@/platform/types'

export type LockMode = 'exclusive' | 'shared'

export interface LockRequest {
  name: string
  mode: LockMode
}

function lockManager(): LockManager {
  if (typeof navigator === 'undefined' || !('locks' in navigator)) {
    throw new VaultFsError('unavailable', undefined, { detail: 'Web Locks are not supported' })
  }
  return navigator.locks
}

export function withLock<T>(name: string, mode: LockMode, task: () => Promise<T>): Promise<T> {
  return lockManager().request(name, { mode }, () => task())
}

/**
 * Takes every lock, then runs `task`. Locks are always taken in name order, so two callers that
 * need overlapping sets cannot deadlock; a name asked for in both modes is taken exclusively.
 */
export function withLocks<T>(requests: LockRequest[], task: () => Promise<T>): Promise<T> {
  const modes = new Map<string, LockMode>()
  for (const { name, mode } of requests) {
    if (modes.get(name) !== 'exclusive') modes.set(name, mode)
  }
  const ordered = [...modes].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const acquire = (index: number): Promise<T> => {
    const next = ordered[index]
    if (next === undefined) return task()
    return withLock(next[0], next[1], () => acquire(index + 1))
  }
  return acquire(0)
}

/** Takes an exclusive lock and keeps it until the returned function is called (or the page closes). */
export async function holdLock(name: string): Promise<() => void> {
  const manager = lockManager()
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await new Promise<void>((granted) => {
    void manager.request(name, { mode: 'exclusive' }, () => {
      granted()
      return held
    })
  })
  return release
}

/** Runs `task` under the lock only if nobody holds it right now; returns whether it ran. */
export function ifLockFree(name: string, task: () => Promise<void>): Promise<boolean> {
  return lockManager().request(name, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
    if (lock === null) return false
    await task()
    return true
  })
}
