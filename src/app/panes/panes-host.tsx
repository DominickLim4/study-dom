import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import {
  moduleSingle,
  navigate as navigateTo,
  parseHash,
  routeHref,
  type Route,
} from '@/app/router'
import {
  capacityFor,
  companionOf,
  companionShown,
  focusPane,
  focusedPane,
  initialLayout,
  isNotesArea,
  navigate,
  paneById,
  replaceGone,
  sameRoute,
  setRoute,
  type Companion,
  type PaneLayout,
} from './layout'
import { createBesideStore, type BesidePrefs, type BesideStore } from './beside-prefs'
import { createPaneStore, loadPaneLayout, type PaneStore } from './store'

// The panes of the open vault and the address bar, kept in step. The address is always the
// focused pane's route:
// - navigating (sidebar, palette, links, tabs) adds a history entry and changes the focused pane;
// - focusing another pane replaces the current entry with that pane's route (no entry per click);
// - opening a pane beside adds an entry, so back returns to the pane it was opened from;
// - every entry remembers which pane it was in, so back and forward go back to that pane (if it
//   still exists) and show the route there, and a reload shows the same panes and the same route.

const PANE_STATE = 'pane'

/** Opens notes where they already are: the pane whose tab group has the note, if any. */
/** The notes' tab groups, as the panes see them (each pane has the group with its own id). */
export interface NoteOwner {
  /** The pane whose tab group has the note open, or null. */
  find: (path: VaultPath) => string | null
  /** Moves the note's open tab into the pane `pane`, where it is then shown. */
  bring: (path: VaultPath, pane: string) => void
}

interface PanesHost {
  store: PaneStore
  /** How many panes fit side by side in this window. */
  capacity: number
  /** Shows `route` in a pane: the focused one through the address, any other one in place. */
  navigateIn: (id: string, route: Route, options?: { replace?: boolean }) => void
  focus: (id: string) => void
  setNoteOwner: (owner: NoteOwner | null) => void
  /** "Notas ao lado" on this device: their side and width. */
  beside: BesideStore
}

const PanesContext = createContext<PanesHost | null>(null)

