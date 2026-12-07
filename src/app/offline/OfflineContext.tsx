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

/** How often the network state is read again, for a change whose event never arrived. */
const ONLINE_RECHECK_MS = 2000

function subscribeOnline(listener: () => void): () => void {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  // The events are not dependable: Firefox does not always send 'online' to a page that was loaded
  // without network (seen under Playwright). Reading the state again now and then covers that.
  const timer = setInterval(listener, ONLINE_RECHECK_MS)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
    clearInterval(timer)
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
  // Tries again when the network comes back, however that was learned (the event or a recheck).
  const wasOnline = useRef(online)
  useEffect(() => {
    if (online && !wasOnline.current) latest.current?.()
    wasOnline.current = online
  }, [online])
  // The browser can say it is online before requests get through (Chromium tells the page before
  // its service worker): that attempt fails, the part is reported missing again and no further
  // change of network state will come. While that is so, keep trying.
  const missingWhileOnline = online && snapshot.missing !== null
  useEffect(() => {
    if (!missingWhileOnline) return
    const timer = setTimeout(() => latest.current?.(), ONLINE_RECHECK_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [missingWhileOnline])
  if (online && snapshot.missing === null) return null
  return <p className="app-offline-hint">{text.notDownloaded}</p>
}

/**
 * The top bar's notice of a new version, with the action that applies it: the web app's (from its
 * service worker) and the installed app's share it.
 */
export function UpdateNoticeView({
  message,
  action,
  busy,
  negative = false,
  onAction,
}: {
  message: string
  action: string
  busy: boolean
  negative?: boolean
  onAction: () => void
}) {
  return (
    <div className="app-update" data-tone={negative ? 'negative' : undefined}>
      <p className="app-update-message" role="status" title={message}>
        {message}
      </p>
      <Button
        size="sm"
        className="app-update-action"
        busy={busy}
        disabled={busy}
        onClick={onAction}
      >
        {action}
      </Button>
    </div>
  )
}

/** The web app's notice of a new version, from its service worker. */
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
  return (
    <UpdateNoticeView
      message={message}
      action={text.update.action}
      busy={update.status === 'applying' || update.status === 'reloading'}
      negative={update.status === 'blocked'}
      onAction={() => {
        void controller.applyUpdate()
      }}
    />
  )
}
