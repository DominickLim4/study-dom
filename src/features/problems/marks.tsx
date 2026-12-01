import type { Difficulty, ProblemStatus } from '@/vault'
import { problemsStrings } from './strings'

const LEVEL: Record<Difficulty, number> = { easy: 1, medium: 2, hard: 3 }

/** Difficulty as text with a small mark of one to three bars; no colored badge. */
export function DifficultyMark({ difficulty }: { difficulty: Difficulty }) {
  const level = LEVEL[difficulty]
  return (
    <span className="prob-diff" data-level={level}>
      <span className="prob-diff-bars" aria-hidden="true">
        <span data-on={level >= 1 || undefined} />
        <span data-on={level >= 2 || undefined} />
        <span data-on={level >= 3 || undefined} />
      </span>
      {problemsStrings.difficulty[difficulty]}
    </span>
  )
}

/** The status as a small circle: empty, half or full. The words go beside it, not in it. */
export function StatusMark({ status }: { status: ProblemStatus }) {
  return <span className="prob-status-mark" data-status={status} aria-hidden="true" />
}
