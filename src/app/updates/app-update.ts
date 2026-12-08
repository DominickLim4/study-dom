// Updates of the app installed on the computer, as a pure state machine and a schedule. The app
// looks for a new version by itself, quietly; a version found waits for the person to accept,
// then the open edits are saved and only then is it downloaded, checked and installed.

/** How long after opening the first look waits, so the app's own start comes first. */
export const FIRST_CHECK_MS = 10_000
/** How often an open app looks again. */
export const CHECK_EVERY_MS = 6 * 60 * 60_000
/** After a look that failed (no network, a bad answer): sooner than the interval, without hurry. */
export const RETRY_MS = 30 * 60_000

/** The last look for a new version: when it started and whether it got an answer. */
export interface LastCheck {
  at: number
  ok: boolean
}

/** How long to wait, from `now`, before looking again. */
export function checkDelay(last: LastCheck | null, now: number): number {
  if (last === null) return FIRST_CHECK_MS
  const every = last.ok ? CHECK_EVERY_MS : RETRY_MS
  // A clock moved back never makes the wait longer than the interval itself.
  return Math.min(every, Math.max(0, last.at + every - now))
}

/** The look itself: never yet, under way, answered, or without an answer. */
export type CheckStatus = 'idle' | 'checking' | 'done' | 'failed'

/**
 * What happened to the version found: waiting for the person, being saved and installed, stopped
 * by text that could not be saved, stopped by a failed download or signature (nothing changed), or
 * in place but not opened, because text typed during the download could not be saved (it opens at
 * the next start of the app).
 */
export type InstallStep = 'available' | 'installing' | 'blocked' | 'failed' | 'installed'

export interface AppUpdateState {
  check: CheckStatus
  found: { version: string; step: InstallStep } | null
}

export type AppUpdateEvent =
  | { type: 'checking' }
  | { type: 'found'; version: string }
  /** This is the latest version published. */
  | { type: 'latest' }
  | { type: 'check-failed' }
  | { type: 'accept' }
  /** The open edits could not be saved: nothing was downloaded. */
  | { type: 'unsaved' }
  | { type: 'install-failed' }
  /** The new version is in place, but what was typed during the download could not be saved. */
  | { type: 'installed-unsaved' }

export const NOTHING_CHECKED: AppUpdateState = { check: 'idle', found: null }

export function nextAppUpdateState(state: AppUpdateState, event: AppUpdateEvent): AppUpdateState {
  const found = state.found
  // A version in place stays so: it opens at the next start, whatever a look answers meanwhile.
  if (found?.step === 'installed') return state
  // Once the installation starts, the app closes into the new version or reports why not.
  if (found?.step === 'installing') {
    switch (event.type) {
      case 'unsaved':
        return { ...state, found: { ...found, step: 'blocked' } }
      case 'install-failed':
        return { ...state, found: { ...found, step: 'failed' } }
      case 'installed-unsaved':
        return { ...state, found: { ...found, step: 'installed' } }
      default:
        return state
    }
  }
  switch (event.type) {
    case 'checking':
      return { ...state, check: 'checking' }
    case 'found':
      return {
        check: 'done',
        found:
          found?.version === event.version ? found : { version: event.version, step: 'available' },
      }
    case 'latest':
      return { check: 'done', found: null }
    case 'check-failed':
      return { ...state, check: 'failed' }
    case 'accept':
      return found === null ? state : { ...state, found: { ...found, step: 'installing' } }
    case 'unsaved':
    case 'install-failed':
    case 'installed-unsaved':
      return state
  }
}
