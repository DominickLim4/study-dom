import type { TypedNote, TypedNotes } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { pathKey } from '@/vault'

// The notes the probe types ('sonda'), as a module's typed notes are: known only while its provider
// is mounted, emptied when it goes. A test says which notes the probe knows, by path and title.

export interface ProbeNotes extends TypedNotes {
  /** The notes the probe knows from now on, by path, with their titles (the test's handle). */
  know(titles: Readonly<Record<VaultPath, string>>): void
  /** Feeds the notes while the probe's provider is mounted; the returned function empties them. */
  attach(): () => void
}

export function createProbeNotes(): ProbeNotes {
  let known = new Map<string, TypedNote>()
  let attached = false
  let version = 0
  const listeners = new Set<() => void>()
  const changed = () => {
    version++
    for (const listener of [...listeners]) listener()
  }

  return {
    get: (path) => (attached ? (known.get(pathKey(path)) ?? null) : null),
    version: () => version,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    know(titles) {
      known = new Map(
        Object.entries(titles).map(([path, title]) => [pathKey(path), { type: 'sonda', title }]),
      )
      changed()
    },
    attach() {
      attached = true
      changed()
      return () => {
        attached = false
        changed()
      }
    },
  }
}