function createOwnerSlot() {
  let lookup: NoteOwner | null = null
  return {
    set(next: NoteOwner | null) {
      lookup = next
    },
    find(path: VaultPath): string | null {
      return lookup?.find(path) ?? null
    },
    bring(path: VaultPath, pane: string): void {
      lookup?.bring(path, pane)
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function taggedPane(state: unknown): string | null {
  const pane = isRecord(state) ? state[PANE_STATE] : undefined
  return typeof pane === 'string' ? pane : null
}

/** Puts the focused pane's route in the address (replacing the entry) and tags the entry. */
function syncAddress(layout: PaneLayout): void {
  const pane = focusedPane(layout)
  // A module's address is also put in its right form (what the module did not understand left
  // out); the app's own routes keep the address as it was typed.
  const same =
    sameRoute(parseHash(location.hash), pane.route) &&
    (pane.route.name !== 'module' || location.hash === routeHref(pane.route))
  if (same && taggedPane(history.state) === pane.id) return
  const state = isRecord(history.state) ? history.state : {}
  history.replaceState(
    { ...state, [PANE_STATE]: pane.id },
    '',
    same ? location.href : routeHref(pane.route),
  )
  // replaceState does not announce the change; the route listeners still need to hear of it.
  if (!same) window.dispatchEvent(new HashChangeEvent('hashchange'))
}

type OwnerSlot = ReturnType<typeof createOwnerSlot>

/** Shows the address's route in the panes: in the focused pane, or in the one that already has it. */
function followAddress(store: PaneStore, owner: OwnerSlot): void {
  const route = parseHash(location.hash)
  const tagged = taggedPane(history.state)
  store.update((layout) => {
    let next = layout
    if (tagged !== null && tagged !== next.focused && paneById(next, tagged) !== undefined) {
      next = focusPane(next, tagged)
    }
    // A note another pane has open is shown there, which takes the focus (one tab per note);
    // so is a drawing another pane shows (one editor for each), or a module's place only one pane
    // may show (a problem).
    const holder =
      route.name === 'note'
        ? owner.find(route.path)
        : route.name === 'drawing' || moduleSingle(route)
          ? (next.panes.find((pane) => pane.id !== next.focused && sameRoute(pane.route, route))
              ?.id ?? null)
          : null
    const held = holder === null || holder === next.focused ? undefined : paneById(next, holder)
    if (held !== undefined) {
      if (route.name !== 'note' || isNotesArea(held.route)) {
        return setRoute(focusPane(next, held.id), held.id, route)
      }
      // The pane with the note's tab shows something else now (a course beside its notes): it is
      // never taken over. The tab comes to the focused pane, which shows the note.
      owner.bring(route.path, next.focused)
    }
    return navigate(next, route)
  })
  syncAddress(store.getSnapshot())
}

/**
 * The store the screens change. A navigation sets the address at once, but the browser announces
 * it (hashchange) only in a later task; a change made in between (a screen that finishes loading
 * and opens or focuses a pane) would put the focused pane's old route back in the address, and the
 * navigation would be lost. So an address not heard yet is followed before any change.
 */
function addressFirst(store: PaneStore, owner: OwnerSlot): PaneStore {
  return {
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
    update(change) {
      if (!sameRoute(parseHash(location.hash), focusedPane(store.getSnapshot()).route)) {
        followAddress(store, owner)
      }
      store.update(change)
    },
  }
}

/** Adds a history entry for the change about to be made (it then replaces this copy). */
export function addHistoryEntry(): void {
  history.pushState(history.state, '', location.href)
}

/**
 * The layout to start with: the stored one, with the address's route in its focused pane (an
 * address without a route is Início, as it always was).
 */
function startLayout(stored: PaneLayout | null): PaneLayout {
  const route = parseHash(location.hash)
  if (stored === null) return initialLayout(route)
  const tagged = taggedPane(history.state)
  const layout =
    tagged !== null && paneById(stored, tagged) !== undefined ? focusPane(stored, tagged) : stored
  return navigate(layout, route)
}

const PHONE_QUERY = '(max-width: 640px)'
const NARROW_QUERY = '(max-width: 1099px)'

function subscribeWidth(listener: () => void): () => void {
  const queries = [matchMedia(PHONE_QUERY), matchMedia(NARROW_QUERY)]
  for (const query of queries) query.addEventListener('change', listener)
  return () => {
    for (const query of queries) query.removeEventListener('change', listener)
  }
}

function currentCapacity(): number {
  if (matchMedia(PHONE_QUERY).matches) return capacityFor(640)
  if (matchMedia(NARROW_QUERY).matches) return capacityFor(1099)
  return capacityFor(1100)
}

export function PanesProvider({ local, children }: { local: LocalStore; children: ReactNode }) {
  const vault = useOpenVault()
  const vaultId = vault.info.vaultId
  const [loaded, setLoaded] = useState<{
    vaultId: string
    /** The layout as stored; `store` is the same, but follows the address before any change. */
    raw: PaneStore
    store: PaneStore
  } | null>(null)
  // Read only when the address changes; set by the notes area when it loads.
  const [owner] = useState(createOwnerSlot)
  const [beside] = useState(() => createBesideStore(local))
  const capacity = useSyncExternalStore(subscribeWidth, currentCapacity, () => 1)

  useEffect(() => {
    let alive = true
    const fs = vault.fs
    void loadPaneLayout(local, vaultId)
      .then(async (stored) => {
        if (stored === null) return null
        // Panes left on a note that is gone (deleted or moved elsewhere) show the recent notes.
        const gone = new Set<VaultPath>()
        for (const pane of stored.panes) {
          if (pane.route.name !== 'note') continue
          const stat = await fs.stat(pane.route.path).catch(() => undefined)
          if (stat === null) gone.add(pane.route.path)
        }
        return replaceGone(stored, (route) => route.name === 'note' && gone.has(route.path))
      })
      .then((stored) => {
        if (alive) {
          const raw = createPaneStore(local, vaultId, startLayout(stored))
          setLoaded({ vaultId, raw, store: addressFirst(raw, owner) })
        }
      })
    return () => {
      alive = false
    }
  }, [local, owner, vault, vaultId])

  const current = loaded?.vaultId === vaultId ? loaded : null
  const store = current?.store ?? null

  useEffect(() => {
    if (current === null) return
    const { raw } = current
    const onAddress = () => {
      followAddress(raw, owner)
    }
    const stop = raw.subscribe(() => {
      syncAddress(raw.getSnapshot())
    })
    window.addEventListener('hashchange', onAddress)
    syncAddress(raw.getSnapshot())
    return () => {
      stop()
      window.removeEventListener('hashchange', onAddress)
    }
  }, [current, owner])

  const setNoteOwner = useCallback(
    (next: NoteOwner | null) => {
      owner.set(next)
    },
    [owner],
  )

  const host = useMemo<PanesHost | null>(
    () =>
      store === null
        ? null
        : {
            store,
            capacity,
            navigateIn(id, route, options) {
              if (store.getSnapshot().focused === id) navigateTo(route, options)
              else store.update((layout) => setRoute(layout, id, route))
            },
            focus(id) {
              store.update((layout) => focusPane(layout, id, capacity))
            },
            setNoteOwner,
            beside,
          },
    [beside, capacity, setNoteOwner, store],
  )

  // The shell waits for the layout (a single read of the device, at most 400 ms).
  if (host === null) return null
  return <PanesContext value={host}>{children}</PanesContext>
}

export function usePanes(): PanesHost {
  const host = useContext(PanesContext)
  if (host === null) throw new Error('usePanes needs a PanesProvider above it')
  return host
}

export function usePaneLayout(): PaneLayout {
  const { store } = usePanes()
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

/** This device's "Notas ao lado" prefs: the side, the share and which columns are shown. */
export function useBesidePrefs(): BesidePrefs {
  const { beside } = usePanes()
  return useSyncExternalStore(beside.subscribe, beside.getSnapshot)
}

/** The pane a screen is drawn in, and navigation that stays in that pane. */
export interface PaneScope {
  id: string
  navigate: (route: Route, options?: { replace?: boolean }) => void
}

export const PaneScopeContext = createContext<PaneScope | null>(null)

export function usePaneScope(): PaneScope {
  const scope = useContext(PaneScopeContext)
  if (scope === null) throw new Error('usePaneScope needs a pane above it')
  return scope
}

/** The notes beside a course, if the panes are a course and its notes; `shown` side by side. */
export function useCompanion(): { companion: Companion | null; shown: boolean } {
  const { capacity } = usePanes()
  const layout = usePaneLayout()
  return { companion: companionOf(layout), shown: companionShown(layout, capacity) }
}
