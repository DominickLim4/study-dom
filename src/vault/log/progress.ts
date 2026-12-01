import type { AttemptEvent, LogEvent } from './events'

export type ProblemStatus = 'untried' | 'attempted' | 'solved'

export interface AttemptResult {
  passed: number
  total: number
  at: string
}

/** What the log says about one problem. */
export interface ProblemProgress {
  /** solved: some attempt passed every case of a non-empty set; attempted: tried, never solved. */
  status: ProblemStatus
  attempts: number
  lastAttemptAt?: string
  /** The attempt that passed the largest share of its cases; the latest of equal ones. */
  best?: AttemptResult
}

export const UNTRIED: ProblemProgress = { status: 'untried', attempts: 0 }

function isSolved(attempt: AttemptEvent): boolean {
  return attempt.total > 0 && attempt.passed === attempt.total
}

/** True when `a` passed a larger share of its cases than `b`, or the same share of more cases. */
function isBetter(a: AttemptEvent, b: AttemptResult): boolean {
  const [aShare, bShare] = [
    a.total === 0 ? 0 : a.passed * Math.max(1, b.total),
    b.total === 0 ? 0 : b.passed * Math.max(1, a.total),
  ]
  if (aShare !== bShare) return aShare > bShare
  return a.passed >= b.passed
}

/**
 * The progress of every problem with attempts, by problem id, from events already deduplicated
 * and ordered (see mergeEvents). Events of other types are ignored.
 */
export function problemProgress(events: readonly LogEvent[]): Map<string, ProblemProgress> {
  const result = new Map<string, ProblemProgress>()
  for (const event of events) {
    // Later phases add other event types; they say nothing about problems.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (event.type !== 'attempt') continue
    const before = result.get(event.problem) ?? UNTRIED
    const progress: ProblemProgress = {
      status: before.status === 'solved' || isSolved(event) ? 'solved' : 'attempted',
      attempts: before.attempts + 1,
      lastAttemptAt: event.at,
    }
    const best =
      before.best === undefined || isBetter(event, before.best)
        ? { passed: event.passed, total: event.total, at: event.at }
        : before.best
    progress.best = best
    result.set(event.problem, progress)
  }
  return result
}
