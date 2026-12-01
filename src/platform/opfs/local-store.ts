import { createStore, del, get, set, type UseStore } from 'idb-keyval'
import { VaultFsError, type LocalStore } from '@/platform/types'

function toLocalStoreError(error: unknown): VaultFsError {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  if (name === 'QuotaExceededError') return new VaultFsError('quota', undefined, { cause: error })
  if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'ReferenceError') {
    return new VaultFsError('unavailable', undefined, { detail: 'device storage', cause: error })
  }
  return new VaultFsError('io', undefined, { detail: 'device storage', cause: error })
}

/** Device state in IndexedDB, in a database of its own so other stores can version theirs freely. */
export function createIndexedDbLocalStore(databaseName: string): LocalStore {
  let store: UseStore | undefined
  const useStore = () => (store ??= createStore(databaseName, 'values'))
  const guarded = async <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      return await operation()
    } catch (error) {
      throw toLocalStoreError(error)
    }
  }
  return {
    get: <T>(key: string) => guarded(() => get<T>(key, useStore())),
    set: (key, value) => guarded(() => set(key, value, useStore())),
    delete: (key) => guarded(() => del(key, useStore())),
  }
}
