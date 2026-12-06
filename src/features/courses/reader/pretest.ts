import { pathKey, type IndexedLesson, type QuizActivity } from '@/vault'
import type { ActivityBlock } from '@/vault/lazy'

// "Antes de ler": a lesson not done yet that has quizzes opens, in read mode, with a few of its own
// quizzes before its text, since trying to answer before studying helps the lesson stick. Nothing
// new is written anywhere: the quizzes are the lesson's blocks, answers there are not recorded in
// the log, and the device only remembers two things in `platform.local`, kept by the app:
// - `lesson-pretest` (every vault on the device): `{ v: 1, enabled: boolean }`; absent = on;
// - `lesson-pretest-seen:<vaultId>`: `{ v: 1, lessons: string[] }`, the lessons whose step was
//   answered or skipped (pretestKey), oldest first, at most PRETEST_REMEMBERED.

export const PRETEST_MAX_QUIZZES = 3
export const PRETEST_REMEMBERED = 500

/** What the device says about the step; null until it answered. */
export interface PretestState {
  enabled: boolean
  /** The keys (pretestKey) of the lessons whose step was answered or skipped on this device. */
  seen: readonly string[]
}

/** The step's device state as the course screen uses it; the app keeps the store. */
export interface PretestControls {
  getSnapshot: () => PretestState | null
  subscribe: (listener: () => void) => () => void
  setEnabled: (enabled: boolean) => Promise<void>
  /** The lesson's step was answered or skipped: it does not come back on this device. */
  markSeen: (key: string) => Promise<void>
}

/** The key a lesson is remembered by: its id; without one, its file. Null for a pending lesson. */
export function pretestKey(lesson: Pick<IndexedLesson, 'id' | 'path'>): string | null {
  if (lesson.id !== undefined) return `id:${lesson.id}`
  return lesson.path === null ? null : `path:${pathKey(lesson.path)}`
}

/**
 * What the lesson shows first in read mode: the step ('offer'), its text ('text'), or nothing yet
 * ('wait', while the device has not answered: the text never shows and then gives way).
 */
export function pretestDecision(
  lesson: IndexedLesson,
  state: PretestState | null,
): 'offer' | 'text' | 'wait' {
  const key = pretestKey(lesson)
  if (
    lesson.done ||
    lesson.path === null ||
    key === null ||
    !lesson.activities.some((one) => one.kind === 'quiz')
  ) {
    return 'text'
  }
  if (state === null) return 'wait'
  return state.enabled && !state.seen.includes(key) ? 'offer' : 'text'
}

/** The lesson's first valid quizzes, in the order of its text. */
export function pretestQuizzes(blocks: readonly ActivityBlock[]): QuizActivity[] {
  return blocks
    .flatMap((block) => (block.activity?.kind === 'quiz' ? [block.activity] : []))
    .slice(0, PRETEST_MAX_QUIZZES)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The switch as the device kept it: on unless it was turned off. */
export function parsePretestEnabled(stored: unknown): boolean {
  return !(isRecord(stored) && stored['v'] === 1 && stored['enabled'] === false)
}

/** The lessons seen, as the device kept them; anything not understood is left out. */
export function parsePretestSeen(stored: unknown): string[] {
  if (!isRecord(stored) || stored['v'] !== 1 || !Array.isArray(stored['lessons'])) return []
  return stored['lessons']
    .filter((key): key is string => typeof key === 'string')
    .slice(-PRETEST_REMEMBERED)
}

/** The list with `key` last, once; the oldest beyond the limit are forgotten. */
export function withPretestSeen(seen: readonly string[], key: string): readonly string[] {
  if (seen.at(-1) === key) return seen
  return [...seen.filter((other) => other !== key), key].slice(-PRETEST_REMEMBERED)
}
