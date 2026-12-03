import type { LocalStore } from '@/platform/types'
import {
  FOCUS_LIMITS,
  clearFocusSession,
  finishFocus,
  focusEndsAt,
  focusProgress,
  loadFocusSession,
  pauseFocus,
  resumeFocus,
  saveFocusSession,
  startFocus,
  type FocusEvent,
  type FocusProgress,
  type FocusSession,
  type FocusSubject,
  type RecordResult,
} from '@/vault'

// The focus timer of one vault on this page. The session is the vault's plain data in the
// device's store, read again whenever another tab may have changed it; the time shown is always
// computed from its timestamps, never by counting ticks (a background tab's timers are throttled).
// When the planned time is reached, whichever tab notices first writes the event; its id is the
// session's, so a second tab doing the same writes nothing new.

export type FocusNotice =
  /**
   * The session reached its planned time, or was stopped, and was recorded. A session that counted
   * up carries the break it suggests, about a fifth of the time done.
   */
  | { kind: 'recorded'; minutes: number; completed: boolean; breakMinutes?: number }
  /** Stopped before the minimum: nothing was recorded. */
  | { kind: 'too-short' }
  /** The event could not reach the vault or the device's outbox. */
  | { kind: 'failed' }

export interface FocusState {
  session: FocusSession | null
  /** As of the last `tick` (or change). */
  progress: FocusProgress | null
  /** The last ending, until the next start. */
  notice: FocusNotice | null
}

export interface FocusControllerOptions {
  local: LocalStore
  vaultId: string
  /** This device's id in the log. */
  device: () => Promise<string>
  /** Writes a finished session's event through the device's outbox. */
  record: (event: FocusEvent) => Promise<RecordResult>
  /** Tells the other tabs that the stored session changed. */
  broadcast?: () => void
  now?: () => Date
}

export interface FocusController {
  getState: () => FocusState
  subscribe: (listener: () => void) => () => void
  /** Reads the stored session again (another tab, a reload) and finishes it if its time is up. */
  refresh: () => Promise<void>
  /** Recomputes the time left from the clock, and finishes the session if its time is up. */
  tick: () => void
  /** Starts a session of `plannedMs`, or one that counts up (no planned end) with `countUp`. */
  start: (
    plannedMs: number,
    subject?: FocusSubject,
    options?: { countUp?: boolean },
  ) => Promise<void>
  pause: () => Promise<void>
  resume: () => Promise<void>
  /** Ends now: recorded when long enough, discarded otherwise. */
  stop: () => Promise<void>
  setSubject: (subject: FocusSubject | null) => Promise<void>
}

export const FOCUS_PRESETS_MIN = [10, 15, 25, 50, 90] as const
/** The length proposed in the custom field. */
export const FOCUS_DEFAULT_MIN = 25

/** The break a count-up session suggests: about a fifth of the focused time, at least a minute. */
export function suggestedBreakMinutes(focusedMinutes: number): number {
  return Math.max(1, Math.round(focusedMinutes / 5))
}

/** A length the vault accepts, in whole minutes. */
export function clampMinutes(minutes: number): number {
  const min = FOCUS_LIMITS.minDurationMs / 60_000
  const max = FOCUS_LIMITS.maxDurationMs / 60_000
  if (!Number.isFinite(minutes)) return min
  return Math.min(max, Math.max(min, Math.round(minutes)))
}

/** 'mm:ss', or 'h:mm:ss' from an hour up. */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return hours > 0
    ? `${String(hours)}:${two(minutes)}:${two(seconds)}`
    : `${two(minutes)}:${two(seconds)}`
}

export function createFocusController(options: FocusControllerOptions): FocusController {
  const now = options.now ?? (() => new Date())
  const { local, vaultId } = options
  let state: FocusState = { session: null, progress: null, notice: null }
  const listeners = new Set<() => void>()
  /** Sessions being finished here, by id: one ending at a time per session. */
  const finishing = new Set<string>()

  const set = (patch: Partial<FocusState>) => {
    state = { ...state, ...patch }
    for (const listener of [...listeners]) listener()
  }
  const progressOf = (session: FocusSession | null) =>
    session === null ? null : focusProgress(session, now())

  const store = async (session: FocusSession) => {
    await saveFocusSession(local, vaultId, session)
    options.broadcast?.()
  }

  /** Records the ending of `session` at the current time, then forgets it on this device. */
  const end = async (session: FocusSession, completed: boolean) => {
    if (finishing.has(session.id)) return
    finishing.add(session.id)
    try {
      const finish = finishFocus(session, now())
      let notice: FocusNotice
      if (finish.status === 'too-short') notice = { kind: 'too-short' }
      else {
        try {
          const result = await options.record(finish.event)
          const minutes = Math.round(finish.event.durationMs / 60_000)
          notice =
            result.status === 'failed'
              ? { kind: 'failed' }
              : session.countUp === true
                ? {
                    kind: 'recorded',
                    minutes,
                    completed,
                    breakMinutes: suggestedBreakMinutes(minutes),
                  }
                : { kind: 'recorded', minutes, completed }
        } catch {
          notice = { kind: 'failed' }
        }
      }
      await clearFocusSession(local, vaultId, session.id).catch(() => undefined)
      options.broadcast?.()
      if (state.session?.id === session.id) set({ session: null, progress: null, notice })
      else set({ notice })
    } finally {
      finishing.delete(session.id)
    }
  }

  const finishIfDue = (session: FocusSession | null) => {
    if (session === null) return
    const ends = focusEndsAt(session)
    if (ends !== null && ends.getTime() <= now().getTime()) void end(session, true)
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async refresh() {
      const session = await loadFocusSession(local, vaultId).catch(() => null)
      // A session another tab finished keeps its notice there; here it is just gone.
      set({ session, progress: progressOf(session) })
      finishIfDue(session)
    },

    tick() {
      const { session } = state
      if (session === null) return
      set({ progress: progressOf(session) })
      finishIfDue(session)
    },

    async start(plannedMs, subject, startOptions) {
      const device = await options.device()
      const countUp = startOptions?.countUp === true
      const session = startFocus(
        subject === undefined
          ? { device, plannedMs, countUp }
          : { device, plannedMs, subject, countUp },
        now(),
      )
      await store(session)
      set({ session, progress: progressOf(session), notice: null })
    },

    async pause() {
      const current = await loadFocusSession(local, vaultId).catch(() => state.session)
      if (current === null) return
      const session = pauseFocus(current, now())
      if (session !== current) await store(session)
      set({ session, progress: progressOf(session) })
    },

    async resume() {
      const current = await loadFocusSession(local, vaultId).catch(() => state.session)
      if (current === null) return
      const session = resumeFocus(current, now())
      if (session !== current) await store(session)
      set({ session, progress: progressOf(session) })
    },

    async stop() {
      const current = await loadFocusSession(local, vaultId).catch(() => state.session)
      if (current === null) {
        set({ session: null, progress: null })
        return
      }
      await end(current, false)
    },

    async setSubject(subject) {
      const current = await loadFocusSession(local, vaultId).catch(() => state.session)
      if (current === null) return
      const session: FocusSession = { ...current }
      if (subject === null) delete session.subject
      else session.subject = subject
      await store(session)
      set({ session, progress: progressOf(session) })
    },
  }
}
