import { Check, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, type Ref } from 'react'
import { useOpenVault } from '@/session'
import { Button, InlineMarkdown, Spinner } from '@/ui'
import { isTypingTarget } from '@/ui/typing'
import { isTrueFalse } from '@/vault'
import {
  answerEvent,
  isRight,
  loadSessionQuestions,
  toggleChoice,
  type QuestionContent,
} from './data'
import {
  answerCurrent,
  currentQuestion,
  isFinished,
  keepQuestions,
  nextQuestion,
  practiceResult,
  retryWrong,
  type PracticeState,
} from './session'
import type { QuestionsServices } from './services'
import { letter, questionsStrings } from './strings'

const s = questionsStrings.session
const r = questionsStrings.result

export interface PracticeProps {
  initial: PracticeState
  services: QuestionsServices
  /** Back to the bank (or the topic); the practice stays saved unless it ended. */
  onExit: () => void
  headingRef?: Ref<HTMLHeadingElement> | undefined
}

type Loaded =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; contents: Map<string, QuestionContent> }

/**
 * Whether a key press is the practice's to use: pressed inside it, or on the page or the pane
 * holding it (where the keyboard lands when a control goes away) unless that holds another
 * practice too; never one another handler took, nor one typed into a field, a dialog or a menu,
 * nor Enter on a button or a link, which press it themselves.
 */
function practiceKey(practice: HTMLElement | null, event: KeyboardEvent): boolean {
  if (practice === null || event.defaultPrevented) return false
  if (event.altKey || event.ctrlKey || event.metaKey) return false
  const target = event.target
  if (!(target instanceof Element)) return false
  if (!practice.contains(target)) {
    return target.contains(practice) && target.querySelectorAll('.qz-practice').length === 1
  }
  if (isTypingTarget(target)) return false
  return !(event.key === 'Enter' && target.closest('button, a[href]') !== null)
}

/**
 * A practice: one question at a time in a reading column, then the result. Every answer is logged
 * as it is given; the practice is saved on the device after each step, so leaving and coming back
 * picks it up where it was.
 */
export function Practice({ initial, services, onExit, headingRef }: PracticeProps) {
  const vault = useOpenVault()
  const [state, setState] = useState(initial)
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const { practice } = services

  useEffect(() => {
    let current = true
    loadSessionQuestions(vault.fs, initial.items).then(
      (contents) => {
        if (!current) return
        setState((previous) => keepQuestions(previous, new Set(contents.keys())))
        setLoaded({ status: 'ready', contents })
      },
      () => {
        if (current) setLoaded({ status: 'error' })
      },
    )
    return () => {
      current = false
    }
  }, [vault.fs, initial.items, attempt])

  // Saved after each step; cleared once it is over, so the bank no longer offers to go on.
  useEffect(() => {
    if (loaded.status !== 'ready') return
    if (isFinished(state) || state.items.length === 0) void practice.clear().catch(() => undefined)
    else void practice.save(state).catch(() => undefined)
  }, [loaded.status, practice, state])

  if (loaded.status === 'loading') {
    return (
      <div className="qz-practice">
        <p className="qz-state" role="status">
          <Spinner size={14} label={null} />
          {questionsStrings.loading}
        </p>
      </div>
    )
  }
  if (loaded.status === 'error' || state.items.length === 0) {
    return (
      <div className="qz-practice">
        <p className="qz-state" role="alert">
          {loaded.status === 'error' ? s.loadError : s.gone}
        </p>
        <div className="qz-actions">
          {loaded.status === 'error' ? (
            <Button
              onClick={() => {
                setLoaded({ status: 'loading' })
                setAttempt((value) => value + 1)
              }}
            >
              {questionsStrings.retry}
            </Button>
          ) : null}
          <Button variant="primary" onClick={onExit}>
            {s.back}
          </Button>
        </div>
      </div>
    )
  }
  if (isFinished(state)) {
    return (
      <PracticeResult
        state={state}
        contents={loaded.contents}
        headingRef={headingRef}
        onRetry={() => {
          setState(retryWrong(state, new Date()))
        }}
        onExit={onExit}
      />
    )
  }
  return (
    <QuestionStep
      state={state}
      contents={loaded.contents}
      services={services}
      headingRef={headingRef}
      onChange={setState}
      onExit={onExit}
    />
  )
}

