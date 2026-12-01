import type { RunCase, RunResult } from '@/runner'
import {
  solutionStub,
  type Activity,
  type ActivityInput,
  type ActivityKind,
  type ActivityProblem,
  type ExerciseActivity,
  type QuizActivity,
} from '@/vault'
import { activityKindOf, parseActivity } from '@/vault/lazy'

// What the activity blocks decide, apart from how they look: reading a block as the vault reads
// it, grading a quiz, the cases of an exercise and what a run means for the log.

/** A block as the screen shows it: the activity, or why it cannot be one. */
export type ReadBlock =
  | { kind: ActivityKind; activity: Activity }
  | { kind: ActivityKind; id?: string; problems: ActivityProblem[] }

const idCache = new Map<string, string | undefined>()

/** The id a block's text gives, remembered by text (blocks are read again on every render). */
function idOf(kind: ActivityKind, source: string): string | undefined {
  const key = `${kind}\n${source}`
  if (!idCache.has(key)) {
    if (idCache.size > 500) idCache.clear()
    idCache.set(key, parseActivity(kind, source).id)
  }
  return idCache.get(key)
}

/**
 * Reads the block of `language` with the text `source` as the vault reads a note's blocks: one
 * inside a list or a quote is not an activity, and one whose id an earlier block of the note
 * already has does not count (the earlier one does). Null when `language` is not an activity.
 */
export function readBlock(
  language: string,
  source: string,
  place: { topLevel: boolean; earlier: readonly { language: string; source: string }[] },
): ReadBlock | null {
  const kind = activityKindOf(language)
  if (kind === null) return null
  if (!place.topLevel) {
    return {
      kind,
      problems: [{ code: 'nested', where: '', message: 'inside a list item or a quote' }],
    }
  }
  const read = parseActivity(kind, source)
  if (read.activity === undefined) {
    return read.id === undefined
      ? { kind, problems: read.problems }
      : { kind, id: read.id, problems: read.problems }
  }
  const id = read.activity.id
  const repeated = place.earlier.some((block) => {
    const other = activityKindOf(block.language)
    return other !== null && idOf(other, block.source) === id
  })
  if (repeated) {
    return {
      kind,
      id,
      problems: [{ code: 'duplicate-id', where: 'id', message: `id "${id}" is used earlier` }],
    }
  }
  return { kind, activity: read.activity }
}

/** Whether `selected` (option indexes) is exactly the set of right options. */
export function isRightAnswer(quiz: QuizActivity, selected: readonly number[]): boolean {
  const chosen = [...new Set(selected)].sort((a, b) => a - b)
  return chosen.length === quiz.answer.length && chosen.every((n, i) => n === quiz.answer[i])
}

/** The new selection after the option `index` is clicked: one for a quiz with one answer. */
export function toggleOption(
  quiz: QuizActivity,
  selected: readonly number[],
  index: number,
): number[] {
  if (!quiz.multiple) return [index]
  return selected.includes(index)
    ? selected.filter((n) => n !== index)
    : [...selected, index].sort((a, b) => a - b)
}

export function quizEvent(
  quiz: QuizActivity,
  correct: boolean,
  lesson: string | undefined,
): ActivityInput {
  return {
    activity: quiz.id,
    ...(lesson === undefined ? {} : { lesson }),
    kind: 'quiz',
    correct,
  }
}

/** The exercise's cases for the runner, with ids by position. */
export function exerciseCases(exercise: ExerciseActivity): RunCase[] {
  return exercise.cases.map((item, index) => ({
    id: `case-${String(index + 1)}`,
    args: item.args,
    expected: item.expected,
  }))
}

/** The code an exercise starts with: its starter, or a function that returns nothing. */
export function starterCode(exercise: ExerciseActivity): string {
  return exercise.starter ?? solutionStub(exercise.lang, exercise.entry)
}

/** True when every case ran and passed. */
export function passedAll(result: RunResult): boolean {
  return result.outcome === 'completed' && result.total > 0 && result.passed === result.total
}

/** The event a run that passed every case is recorded as; null for any other run. */
export function exerciseEvent(
  exercise: ExerciseActivity,
  result: RunResult,
  lesson: string | undefined,
): ActivityInput | null {
  if (!passedAll(result)) return null
  return {
    activity: exercise.id,
    ...(lesson === undefined ? {} : { lesson }),
    kind: 'exercise',
    correct: true,
    passed: result.passed,
    total: result.total,
  }
}

/** Where the code typed for an exercise is kept on the device (never in the lesson file). */
export function exerciseCodeKey(vaultId: string, activityId: string): string {
  return `exercise-code:${vaultId}:${activityId}`
}

/** A call as the person would write it: `soma([1, 2, 3])`. */
export function callText(entry: string, args: readonly unknown[]): string {
  return `${entry}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`
}
