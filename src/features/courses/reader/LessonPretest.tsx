import { ArrowDown } from 'lucide-react'
import { useCallback, useEffect, useId, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { useOpenVault } from '@/session'
import { Button, Spinner } from '@/ui'
import type { QuizActivity } from '@/vault'
import { readLesson } from '@/vault/lazy'
import type { RecordAnswer } from '@/features/courses/activities/ActivityBlock'
import { QuizActivityView } from '@/features/courses/activities/Quiz'
import { coursesStrings } from '@/features/courses/strings'
import { pretestQuizzes } from './pretest'

const text = coursesStrings.pretest

export interface LessonPretestProps {
  /** The lesson's note. */
  path: VaultPath
  /** The step ends: skipped, or the person goes on to the text. */
  onDone: () => void
  /** The lesson has no quiz that can be read now: its text shows, and nothing is remembered. */
  onUnavailable: () => void
}

/**
 * "Antes de ler": up to three of the lesson's own quizzes, before its text, with one line on why.
 * The answers are not recorded (they are guesses before studying, not results); "Pular" and
 * "Ler a aula" both go on to the text.
 */
export function LessonPretest({ path, onDone, onUnavailable }: LessonPretestProps) {
  const vault = useOpenVault()
  const titleId = useId()
  const [quizzes, setQuizzes] = useState<QuizActivity[] | null>(null)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    let alive = true
    readLesson(vault.fs, path).then(
      (lesson) => {
        if (!alive) return
        const found = pretestQuizzes(lesson.activities)
        if (found.length === 0) onUnavailable()
        else setQuizzes(found)
      },
      () => {
        if (alive) onUnavailable()
      },
    )
    return () => {
      alive = false
    }
    // Read once per lesson; the callbacks may change identity between renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, vault])

  // A guess is counted on screen and nowhere else.
  const record = useCallback<RecordAnswer>((input) => {
    setAnswered((previous) =>
      previous.has(input.activity) ? previous : new Set([...previous, input.activity]),
    )
    return Promise.resolve()
  }, [])

  return (
    <section className="crs-pretest" aria-labelledby={titleId} data-rise="">
      <header className="crs-pretest-head">
        <div className="crs-pretest-intro">
          <h2 id={titleId} className="crs-pretest-title">
            {text.title}
          </h2>
          <p className="crs-pretest-why">{text.why}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={onDone}>
          {text.skip}
        </Button>
      </header>
      {quizzes === null ? (
        <p className="crs-state" role="status">
          <Spinner size={14} label={null} />
          {text.loading}
        </p>
      ) : (
        <>
          <ol className="crs-pretest-list">
            {quizzes.map((quiz) => (
              <li key={quiz.id}>
                <QuizActivityView quiz={quiz} record={record} />
              </li>
            ))}
          </ol>
          <footer className="crs-pretest-foot">
            <p className="crs-pretest-count" aria-live="polite">
              {text.answered(answered.size, quizzes.length)}
            </p>
            <Button variant="primary" icon={<ArrowDown />} onClick={onDone}>
              {text.read}
            </Button>
          </footer>
        </>
      )}
    </section>
  )
}