function QuestionStep({
  state,
  contents,
  services,
  headingRef,
  onChange,
  onExit,
}: {
  state: PracticeState
  contents: Map<string, QuestionContent>
  services: QuestionsServices
  headingRef: Ref<HTMLHeadingElement> | undefined
  onChange: (state: PracticeState) => void
  onExit: () => void
}) {
  const id = useId()
  const question = currentQuestion(state)
  const content = question === null ? undefined : contents.get(question.id)
  const answer = state.answers[state.at] ?? null
  const shown = state.shown && answer !== null
  const [chosen, setChosen] = useState<number[]>([])
  const nextRef = useRef<HTMLButtonElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const total = state.items.length
  const position = state.at + 1

  // A new question starts with nothing chosen.
  const [seen, setSeen] = useState(state.at)
  if (seen !== state.at) {
    setSeen(state.at)
    setChosen([])
  }

  useEffect(() => {
    if (shown) nextRef.current?.focus()
  }, [shown])

  // A new question takes the keyboard to its statement, so a screen reader reads it out (the
  // control that moved on, "PrÃ³xima" or "Responder", is gone with the old one). Not on the first:
  // the practice's title has the keyboard then.
  const statementRef = useRef<HTMLParagraphElement>(null)
  const focusedAt = useRef(state.at)
  useEffect(() => {
    if (focusedAt.current === state.at) return
    focusedAt.current = state.at
    statementRef.current?.focus()
  }, [state.at])

  const respond = useCallback(() => {
    if (question === null || content === undefined || shown || chosen.length === 0) return
    const right = isRight(content, chosen)
    onChange(answerCurrent(state, chosen, right))
    services.recordAnswer(answerEvent(question, right)).then(
      (result) => {
        if (result.status === 'failed') services.announce(s.notSaved, 'negative')
      },
      () => {
        services.announce(s.notSaved, 'negative')
      },
    )
  }, [chosen, content, onChange, question, services, shown, state])

  const next = useCallback(() => {
    onChange(nextQuestion(state))
  }, [onChange, state])

  useEffect(() => {
    if (content === undefined) return
    const onKey = (event: KeyboardEvent) => {
      if (!practiceKey(rootRef.current, event)) return
      if (event.key === 'Enter') {
        event.preventDefault()
        if (shown) next()
        else respond()
        return
      }
      if (shown) return
      const key = event.key.toLowerCase()
      const index = /^[1-9]$/u.test(key)
        ? Number(key) - 1
        : /^[a-j]$/u.test(key)
          ? key.charCodeAt(0) - 97
          : -1
      if (index < 0 || index >= content.options.length) return
      event.preventDefault()
      setChosen((previous) => toggleChoice(content, previous, index))
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [content, next, respond, shown])

  if (question === null || content === undefined) return null
  const many = content.answer.length > 1
  const truefalse = isTrueFalse(content.options)
  const verdict = answer?.right === true ? 'right' : 'wrong'
  // Certo ou errado says what the statement is; a choice names the right letters.
  const statementTrue = /^certo$/iu.test((content.options[content.answer[0] ?? 0] ?? '').trim())
  const correction = truefalse
    ? s.statementIs(statementTrue)
    : s.rightAnswer(content.answer.map((index) => letter(index)).join(', '))
  const last = state.at + 1 >= total

  return (
    <div ref={rootRef} className="qz-practice">
      <header className="qz-practice-head">
        <h1 ref={headingRef} tabIndex={-1} className="ui-visually-hidden">
          {s.label}
        </h1>
        <div
          className="qz-progress"
          role="progressbar"
          aria-label={s.progressLabel(position, total)}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={state.at}
        >
          <span
            className="qz-progress-fill"
            style={{ transform: `scaleX(${String(state.at / total)})` }}
          />
        </div>
        <div className="qz-practice-meta">
          <span className="qz-practice-count" aria-hidden="true">
            {s.progress(position, total)}
          </span>
          <span className="qz-practice-topic">{question.title}</span>
          <Button size="sm" variant="ghost" icon={<X />} onClick={onExit}>
            {s.leave}
          </Button>
        </div>
      </header>

      <form
        key={question.id}
        className="qz-question"
        data-panel-in="side"
        aria-labelledby={`${id}-q`}
        onSubmit={(event) => {
          event.preventDefault()
          if (shown) next()
          else respond()
        }}
      >
        <p ref={statementRef} className="qz-question-text" id={`${id}-q`} tabIndex={-1}>
          <InlineMarkdown text={content.question} />
        </p>
        {many ? <p className="qz-quiet">{s.pickMany}</p> : null}
        <div
          className="qz-options"
          data-kind={truefalse ? 'truefalse' : 'choice'}
          role={many ? 'group' : 'radiogroup'}
          aria-labelledby={`${id}-q`}
        >
          {content.options.map((option, index) => {
            const isChosen = shown ? answer.chosen.includes(index) : chosen.includes(index)
            const isAnswer = content.answer.includes(index)
            const mark = shown ? (isAnswer ? 'right' : isChosen ? 'wrong' : undefined) : undefined
            return (
              <label
                key={index}
                className="qz-option"
                data-chosen={isChosen || undefined}
                data-mark={mark}
              >
                <input
                  type={many ? 'checkbox' : 'radio'}
                  name={`${id}-options`}
                  className="qz-option-input"
                  checked={isChosen}
                  disabled={shown}
                  onChange={() => {
                    setChosen((previous) => toggleChoice(content, previous, index))
                  }}
                />
                {truefalse ? null : (
                  <span className="qz-option-letter" aria-hidden="true">
                    {letter(index)}
                  </span>
                )}
                <span className="qz-option-text">
                  <InlineMarkdown text={option} />
                </span>
                {mark === 'right' ? (
                  <Check className="qz-option-mark" aria-hidden="true" />
                ) : mark === 'wrong' ? (
                  <X className="qz-option-mark" aria-hidden="true" />
                ) : null}
              </label>
            )
          })}
        </div>

        <div aria-live="polite" className="qz-feedback-live">
          {shown ? (
            <div className="qz-feedback" data-tone={verdict === 'right' ? 'positive' : 'negative'}>
              <p className="qz-verdict">
                {verdict === 'right' ? s.right : `${s.wrong} ${correction}`}
              </p>
              {content.explanation === undefined ? null : (
                <p className="qz-explanation">
                  <InlineMarkdown text={content.explanation} />
                </p>
              )}
            </div>
          ) : null}
        </div>

        <div className="qz-question-actions">
          {shown ? (
            <Button ref={nextRef} type="submit" variant="primary">
              {last ? s.finish : s.next}
            </Button>
          ) : (
            <Button type="submit" variant="primary" disabled={chosen.length === 0}>
              {s.answer}
            </Button>
          )}
          <span className="qz-keys">{s.keys(content.options.length, !truefalse)}</span>
        </div>
      </form>
    </div>
  )
}

function PracticeResult({
  state,
  contents,
  headingRef,
  onRetry,
  onExit,
}: {
  state: PracticeState
  contents: Map<string, QuestionContent>
  headingRef: Ref<HTMLHeadingElement> | undefined
  onRetry: () => void
  onExit: () => void
}) {
  const result = practiceResult(state)
  // Coming from the last question, the control that ended it is gone: the keyboard goes to the
  // title, so the result is read out.
  const resultRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const focus = document.activeElement
    if (focus === null || focus === document.body) {
      resultRef.current?.querySelector<HTMLElement>('.qz-result-title')?.focus()
    }
  }, [])
  const lettersOf = (content: QuestionContent, indexes: readonly number[]) =>
    isTrueFalse(content.options)
      ? indexes.map((index) => content.options[index] ?? '').join(', ')
      : indexes.map((index) => letter(index)).join(', ')
  return (
    <div ref={resultRef} className="qz-practice qz-result">
      <header className="qz-result-head" data-rise="">
        <h1 ref={headingRef} tabIndex={-1} className="qz-result-title">
          {r.title}
        </h1>
        <p className="qz-score">
          <span aria-hidden="true">
            {r.score(result.right, result.total)}{' '}
            <span className="qz-score-unit">{r.scoreUnit}</span>
          </span>
          <span className="ui-visually-hidden">{r.scoreLabel(result.right, result.total)}</span>
        </p>
      </header>

      <section className="qz-result-section" aria-labelledby="qz-by-topic">
        <h2 id="qz-by-topic" className="qz-section-title">
          {r.byTopic}
        </h2>
        <ul className="qz-result-topics">
          {result.topics.map((topic) => (
            <li key={topic.path} className="qz-result-topic">
              <span className="qz-result-topic-name">{topic.title}</span>
              <span className="qz-bar" aria-hidden="true">
                <span
                  className="qz-bar-fill"
                  data-grow="x"
                  style={{
                    transform: `scaleX(${String(topic.total === 0 ? 0 : topic.right / topic.total)})`,
                  }}
                />
              </span>
              <span className="qz-num">{r.score(topic.right, topic.total)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="qz-result-section" aria-labelledby="qz-wrong">
        <h2 id="qz-wrong" className="qz-section-title">
          {r.wrongTitle}
        </h2>
        {result.wrong.length === 0 ? (
          <p className="qz-quiet">{r.allRight}</p>
        ) : (
          <ol className="qz-wrong-list">
            {result.wrong.map(({ question, chosen }) => {
              const content = contents.get(question.id)
              if (content === undefined) return null
              return (
                <li key={question.id} className="qz-wrong">
                  <p className="qz-wrong-question">
                    <InlineMarkdown text={content.question} />
                  </p>
                  <p className="qz-wrong-answer">
                    <Check aria-hidden="true" className="qz-wrong-icon" />
                    <span>
                      {content.answer.map((index, at) => (
                        <span key={index}>
                          {at > 0 ? '; ' : ''}
                          {isTrueFalse(content.options) ? null : <b>{letter(index)}. </b>}
                          <InlineMarkdown text={content.options[index] ?? ''} />
                        </span>
                      ))}
                    </span>
                  </p>
                  <p className="qz-quiet">
                    {chosen.length === 0 ? r.noAnswer : r.yourAnswer(lettersOf(content, chosen))}
                  </p>
                  {content.explanation === undefined ? null : (
                    <p className="qz-explanation">
                      <InlineMarkdown text={content.explanation} />
                    </p>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </section>

      <div className="qz-actions">
        {result.wrong.length > 0 ? (
          <Button variant="primary" onClick={onRetry}>
            {r.redoWrong}
          </Button>
        ) : null}
        <Button variant={result.wrong.length > 0 ? 'secondary' : 'primary'} onClick={onExit}>
          {r.back}
        </Button>
      </div>
    </div>
  )
}
