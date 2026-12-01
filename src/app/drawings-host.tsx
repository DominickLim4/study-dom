import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { DrawingPreviews, DrawingsRuntime } from '@/features/drawings'
import type { EmbedPreview, EmbedPreviews } from '@/features/notes'
import type { VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import { isDrawingPath } from '@/vault'
import { registerCommands } from './commands/registry'
import { navigate } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// Drawings are loaded on first use: a drawing shown in a pane, a "Novo desenho" command, a note
// that embeds a drawing, or a drawing change left by a page that closed. The feature itself is
// small; Excalidraw (most of the weight) loads later still, when something is actually drawn.

type DrawingsModule = typeof import('@/features/drawings')

let modulePromise: Promise<DrawingsModule> | null = null

function loadDrawingsModule(): Promise<DrawingsModule> {
  modulePromise ??= import('@/features/drawings').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

export interface LoadedDrawings {
  module: DrawingsModule
  runtime: DrawingsRuntime
  previews: DrawingPreviews
}

interface DrawingsHost {
  /** Loads the feature and makes the runtime of the open vault (once). */
  ensure: () => Promise<LoadedDrawings>
  loaded: LoadedDrawings | null
  /** Previews of embedded drawings for the notes; loads the feature only when a note has one. */
  previews: EmbedPreviews
  /** Creates an empty drawing (in drawings/ unless a folder is given) and returns its path. */
  create: (dir?: VaultPath) => Promise<VaultPath>
}

const DrawingsHostContext = createContext<DrawingsHost | null>(null)

/** Tries again to adopt changes of a page that just reloaded and still held its lock. */
const RECOVERY_RETRIES_MS = [300, 1500, 5000]
const DRAFT_PREFIX = 'drawing:'

function nameOf(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.excalidraw$/i, '')
}

/**
 * Embed previews that stand in at once and fill in when the drawings feature has loaded. Files
 * that are not drawings get none (the notes show their chip).
 */
function lazyPreviews(load: () => Promise<LoadedDrawings>): EmbedPreviews {
  return {
    create(path, label): EmbedPreview | null {
      if (!isDrawingPath(path)) return null
      const element = document.createElement('span')
      element.className = 'drawing-embed-slot'
      let inner: EmbedPreview | null = null
      let destroyed = false
      load().then(
        ({ previews }) => {
          if (destroyed) return
          inner = previews.create(path, label)
          if (inner !== null) element.replaceChildren(inner.element)
        },
        () => {
          element.textContent = strings.drawings.previewFailed
        },
      )
      return {
        element,
        destroy() {
          destroyed = true
          inner?.destroy()
        },
      }
    },
  }
}

interface Loader {
  ensure: () => Promise<LoadedDrawings>
  getLoaded: () => LoadedDrawings | null
  subscribe: (listener: () => void) => () => void
  /** Saves and closes the drawings of this vault; a later ensure() starts over. */
  close: () => void
}

function createLoader(
  vault: ReturnType<typeof useOpenVault>,
  session: ReturnType<typeof useSession>,
  announce: ReturnType<typeof useAnnounce>,
): Loader {
  let pending: Promise<LoadedDrawings> | null = null
  let loaded: LoadedDrawings | null = null
  const listeners = new Set<() => void>()
  const set = (next: LoadedDrawings | null) => {
    loaded = next
    for (const listener of [...listeners]) listener()
  }
  return {
    ensure() {
      if (pending !== null) return pending
      const promise = loadDrawingsModule().then((module) => {
        const runtime = module.createDrawingsRuntime({
          fs: vault.fs,
          recovery: session.recovery(),
          registerPendingWrite: session.registerPendingWrite,
        })
        runtime.onNotice((notice) => {
          const name = nameOf(notice.path)
          if (notice.kind === 'recovered') announce(strings.drawings.recovered(name), 'positive')
          else announce(strings.drawings.recoveryNeedsYou(name), 'negative')
        })
        return { module, runtime, previews: module.createDrawingPreviews(vault.fs) }
      })
      pending = promise
      promise.then(
        (result) => {
          if (pending === promise) set(result)
          else {
            result.runtime.dispose()
            result.previews.dispose()
          }
        },
        () => {
          if (pending === promise) pending = null
        },
      )
      return promise
    },
    getLoaded: () => loaded,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close() {
      const previous = pending
      pending = null
      if (loaded !== null) set(null)
      void previous?.then(
        (result) => {
          void result.runtime.flushAll().finally(() => {
            result.runtime.dispose()
            result.previews.dispose()
          })
        },
        () => undefined,
      )
    },
  }
}

export function DrawingsHostProvider({ children }: { children: ReactNode }) {
  const session = useSession()
  const vault = useOpenVault()
  const announce = useAnnounce()
  const loader = useMemo(() => createLoader(vault, session, announce), [vault, session, announce])
  const loaded = useSyncExternalStore(loader.subscribe, loader.getLoaded)
  const ensure = loader.ensure

  // A new vault: the drawings of the previous one are saved and closed.
  useEffect(
    () => () => {
      loader.close()
    },
    [loader],
  )

  // Drawing changes left by a page that closed are taken up when the vault opens.
  useEffect(() => {
    const store = session.recovery()
    if (store === null) return
    let cancelled = false
    const isCancelled = () => cancelled
    const check = async () => {
      await store.adoptOrphans().catch(() => [])
      if (isCancelled()) return
      if (!store.keys().some((key) => key.startsWith(DRAFT_PREFIX))) return
      const { runtime } = await ensure()
      if (!isCancelled()) await runtime.recover()
    }
    void check()
    const timers = RECOVERY_RETRIES_MS.map((ms) =>
      setTimeout(() => {
        void check()
      }, ms),
    )
    return () => {
      cancelled = true
      for (const timer of timers) clearTimeout(timer)
    }
  }, [ensure, session])

  const previews = useMemo(() => lazyPreviews(ensure), [ensure])
  const create = useCallback(
    async (dir?: VaultPath) => (await ensure()).runtime.create(dir),
    [ensure],
  )
  const host = useMemo(
    () => ({ ensure, loaded, previews, create }),
    [create, ensure, loaded, previews],
  )
  return <DrawingsHostContext value={host}>{children}</DrawingsHostContext>
}

export function useDrawingsHost(): DrawingsHost {
  const host = useContext(DrawingsHostContext)
  if (host === null) throw new Error('useDrawingsHost needs a DrawingsHostProvider above it')
  return host
}

/** The drawings commands of the palette; registered while a vault is open. */
export function useDrawingCommands(): void {
  const { create } = useDrawingsHost()
  const announce = useAnnounce()

  useEffect(
    () =>
      registerCommands([
        {
          id: 'drawings.new',
          title: strings.commands.newDrawing,
          group: strings.commands.groups.notes,
          keywords: ['desenho', 'diagrama', 'excalidraw', 'novo', 'criar', 'drawing'],
          run: async () => {
            try {
              navigate({ name: 'drawing', path: await create() })
            } catch {
              announce(strings.drawings.createFailed, 'negative')
            }
          },
        },
      ]),
    [announce, create],
  )
}
