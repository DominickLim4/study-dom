import { ulid } from 'ulid'
import { z } from 'zod'
import type { LocalStore } from '@/platform/types'
import {
  FOCUS_LIMITS,
  InvalidEventError,
  LOG_VERSION,
  checkEvent,
  focusSubjectSchema,
  isDeviceId,
  type FocusEvent,
  type FocusSubject,
} from './log/events'

// A focus session while it runs: plain data the screen keeps in the device's local store, so it
// survives a reload and is seen by every tab, and turns into one `focus` event when it ends (F1).
// The event's id is decided when the session starts: whichever tab or reload finishes it, the log
// holds it once (appending refuses an id already in the file; reading drops repeated ids).

export const FOCUS_SESSION_VERSION = 1

export interface FocusSession {
  v: typeof FOCUS_SESSION_VERSION
  /** The id of the focus event this session becomes. */
  id: string
  device: string
  startedAt: string
  /**
   * The focused time asked for; the session ends when it is reached. A session that counts up
   * has no planned end of its own: it carries the longest length the log accepts, as a ceiling.
   */
  plannedMs: number
  /** Counts up from zero instead of down to a planned end; ended by the person. */
  countUp?: true
  /** Pauses in order; only the last may be open (no `to`). */
  pauses: { from: string; to?: string }[]
  subject?: FocusSubject
}

const isoTime = z.iso.datetime({ precision: 3 })

const sessionSchema = z
  .object({
    v: z.literal(FOCUS_SESSION_VERSION),
    id: z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/u),
    device: z.string().refine(isDeviceId),
    startedAt: isoTime,
    plannedMs: z.number().int().min(FOCUS_LIMITS.minDurationMs).max(FOCUS_LIMITS.maxDurationMs),
    pauses: z.array(z.object({ from: isoTime, to: isoTime.optional() })).max(1000),
    subject: focusSubjectSchema.optional(),
    countUp: z.literal(true).optional(),
  })
  .refine((session) => {
    let previous = Date.parse(session.startedAt)
    for (const [index, pause] of session.pauses.entries()) {
      const from = Date.parse(pause.from)
      if (from < previous) return false
      if (pause.to === undefined) return index === session.pauses.length - 1
      previous = Date.parse(pause.to)
      if (previous < from) return false
    }
    return true
  })

/** A session read back from storage, or null when it is not one this version writes. */
export function parseFocusSession(value: unknown): FocusSession | null {
  const parsed = sessionSchema.safeParse(value)
  if (!parsed.success) return null
  const { subject, pauses, countUp, ...rest } = parsed.data
  const session: FocusSession = {
    ...rest,
    ...(countUp === true ? { countUp } : {}),
    pauses: pauses.map((pause) =>
      pause.to === undefined ? { from: pause.from } : { from: pause.from, to: pause.to },
    ),
  }
  if (subject !== undefined) {
    session.subject = { kind: subject.kind }
    if (subject.id !== undefined) session.subject.id = subject.id
    if (subject.path !== undefined) session.subject.path = subject.path
  }
  return session
}

/**
 * Starts a session of `plannedMs` focused milliseconds for `device`, or one that counts up (its
 * ceiling is the longest length the log accepts, and `plannedMs` is ignored). Throws
 * InvalidEventError for a length outside FOCUS_LIMITS, a bad device id or subject.
 */
export function startFocus(
  input: { device: string; plannedMs: number; subject?: FocusSubject; countUp?: boolean },
  now: Date = new Date(),
): FocusSession {
  const session: FocusSession = {
    v: FOCUS_SESSION_VERSION,
    id: ulid(now.getTime()),
    device: input.device,
    startedAt: now.toISOString(),
    plannedMs: input.countUp === true ? FOCUS_LIMITS.maxDurationMs : input.plannedMs,
    pauses: [],
  }
  if (input.countUp === true) session.countUp = true
  if (input.subject !== undefined) session.subject = input.subject
  if (parseFocusSession(session) === null) {
    throw new InvalidEventError(
      `a focus session lasts ${String(FOCUS_LIMITS.minDurationMs)} to ${String(FOCUS_LIMITS.maxDurationMs)} ms, for a valid device and subject`,
    )
  }
  return session
}

function pausedBefore(session: FocusSession, until: number): number {
  let total = 0
  for (const pause of session.pauses) {
    const from = Date.parse(pause.from)
    if (from >= until) break
    total += Math.min(pause.to === undefined ? until : Date.parse(pause.to), until) - from
  }
  return total
}

