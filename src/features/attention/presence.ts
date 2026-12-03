// Whether the person stepped away and came back, as plain data over times in milliseconds. An
// absence is the time since the last input: the page hidden or simply left alone. Each absence is
// told at most once (T3), and never by interrupting typing: coming back by typing into the page
// means the person already knows where they are.

export interface Presence {
  /** The last input (a key, a click, the pointer, a scroll) or return to the page. */
  lastInputAt: number
  /** The `lastInputAt` of the last absence already told (or let go), so it is never told twice. */
  told: number | null
  /** The `lastInputAt` of the idle period the gentle reminder already asked about. */
  nudged: number | null
}

export function startPresence(now: number): Presence {
  return { lastInputAt: now, told: null, nudged: null }
}

/** How the person came back: the page shown again, an input, or typing into a field. */
export type ReturnKind = 'visible' | 'input' | 'typing'

export interface ReturnResult {
  presence: Presence
  /** How long they were away, when it is to be told now; null otherwise. */
  awayMs: number | null
}

/** Any sign of the person; tells an absence of at least `resumeMs` once. */
export function noteReturn(
  presence: Presence,
  now: number,
  kind: ReturnKind,
  resumeMs: number,
): ReturnResult {
  const away = now - presence.lastInputAt
  const absence = away >= resumeMs && presence.told !== presence.lastInputAt
  const next: Presence = {
    ...presence,
    lastInputAt: Math.max(now, presence.lastInputAt),
    told: absence ? presence.lastInputAt : presence.told,
  }
  return { presence: next, awayMs: absence && kind !== 'typing' ? away : null }
}

/** The gentle reminder is due: idle for `nudgeMs`, page in sight, not asked in this idle period. */
export function nudgeDue(
  presence: Presence,
  now: number,
  visible: boolean,
  nudgeMs: number,
): { presence: Presence; due: boolean } {
  const due =
    visible && now - presence.lastInputAt >= nudgeMs && presence.nudged !== presence.lastInputAt
  return { presence: due ? { ...presence, nudged: presence.lastInputAt } : presence, due }
}

/** Minutes, rounded down, at least one: "há 7 min". */
export function wholeMinutes(ms: number): number {
  return Math.max(1, Math.floor(ms / 60_000))
}
