import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import type { AppUpdateControls } from '@/features/settings'
import { UpdateNoticeView } from '@/app/offline/OfflineContext'
import { offlineStrings } from '@/app/offline/strings'
import { NOTHING_CHECKED, type AppUpdateState } from './app-update'
import type { AppUpdateController } from './controller'
import { appUpdateStrings } from './strings'

// The installed app's updates in the page: the top bar's notice and Configurações › Sobre. Without
// a controller (the web, development, tests) neither shows anything of it.

const AppUpdateContext = createContext<AppUpdateController | null>(null)

export function AppUpdateProvider({
  controller,
  children,
}: {
  controller: AppUpdateController | null
  children: ReactNode
}) {
  return <AppUpdateContext value={controller}>{children}</AppUpdateContext>
}

const noUpdates = () => () => undefined
const nothingChecked = () => NOTHING_CHECKED

function useAppUpdates(): { state: AppUpdateState; controller: AppUpdateController | null } {
  const controller = useContext(AppUpdateContext)
  const state = useSyncExternalStore(
    controller?.subscribe ?? noUpdates,
    controller?.getSnapshot ?? nothingChecked,
  )
  return { state, controller }
}

/** The installed app's updates, as Configurações › Sobre shows them; null without the app. */
export function useAppUpdateControls(): AppUpdateControls | null {
  const { state, controller } = useAppUpdates()
  return useMemo(
    () =>
      controller === null
        ? null
        : {
            check: state.check,
            found: state.found,
            checkNow: () => {
              void controller.checkNow()
            },
            apply: () => {
              void controller.apply()
            },
          },
    [state, controller],
  )
}

/**
 * The top bar's notice of a new version of the installed app. Only a version found shows: a look
 * that failed (no network) waits quietly for the next one, and Sobre tells about it.
 */
export function AppUpdateNotice() {
  const { state, controller } = useAppUpdates()
  const found = state.found
  if (controller === null || found === null) return null
  const message =
    found.step === 'available'
      ? offlineStrings.update.available
      : found.step === 'installing'
        ? offlineStrings.update.applying
        : found.step === 'blocked'
          ? appUpdateStrings.blocked
          : found.step === 'installed'
            ? appUpdateStrings.installed
            : appUpdateStrings.failed
  const retry = found.step === 'failed' || found.step === 'installed'
  return (
    <UpdateNoticeView
      message={message}
      // A version in place: trying again saves, then opens it.
      action={retry ? appUpdateStrings.retry : offlineStrings.update.action}
      // A failed installation looks again before it tries again.
      busy={found.step === 'installing' || (found.step === 'failed' && state.check === 'checking')}
      negative={found.step === 'blocked' || found.step === 'installed'}
      onAction={() => {
        void controller.apply()
      }}
    />
  )
}
