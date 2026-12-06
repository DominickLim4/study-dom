import type { VaultFS, VaultPath } from '@/platform/types'
import { ProblemLessonError, addProblemLesson, type NewLesson } from '@/vault/lazy'
import { problemsStrings } from './strings'

// "O que você errou?": a lesson from an attempt, saved as a review card at the end of the
// problem's problem.md, the way the quick task capture adds to a note: what the editor holds for
// the file is saved first, and the card is added over exactly the version read.

/**
 * What became of a lesson:
 * - saved: the card is in the file;
 * - unsaved: the statement is open with text the editor could not save; nothing was written;
 * - missing: there is no problem.md any more;
 * - empty: a side has no text (or too much);
 * - blocked: in this file the card would not be read back (it would fall inside an open code block);
 * - error: storage failed; nothing is known to be written.
 */
export type LessonOutcome =
  { kind: 'saved'; id: string } | { kind: 'unsaved' | 'missing' | 'empty' | 'blocked' | 'error' }

export interface LessonDeps {
  fs: VaultFS
  /** Saves what the editor holds for `path`; false when text there stays unsaved. */
  flushPending: (path: VaultPath) => Promise<boolean>
  now?: () => Date
}

/** The question a lesson's card starts with: about the problem, by its title. */
export function lessonFront(title: string): string {
  return problemsStrings.lesson.front(title)
}

export async function saveLesson(
  deps: LessonDeps,
  path: VaultPath,
  lesson: NewLesson,
): Promise<LessonOutcome> {
  try {
    if (!(await deps.flushPending(path))) return { kind: 'unsaved' }
    const result = await addProblemLesson(deps.fs, path, lesson, deps.now?.() ?? new Date())
    return result.kind === 'saved' ? { kind: 'saved', id: result.id } : { kind: 'missing' }
  } catch (error) {
    if (error instanceof ProblemLessonError) {
      return { kind: error.code === 'card' ? 'empty' : 'blocked' }
    }
    return { kind: 'error' }
  }
}
