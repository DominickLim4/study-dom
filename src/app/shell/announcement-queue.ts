// The status line's queue as plain data: what it says now, what waits its turn, and what is held
// back while the attention mode keeps the screen quiet. Errors (and anything offering an action,
// such as Desfazer) are never held; the rest waits for the next break (a focus session ending, or
// the hold ending) and then comes out once, as one short summary.

export type AnnouncementTone = 'positive' | 'negative'

export interface AnnouncementExtras {
  /** One action offered with the message (Desfazer); it ends the announcement. */
  action?: { label: string; run: () => void }
  /** A list behind a "details" button, for results that need more than one line. */
  details?: { title: string; items: string[] }
  /**
   * Waits for the message on the line to end instead of replacing it: for news that is not the
   * result of what the person just did (a level up, a badge), so it never hides that result.
   */
  wait?: boolean
  /** The message of a break (a focus session ended): never held, and what was held follows it. */
  ending?: boolean
}

export interface Announcement extends AnnouncementExtras {
  id: number
  message: string
  tone: AnnouncementTone
}

export interface LineState {
  current: Announcement | null
  waiting: Announcement[]
  /** Messages kept back while holding, in order. */
  held: string[]
  holding: boolean
  /** Counts the breaks: whatever else was kept back (a celebration) may show when it changes. */
  breaks: number
  last: number
}

export const EMPTY_LINE: LineState = {
  current: null,
  waiting: [],
  held: [],
  holding: false,
  breaks: 0,
  last: 0,
}

/** How the held messages are told in one line, with the list behind it when there are several. */
export type HeldSummary = (held: readonly string[]) => {
  message: string
  details?: { title: string; items: string[] }
}

function show(state: LineState, next: Announcement): LineState {
  if (next.wait === true && state.current !== null) {
    return { ...state, waiting: [...state.waiting, next], last: next.id }
  }
  return { ...state, current: next, last: next.id }
}

/** Puts the held messages on the line (after what it says now), once. */
function release(state: LineState, summary: HeldSummary): LineState {
  const breaks = state.breaks + 1
  if (state.held.length === 0) return { ...state, breaks }
  const told = summary(state.held)
  const next: Announcement = {
    id: state.last + 1,
    message: told.message,
    tone: 'positive',
    wait: true,
    ...(told.details === undefined ? {} : { details: told.details }),
  }
  return show({ ...state, held: [], breaks }, next)
}

/** Whether a message would be kept back now. */
export function isHeld(
  state: LineState,
  tone: AnnouncementTone,
  extras: AnnouncementExtras,
): boolean {
  return (
    state.holding &&
    tone === 'positive' &&
    extras.action === undefined &&
    extras.details === undefined &&
    extras.ending !== true
  )
}

export function announceTo(
  state: LineState,
  message: string,
  tone: AnnouncementTone,
  extras: AnnouncementExtras,
  summary: HeldSummary,
): LineState {
  if (isHeld(state, tone, extras)) return { ...state, held: [...state.held, message] }
  const shown = show(state, { id: state.last + 1, message, tone, ...extras })
  return extras.ending === true ? release(shown, summary) : shown
}

export function dismissFrom(state: LineState, id: number): LineState {
  if (state.current?.id !== id) return state
  const [next = null, ...rest] = state.waiting
  return { ...state, current: next, waiting: rest }
}

/** Starts or ends holding; ending it releases what was held. */
export function setHolding(state: LineState, holding: boolean, summary: HeldSummary): LineState {
  if (state.holding === holding) return state
  if (holding) return { ...state, holding }
  return release({ ...state, holding }, summary)
}
