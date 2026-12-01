import type { IndexCache, StoredIndex } from './types'

/** An IndexCache kept in memory, copying on the way in and out as a browser store would. */
export function createMemoryIndexCache(): IndexCache & {
  readonly stored: Map<string, StoredIndex>
} {
  const stored = new Map<string, StoredIndex>()
  return {
    stored,
    load: (vaultId) =>
      Promise.resolve().then(() => {
        const data = stored.get(vaultId)
        return data === undefined ? null : structuredClone(data)
      }),
    save: (vaultId, data) =>
      Promise.resolve().then(() => {
        stored.set(vaultId, structuredClone(data))
      }),
    clear: (vaultId) =>
      Promise.resolve().then(() => {
        stored.delete(vaultId)
      }),
  }
}
