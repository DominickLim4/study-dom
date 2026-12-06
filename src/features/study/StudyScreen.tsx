import { Check, Minus } from 'lucide-react'
import type { CSSProperties, Ref } from 'react'
import { Button, Spinner } from '@/ui'
import type { StudyStep } from './plan'
import { activeStep, progressOf, studySummary, type StepStatus, type StudyState } from './session'
import { kindOf, minutesText, statusWord, stepDetail, studyStrings as text } from './strings'
import './study.css'

export interface StudyScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  /** The session kept on this device, if any (going on, or over and not dismissed). */
  state: StudyState | null
  /** What a new session would hold; read from the index while no session goes on. */
  plan: { status: 'loading' } | { status: 'error' } | { status: 'ready'; steps: StudyStep[] }
  /** A focus session already runs: starting will not start another. */
  focusRunning: boolean
  starting: boolean
  onStart: () => void
  onRetry: () => void
  onGoToStep: () => void
  onEnd: () => void
  /** Forgets the summary and goes to Início. */
  onDismiss: () => void
  /** Forgets the summary and shows what a new session would hold. */
  onAgain: () => void
}

/**
 * Estudar agora: what the session holds (or held), step by step. The steps are done in the screens
 * that exist for them; this screen only plans, follows and sums up.
 */
export function StudyScreen(props: StudyScreenProps) {
  const { state } = props
  if (state !== null && state.endedAt !== null) return <Summary {...props} state={state} />
  if (state !== null) return <Running {...props} state={state} />
  return <Plan {...props} />
}

function StepList({
  steps,
}: {
  steps: readonly { step: StudyStep; status: StepStatus; reviews?: number }[]
}) {
  let number = 0
  return (
    <ol className="study-steps" aria-label={text.steps} data-stagger="">
      {steps.map(({ step, status, reviews }, index) => {
        if (status !== 'empty') number++
        const kind = kindOf(step)
        return (
          <li
            key={`${kind}-${String(index)}`}
            className="study-step"
            data-status={status}
            aria-current={status === 'active' ? 'step' : undefined}
            style={{ '--i': index } as CSSProperties}
          >
            <span className="study-step-mark" aria-hidden="true">
              {status === 'done' ? <Check /> : status === 'empty' ? <Minus /> : String(number)}
            </span>
            <div className="study-step-body">
              <p className="study-step-head">
                <span className="study-step-name">{text.kindName[kind]}</span>
                <span className="study-step-status">{statusWord[status]}</span>
              </p>
              <p className="study-step-detail">
                {reviews !== undefined && kind === 'review'
                  ? text.reviewsDone(reviews)
                  : stepDetail(step)}
              </p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function Plan({ headingRef, plan, focusRunning, starting, onStart, onRetry }: StudyScreenProps) {
  const steps = plan.status === 'ready' ? plan.steps : null
  const empty = steps?.every((step) => step.kind === 'empty') ?? false
  return (
    <div className="study">
      <h1 ref={headingRef} tabIndex={-1} className="study-title">
        {text.title}
      </h1>
      {plan.status === 'loading' ? (
        <p className="study-state" role="status">
          <Spinner size={14} label={null} />
          {text.loading}
        </p>
      ) : plan.status === 'error' || steps === null ? (
        <div className="study-state" role="alert">
          <p>{text.loadError}</p>
          <Button size="sm" onClick={onRetry}>
            {text.retry}
          </Button>
        </div>
      ) : (
        <>
          <p className="study-lede" data-rise="">
            {text.lede(steps)}
          </p>
          <StepList
            steps={steps.map((step) => ({
              step,
              status: step.kind === 'empty' ? 'empty' : 'pending',
            }))}
          />
          {empty ? (
            <p className="study-quiet">{text.nothing}</p>
          ) : (
            <>
              <p className="study-quiet">
                {text.howItWorks}
                {focusRunning ? ` ${text.focusRunning}` : ''}
              </p>
              <div className="study-actions">
                <Button variant="primary" onClick={onStart} busy={starting}>
                  {text.start}
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

function Running({
  headingRef,
  state,
  onGoToStep,
  onEnd,
}: StudyScreenProps & { state: StudyState }) {
  const { position, total } = progressOf(state)
  return (
    <div className="study">
      <h1 ref={headingRef} tabIndex={-1} className="study-title">
        {text.title}
      </h1>
      <p className="study-lede">{text.running(position, total)}</p>
      <StepList steps={state.steps} />
      <div className="study-actions">
        {activeStep(state) === null ? null : (
          <Button variant="primary" onClick={onGoToStep}>
            {text.goToStep}
          </Button>
        )}
        <Button variant="ghost" onClick={onEnd}>
          {text.end}
        </Button>
      </div>
    </div>
  )
}

function Summary({
  headingRef,
  state,
  onDismiss,
  onAgain,
}: StudyScreenProps & { state: StudyState }) {
  const summary = studySummary(state)
  const total = summary.steps.filter((step) => step.status !== 'empty').length
  return (
    <div className="study">
      <h1 ref={headingRef} tabIndex={-1} className="study-title" data-rise="">
        {text.summaryTitle}
      </h1>
      <p className="study-lede">
        {text.summaryLede(minutesText(summary.durationMs), summary.done, total)}
      </p>
      <StepList steps={summary.steps} />
      <div className="study-actions">
        <Button onClick={onDismiss} autoFocus>
          {text.backHome}
        </Button>
        <Button variant="ghost" onClick={onAgain}>
          {text.again}
        </Button>
      </div>
    </div>
  )
}
