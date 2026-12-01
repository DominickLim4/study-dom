import { ulid } from 'ulid'
import { VaultFsError, type RecoveryStore } from '@/platform/types'
import { holdLock } from './locks'

// Recovery entries live in localStorage: it is synchronous, so a page can still write to it while
// it goes away, and it survives a crash or a closed tab. Keys:
//   <namespace>:recovery:<vaultId>:<pageId>:<key>
// Every page holds a Web Lock named after its id for as long as it lives; an entry whose page
// lock is free belongs to a page that is gone, and another page may adopt it.

export interface WebRecoveryOptions {
  namespace: string
  /** Returns the storage to use; may throw, as localStorage does when site data is blocked. */
  storage?: () => Storage
  locks?: () => LockManager
}

export interface WebRecoveryPage {
  recovery(vaultId: string): RecoveryStore
  /** Lets go of this page's lock, as closing the tab would; its entries stay. */
  close(): Promise<void>
}

const PAGE_ID_LENGTH = 26

function defaultStorage(): Storage {
  const storage = (globalThis as { localStorage?: Storage }).localStorage
  if (storage === undefined)
    throw new VaultFsError('unavailable', undefined, { detail: 'no localStorage' })
  return storage
}

function defaultLocks(): LockManager {
  const locks = (globalThis as { navigator?: { locks?: LockManager } }).navigator?.locks
  if (locks === undefined)
    throw new VaultFsError('unavailable', undefined, { detail: 'no Web Locks' })
  return locks
}

function isQuotaError(error: unknown): boolean {
  if (!(error instanceof Error || error instanceof DOMException)) return false
  const code = (error as { code?: unknown }).code
  return (
    error.name === 'QuotaExceededError' ||
    error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014
  )
}

function toRecoveryError(error: unknown): VaultFsError {
  if (error instanceof VaultFsError) return error
  if (isQuotaError(error)) {
    return new VaultFsError('quota', undefined, {
      detail: 'recovery storage is full',
      cause: error,
    })
  }
  return new VaultFsError('unavailable', undefined, { detail: 'recovery storage', cause: error })
}

export function createWebRecoveryPage(options: WebRecoveryOptions): WebRecoveryPage {
  const storage = options.storage ?? defaultStorage
  const locks = options.locks ?? defaultLocks
  const pageId = ulid()
  const lockName = (page: string) => `${options.namespace}:recovery-page:${page}`
  // Held for the page's whole life. Without Web Locks no other page can tell this one is alive,
  // so no page adopts anything (see adoptOrphans) and entries simply wait.
  const held: Promise<(() => void) | null> = (async () => {
    try {
      locks()
      return await holdLock(lockName(pageId))
    } catch {
      return null
    }
  })()
  const stores = new Map<string, RecoveryStore>()

  function storeFor(vaultId: string): RecoveryStore {
    const vaultPrefix = `${options.namespace}:recovery:${vaultId}:`
    const ownPrefix = `${vaultPrefix}${pageId}:`

    /** Every key of this vault: [full key, owner page, key]. */
    function entries(): [string, string, string][] {
      const target = storage()
      const found: [string, string, string][] = []
      for (let index = 0; index < target.length; index++) {
        const full = target.key(index)
        if (full?.startsWith(vaultPrefix) !== true) continue
        const rest = full.slice(vaultPrefix.length)
        if (rest.charAt(PAGE_ID_LENGTH) !== ':') continue
        found.push([full, rest.slice(0, PAGE_ID_LENGTH), rest.slice(PAGE_ID_LENGTH + 1)])
      }
      return found
    }

    function ownKeys(): string[] {
      return entries()
        .filter(([, owner]) => owner === pageId)
        .map(([, , key]) => key)
    }

    async function adoptFrom(owner: string): Promise<string[]> {
      const adopted: string[] = []
      // Holding the gone page's lock keeps a second page from adopting the same entries.
      await locks().request(lockName(owner), { ifAvailable: true }, (lock) => {
        if (lock === null) return
        const target = storage()
        const taken = new Set(ownKeys())
        for (const [full, entryOwner, key] of entries()) {
          if (entryOwner !== owner) continue
          const value = target.getItem(full)
          if (value === null) continue
          let next = key
          for (let number = 2; taken.has(next); number++) next = `${key} (${String(number)})`
          try {
            target.setItem(ownPrefix + next, value)
          } catch {
            // No room to copy it: it stays with the gone page and can be adopted later.
            continue
          }
          target.removeItem(full)
          taken.add(next)
          adopted.push(next)
        }
      })
      return adopted
    }

    return {
      keys() {
        try {
          return ownKeys()
        } catch {
          return []
        }
      },
      get(key) {
        try {
          return storage().getItem(ownPrefix + key)
        } catch {
          return null
        }
      },
      set(key, value) {
        try {
          storage().setItem(ownPrefix + key, value)
        } catch (error) {
          throw toRecoveryError(error)
        }
      },
      remove(key) {
        try {
          storage().removeItem(ownPrefix + key)
        } catch {
          // Nothing to remove where there is no storage.
        }
      },
      async adoptOrphans() {
        if ((await held) === null) return []
        let owners: Set<string>
        try {
          owners = new Set(
            entries()
              .map(([, owner]) => owner)
              .filter((owner) => owner !== pageId),
          )
        } catch {
          return []
        }
        const adopted: string[] = []
        for (const owner of owners) {
          try {
            adopted.push(...(await adoptFrom(owner)))
          } catch {
            // Storage or locks failed for this owner; its entries stay where they are.
          }
        }
        return adopted
      },
    }
  }

  return {
    recovery(vaultId) {
      let store = stores.get(vaultId)
      if (store === undefined) {
        store = storeFor(vaultId)
        stores.set(vaultId, store)
      }
      return store
    },
    async close() {
      ;(await held)?.()
    },
  }
}