export function isFocusPaused(session: FocusSession): boolean {
  return session.pauses.at(-1)?.to === undefined && session.pauses.length > 0
}

/** When the planned time is reached, pauses included; null while paused. */
export function focusEndsAt(session: FocusSession): Date | null {
  if (isFocusPaused(session)) return null
  return new Date(
    Date.parse(session.startedAt) + session.plannedMs + pausedBefore(session, Infinity),
  )
}

export interface FocusProgress {
  /** Focused time so far, pauses left out, at most the planned time. */
  elapsedMs: number
  remainingMs: number
  paused: boolean
  /** The planned time has been reached. */
  complete: boolean
}

export function focusProgress(session: FocusSession, now: Date = new Date()): FocusProgress {
  const at = now.getTime()
  const elapsed = Math.max(0, at - Date.parse(session.startedAt) - pausedBefore(session, at))
  const elapsedMs = Math.min(session.plannedMs, elapsed)
  return {
    elapsedMs,
    remainingMs: session.plannedMs - elapsedMs,
    paused: isFocusPaused(session),
    complete: elapsedMs >= session.plannedMs,
  }
}

/** The session paused at `now`; unchanged when it is paused already or complete. */
export function pauseFocus(session: FocusSession, now: Date = new Date()): FocusSession {
  if (isFocusPaused(session) || focusProgress(session, now).complete) return session
  return { ...session, pauses: [...session.pauses, { from: now.toISOString() }] }
}

/** The session going on again at `now`; unchanged when it is not paused. */
export function resumeFocus(session: FocusSession, now: Date = new Date()): FocusSession {
  const last = session.pauses.at(-1)
  if (last === undefined || !isFocusPaused(session)) return session
  const to = new Date(Math.max(now.getTime(), Date.parse(last.from))).toISOString()
  return { ...session, pauses: [...session.pauses.slice(0, -1), { from: last.from, to }] }
}

export type FocusFinish =
  | { status: 'event'; event: FocusEvent }
  /** Less focused time than FOCUS_LIMITS.minDurationMs: nothing to record. */
  | { status: 'too-short'; elapsedMs: number }

/**
 * The focus event of a session that ends or is stopped at `now`. It ends when the planned time
 * was reached (even long before `now`, as after a reload), when its open pause started, or at
 * `now`; so finishing a complete or paused session again gives the very same event. Its id is the
 * session's: recording it twice, from two tabs or after a reload, keeps one event.
 */
export function finishFocus(session: FocusSession, now: Date = new Date()): FocusFinish {
  const ends = focusEndsAt(session)
  const open = isFocusPaused(session) ? session.pauses.at(-1)?.from : undefined
  const end =
    ends !== null && ends.getTime() <= now.getTime()
      ? ends
      : open !== undefined
        ? new Date(Math.min(Date.parse(open), now.getTime()))
        : now
  const { elapsedMs } = focusProgress(session, end)
  if (elapsedMs < FOCUS_LIMITS.minDurationMs) return { status: 'too-short', elapsedMs }
  const event: Record<string, unknown> = {
    v: LOG_VERSION,
    id: session.id,
    at: end.toISOString(),
    device: session.device,
    type: 'focus',
    startedAt: session.startedAt,
    durationMs: elapsedMs,
  }
  if (session.subject !== undefined) event['subject'] = session.subject
  return { status: 'event', event: checkEvent(event) as FocusEvent }
}

// ---- the device's local store -----------------------------------------------------------------

/** The key of the running session of a vault in the device's local store. */
export function focusStoreKey(vaultId: string): string {
  return `focus-session:${vaultId}`
}

export async function saveFocusSession(
  store: LocalStore,
  vaultId: string,
  session: FocusSession,
): Promise<void> {
  await store.set(focusStoreKey(vaultId), session)
}

/** The running session of the vault on this device, or null (none, or not readable). */
export async function loadFocusSession(
  store: LocalStore,
  vaultId: string,
): Promise<FocusSession | null> {
  return parseFocusSession(await store.get<unknown>(focusStoreKey(vaultId)))
}

/**
 * Forgets the stored session if it is still the session `id`: a tab finishing an old session never
 * drops one another tab started since. The store has no compare-and-set, so the check and the
 * delete can still interleave with another tab's write.
 */
export async function clearFocusSession(
  store: LocalStore,
  vaultId: string,
  id: string,
): Promise<void> {
  const stored = await store.get<unknown>(focusStoreKey(vaultId))
  const session = parseFocusSession(stored)
  if (session === null ? stored !== undefined : session.id === id) {
    await store.delete(focusStoreKey(vaultId))
  }
}
