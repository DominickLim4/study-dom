import { createStore, del, get, set, type UseStore } from 'idb-keyval'

/** The shape the vault index stores; its entries are validated by the index itself. */
export interface StoredIndex {
  version: number
  entries: Record<string, unknown>
  search?: unknown
}

export interface IndexedDbIndexCache {
  load(vaultId: string): Promise<StoredIndex | null>
  save(vaultId: string, data: StoredIndex): Promise<void>
  clear(vaultId: string): Promise<void>
}

function isStoredIndex(value: unknown): value is StoredIndex {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { version, entries } = value as Record<string, unknown>
  return (
    typeof version === 'number' &&
    typeof entries === 'object' &&
    entries !== null &&
    !Array.isArray(entries)
  )
}

/**
 * The database the index cache uses for a storage namespace (see OpfsOptions.namespace), next to
 * the `<namespace>-local` database of the device's LocalStore.
 */
export function createIndexCacheName(namespace = 'study-dom'): string {
  return `${namespace}-index`
}

/**
 * The vault index's cache on this device, one record per vault id, in a database of its own. It
 * holds only derived data: losing it costs reading the vault again, nothing more. Errors are
 * passed on as the browser raised them; the index carries on without a cache.
 */
export function createIndexedDbIndexCache(databaseName: string): IndexedDbIndexCache {
  let store: UseStore | undefined
  const database = () => (store ??= createStore(databaseName, 'indexes'))
  return {
    load: async (vaultId) => {
      const value: unknown = await get(vaultId, database())
      return isStoredIndex(value) ? value : null
    },
    save: (vaultId, data) => set(vaultId, data, database()),
    clear: (vaultId) => del(vaultId, database()),
  }
}
