import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { LocalStore, VaultFS } from '@/platform/types'
import { useOpenVault } from '@/session'
import {
  changeRoadmapCategories,
  readRoadmapCategories,
  type RoadmapCategoryChange,
  type RoadmapCategoryList,
} from '@/vault'

// The listed roadmap categories (their order and the empty ones), read from the vault's shared
// settings once per vault and shared by the list and its dialogs; and which sections of the list
// are closed, remembered on this device for each vault (never in the vault).

export type CategoryListState =
  { status: 'loading' } | { status: 'error' } | ({ status: 'ready' } & RoadmapCategoryList)

interface CategoryStore {
  get: () => CategoryListState
  subscribe: (listener: () => void) => () => void
  reload: () => void
  change: (change: RoadmapCategoryChange) => Promise<RoadmapCategoryList>
  /** Shows a list just written elsewhere (a rename or a removal). */
  show: (list: RoadmapCategoryList) => void
}

const stores = new WeakMap<VaultFS, CategoryStore>()

function createStore(fs: VaultFS): CategoryStore {
  let state: CategoryListState = { status: 'loading' }
  let reading = 0
  const listeners = new Set<() => void>()
  const set = (next: CategoryListState) => {
    state = next
    for (const listener of [...listeners]) listener()
  }
  const store: CategoryStore = {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    reload() {
      const mine = ++reading
      readRoadmapCategories(fs).then(
        (list) => {
          if (mine === reading) set({ status: 'ready', ...list })
        },
        () => {
          if (mine === reading) set({ status: 'error' })
        },
      )
    },
    async change(change) {
      const list = await changeRoadmapCategories(fs, change)
      store.show(list)
      return list
    },
    show(list) {
      // A read still in flight would bring back an older list.
      reading++
      set({ status: 'ready', ...list })
    },
  }
  return store
}

function storeOf(fs: VaultFS): CategoryStore {
  let store = stores.get(fs)
  if (store === undefined) {
    store = createStore(fs)
    stores.set(fs, store)
  }
  return store
}

/** The listed categories of the open vault, read again each time a screen using them shows. */
export function useCategoryList(): {
  state: CategoryListState
  change: (change: RoadmapCategoryChange) => Promise<RoadmapCategoryList>
  show: (list: RoadmapCategoryList) => void
} {
  const vault = useOpenVault()
  const store = storeOf(vault.fs)
  useEffect(() => {
    store.reload()
  }, [store])
  const state = useSyncExternalStore(store.subscribe, store.get)
  return { state, change: store.change, show: store.show }
}

/** The key under which a vault's closed sections are kept on the device. */
export function collapsedKey(vaultId: string): string {
  return `roadmap-categories-collapsed:${vaultId}`
}

/** The key of the "Sem categoria" section among the closed ones (no category has an empty key). */
export const NONE_KEY = ''

/**
 * The sections the person closed, by category key: null until the device answers (a device that
 * does not answer gives none). A change shows at once and is saved on the device.
 */
export function useCollapsedCategories(
  local: LocalStore,
  vaultId: string,
): { collapsed: ReadonlySet<string> | null; toggle: (key: string) => void } {
  const [state, setState] = useState<{ vaultId: string; keys: ReadonlySet<string> } | null>(null)
  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
  })
  useEffect(() => {
    let alive = true
    const finish = (keys: string[]) => {
      if (alive) setState({ vaultId, keys: new Set(keys) })
    }
    local.get<unknown>(collapsedKey(vaultId)).then(
      (stored) => {
        finish(
          Array.isArray(stored)
            ? stored.filter((key): key is string => typeof key === 'string')
            : [],
        )
      },
      () => {
        finish([])
      },
    )
    return () => {
      alive = false
    }
  }, [local, vaultId])

  const toggle = useCallback(
    (key: string) => {
      const current = latest.current
      if (current?.vaultId !== vaultId) return
      const keys = new Set(current.keys)
      if (keys.has(key)) keys.delete(key)
      else keys.add(key)
      const next = { vaultId, keys }
      latest.current = next
      setState(next)
      local.set(collapsedKey(vaultId), [...keys].sort()).catch(() => undefined)
    },
    [local, vaultId],
  )
  return { collapsed: state?.vaultId === vaultId ? state.keys : null, toggle }
}
