import { useId, useState } from 'react'
import { Button } from '@/ui'
import type { QuizActivity } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import type { RecordAnswer } from './ActivityBlock'
import { InlineText } from './InlineText'
import { isRightAnswer, quizEvent, toggleOption } from './logic'

const text = coursesStrings.activity

/**
 * A quiz: its options (radio buttons, or checkboxes when more than one is right), "Verificar",
 * then right or wrong with the explanation. Every check is recorded. A wrong answer offers
 * "Tentar de novo"; a right one only a quiet "Responder de novo", for practice.
 */
export function QuizActivityView({ quiz, record }: { quiz: QuizActivity; record: RecordAnswer }) {
  const id = useId()
  const [selected, setSelected] = useState<number[]>([])
  const [result, setResult] = useState<'right' | 'wrong' | null>(null)
  const checked = result !== null

  const check = () => {
    if (selected.length === 0) return
    const correct = isRightAnswer(quiz, selected)
    setResult(correct ? 'right' : 'wrong')
    void record(quizEvent(quiz, correct, undefined))
  }

  return (
    <section className="crs-act" data-kind="quiz" aria-labelledby={`${id}-q`}>
      <p className="crs-act-kind">{text.kind.quiz}</p>
      <p className="crs-act-question" id={`${id}-q`}>
        <InlineText text={quiz.question} />
      </p>
      {quiz.multiple ? <p className="crs-quiet crs-act-hint">{text.pickMany}</p> : null}
      <div
        className="crs-quiz-options"
        role={quiz.multiple ? 'group' : 'radiogroup'}
        aria-labelledby={`${id}-q`}
      >
        {quiz.options.map((option, index) => {
          const isSelected = selected.includes(index)
          const mark =
            checked && isSelected ? (quiz.answer.includes(index) ? 'right' : 'wrong') : undefined
          return (
            <label
              key={index}
              className="crs-quiz-option"
              data-mark={mark}
              data-selected={isSelected || undefined}
            >
              <input
                type={quiz.multiple ? 'checkbox' : 'radio'}
                name={`${id}-options`}
                checked={isSelected}
                disabled={checked}
                onChange={() => {
                  setSelected(toggleOption(quiz, selected, index))
                }}
              />
              <span>
                <InlineText text={option} />
              </span>
            </label>
          )
        })}
      </div>
      <div className="crs-act-actions">
        {checked ? (
          <Button
            size="sm"
            variant={result === 'right' ? 'ghost' : 'secondary'}
            onClick={() => {
              setSelected([])
              setResult(null)
            }}
          >
            {result === 'right' ? text.answerAgain : text.retry}
          </Button>
        ) : (
          <Button size="sm" variant="primary" disabled={selected.length === 0} onClick={check}>
            {text.check}
          </Button>
        )}
      </div>
      <div aria-live="polite">
        {result === null ? null : (
          <div className="crs-act-result" data-tone={result === 'right' ? 'positive' : 'negative'}>
            <p className="crs-act-verdict">
              <span className="crs-dot" aria-hidden="true" />
              {result === 'right' ? text.right : text.wrong}
            </p>
            {quiz.explanation === undefined ? null : (
              <p className="crs-act-explanation">
                <InlineText text={quiz.explanation} />
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
