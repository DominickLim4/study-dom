import type { AppUpdate, AppUpdates } from '@/platform/types'
import {
  NOTHING_CHECKED,
  checkDelay,
  nextAppUpdateState,
  type AppUpdateEvent,
  type AppUpdateState,
  type LastCheck,
} from './app-update'

// The page's side of the installed app's updates: looks for a new version now and then, quietly,
// and installs one only when the person accepts, after the open edits are saved. A look or an
// installation that fails never stops the app: the state says so and the person may try again.

export interface AppUpdateController {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => AppUpdateState
  /** Looks for a new version now (the person asked, or tries again). */
  checkNow: () => Promise<void>
  /** Saves the open edits, then downloads, checks and installs the version found. */
  apply: () => Promise<void>
  stop: () => void
}

export interface AppUpdateOptions {
  updates: AppUpdates
  /** Saves every pending edit of the app; false when text stays unsaved. */
  flush: () => Promise<boolean>
  now?: () => number
  /**
   * Calls back when the computer may have slept past a look (the window shows again, the network
   * comes back): timers do not run while it sleeps.
   */
  onWake?: (listener: () => void) => () => void
}

function wakeOfWindow(listener: () => void): () => void {
  const visible = () => {
    if (document.visibilityState === 'visible') listener()
  }
  document.addEventListener('visibilitychange', visible)
  window.addEventListener('online', listener)
  return () => {
    document.removeEventListener('visibilitychange', visible)
    window.removeEventListener('online', listener)
  }
}

export function startAppUpdates({
  updates,
  flush,
  now = Date.now,
  onWake = wakeOfWindow,
}: AppUpdateOptions): AppUpdateController {
  let state = NOTHING_CHECKED
  const listeners = new Set<() => void>()
  let last: LastCheck | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let checking: Promise<void> | null = null
  let applying = false
  let stopped = false
  /** The version found by the last look, ready to install; null after an installation failed. */
  let pending: AppUpdate | null = null
  /** The version put in place but not opened yet: text typed during the download stayed unsaved. */
  let installed: AppUpdate | null = null

  function dispatch(event: AppUpdateEvent): void {
    const next = nextAppUpdateState(state, event)
    if (next === state) return
    state = next
    for (const listener of listeners) listener()
  }

  // Read through a function: the state changes across the awaits below.
  const found = () => state.found
  const installing = () => found()?.step === 'installing'

  function schedule(): void {
    clearTimeout(timer)
    if (stopped) return
    timer = setTimeout(
      () => {
        void checkNow()
      },
      checkDelay(last, now()),
    )
  }

  function checkNow(): Promise<void> {
    if (stopped || installing()) return Promise.resolve()
    checking ??= look().finally(() => {
      checking = null
      schedule()
    })
    return checking
  }

  async function look(): Promise<void> {
    last = { at: now(), ok: false }
    dispatch({ type: 'checking' })
    try {
      const update = await updates.check()
      last = { at: last.at, ok: true }
      if (installing()) return
      pending = update
      dispatch(update === null ? { type: 'latest' } : { type: 'found', version: update.version })
    } catch {
      dispatch({ type: 'check-failed' })
    }
  }

  /**
   * Saves what was typed while the new version downloaded, then opens it; when that cannot be
   * saved, the app stays open and the new version opens at its next start.
   */
  async function open(update: AppUpdate): Promise<void> {
    const saved = await flush().catch(() => false)
    if (!saved) {
      installed = update
      dispatch({ type: 'installed-unsaved' })
      return
    }
    await update.restart()
  }

  async function apply(): Promise<void> {
    if (applying || stopped || found() === null || installing()) return
    applying = true
    try {
      if (installed !== null) {
        await open(installed).catch(() => undefined)
        return
      }
      // After a failed installation, look again: the release may have been fixed or replaced.
      if (pending === null) await checkNow()
      const update = pending
      // The look found nothing new (the release was withdrawn) or could not tell.
      if (update === null || found()?.version !== update.version) return
      dispatch({ type: 'accept' })
      const saved = await flush().catch(() => false)
      if (!saved) {
        dispatch({ type: 'unsaved' })
        return
      }
      try {
        // On Windows, success ends here: the installer closes the app and opens the new version.
        await update.install()
      } catch {
        pending = null
        dispatch({ type: 'install-failed' })
        return
      }
      // On a Mac the new version is in place, and the person may have typed during the download.
      await open(update).catch(() => undefined)
    } finally {
      applying = false
    }
  }

  const unwake = onWake(() => {
    if (checking === null && last !== null && checkDelay(last, now()) === 0) void checkNow()
  })
  schedule()

  return {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => state,
    checkNow,
    apply,
    stop: () => {
      stopped = true
      clearTimeout(timer)
      unwake()
    },
  }
}
