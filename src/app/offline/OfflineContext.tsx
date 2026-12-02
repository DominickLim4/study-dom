import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { OfflineControls } from '@/features/settings'
import { Button } from '@/ui'
import { inactiveOffline, type OfflineController, type OfflineSnapshot } from './controller'
import { offlineStrings as text } from './strings'
import './offline.css'

const OfflineContext = createContext<OfflineController>(inactiveOffline)

export function OfflineProvider({
  controller,
  children,
}: {
  controller: OfflineController
  children: ReactNode
}) {
  return <OfflineContext value={controller}>{children}</OfflineContext>
}

export function useOffline(): { snapshot: OfflineSnapshot; controller: OfflineController } {
  const controller = useContext(OfflineContext)
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  return { snapshot, controller }
}

/** Offline use and updates, as Configurações shows them. */
export function useOfflineControls(): OfflineControls {
  const { snapshot, controller } = useOffline()
  // Stable actions: the settings refresh what is cached when they open, not on every change.
  const actions = useMemo(
    () => ({
      refresh: () => {
        void controller.refreshStorage()
      },
      downloadAll: () => {
        void controller.downloadAll()
      },
      cancelDownload: controller.cancelDownload,
      clearCache: controller.clearCache,
      applyUpdate: () => {
        void controller.applyUpdate()
      },
    }),
    [controller],
  )
  return useMemo(
    () => ({
      support: snapshot.support,
      groups: snapshot.storage?.groups ?? null,
      download: snapshot.download,
      update: snapshot.update.status,
      newVersion: snapshot.newVersion,
      ...actions,
    }),
    [snapshot, actions],
  )
}

function subscribeOnline(listener: () => void): () => void {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}

/** What the browser says about the network (true when it does not know). */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  )
}

/**
 * Under a "could not load" message: says when the cause is a part of the app never downloaded
 * while there is no network, and tries again by itself when the network comes back.
 */
export function OfflineHint({ onOnline }: { onOnline?: () => void }) {
  const online = useOnline()
  const { snapshot } = useOffline()
  const latest = useRef(onOnline)
  useLayoutEffect(() => {
    latest.current = onOnline
  })
  // Subscribed once: the 'online' event itself re-renders this component (useOnline), and a
  // listener replaced in the middle of an event's dispatch would miss that very event.
  useEffect(() => {
    const listener = () => {
      latest.current?.()
    }
    window.addEventListener('online', listener)
    return () => {
      window.removeEventListener('online', listener)
    }
  }, [])
  if (online && snapshot.missing === null) return null
  return <p className="app-offline-hint">{text.notDownloaded}</p>
}

/** The status line's notice of a new version, with the action that applies it. */
export function UpdateNotice() {
  const { snapshot, controller } = useOffline()
  const { update } = snapshot
  if (update.status === 'none') return null
  const message =
    update.status === 'available'
      ? text.update.available
      : update.status === 'blocked'
        ? update.where === 'here'
          ? text.update.blockedHere
          : text.update.blockedElsewhere
        : text.update.applying
  const busy = update.status === 'applying' || update.status === 'reloading'
  return (
    <div className="app-update" data-tone={update.status === 'blocked' ? 'negative' : undefined}>
      <p className="app-update-message" role="status" title={message}>
        {message}
      </p>
      <Button
        size="sm"
        className="app-update-action"
        busy={busy}
        disabled={busy}
        onClick={() => {
          void controller.applyUpdate()
        }}
      >
        {text.update.action}
      </Button>
    </div>
  )
}
