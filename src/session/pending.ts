import type { VaultPath } from '@/platform/types'
import { pathKey } from '@/vault'

/**
 * Saves what a feature still holds for a path. Resolves true when nothing for that path is left
 * unsaved, false when text stays unsaved (a conflict, a storage error).
 */
export type PendingFlush = () => Promise<boolean>

/**
 * Unsaved buffers, by the file they belong to. Whoever is about to write a file from elsewhere
 * (marking a task from a list, for example) flushes that file's buffers first and waits.
 */
export interface PendingWrites {
  /** Adds a buffer for `path` until the returned function is called. */
  register(path: VaultPath, flush: PendingFlush): () => void
  /**
   * Flushes every buffer of `path` (a folder: of every file inside it), or of every path when none
   * is given.
   */
  flush(path?: VaultPath): Promise<boolean>
  /** Paths with at least one buffer registered. */
  paths(): VaultPath[]
}

interface Registration {
  path: VaultPath
  flush: PendingFlush
}

export function createPendingWrites(): PendingWrites {
  const registrations = new Set<Registration>()

  return {
    register(path, flush) {
      const registration = { path, flush }
      registrations.add(registration)
      return () => {
        registrations.delete(registration)
      }
    },

    async flush(path) {
      const key = path === undefined ? null : pathKey(path)
      const chosen = [...registrations].filter((registration) => {
        if (key === null) return true
        const own = pathKey(registration.path)
        return own === key || own.startsWith(`${key}/`)
      })
      const results = await Promise.allSettled(chosen.map((registration) => registration.flush()))
      return results.every((result) => result.status === 'fulfilled' && result.value)
    },

    paths: () => [...new Set([...registrations].map((registration) => registration.path))],
  }
}
