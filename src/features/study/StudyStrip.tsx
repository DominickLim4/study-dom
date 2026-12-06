import { Check, CornerDownLeft, SkipForward, X } from 'lucide-react'
import { Button } from '@/ui'
import { activeStep, progressOf, type StudyState } from './session'
import { kindOf, stepShortName, studyStrings } from './strings'

const text = studyStrings.strip

export interface StudyStripProps {
  state: StudyState
  /** The current step's work is over (see stepComplete). */
  complete: boolean
  /** One quiet line about the step: the time of the reviews, or what closes the step. */
  status: string
  /** Said once the step's work is over ("Tentativa concluída."); null until then. */
  completeMessage: string | null
  /** The focused pane does not show the current step. */
  away: boolean
  onNext: () => void
  onBack: () => void
  onEnd: () => void
}

/**
 * The session at the top of the sheet while it goes on, whatever the panes show: the steps (the
 * current one marked), what closes it, and the step's actions. A row of the sheet, like the
 * attention mode's; it never takes the focus.
 */
export function StudyStrip({
  state,
  complete,
  status,
  completeMessage,
  away,
  onNext,
  onBack,
  onEnd,
}: StudyStripProps) {
  const current = activeStep(state)
  if (current === null) return null
  const { position, total } = progressOf(state)
  const last = position === total
  const kind = studyStrings.kindName[kindOf(current.step)]
  const name = stepShortName(current.step)
  let number = 0
  return (
    <section className="study-strip" aria-label={text.label}>
      <p className="study-strip-name">{text.name}</p>
      <ol className="study-strip-steps">
        {state.steps.map((step, index) => {
          if (step.status === 'empty') return null
          number++
          return (
            <li
              key={index}
              className="study-strip-step"
              data-status={step.status}
              aria-current={step.status === 'active' ? 'step' : undefined}
            >
              <span className="study-strip-mark" aria-hidden="true">
                {step.status === 'done' ? <Check /> : String(number)}
              </span>
              <span className="study-strip-step-name">{stepShortName(step.step)}</span>
            </li>
          )
        })}
      </ol>
      {/* Keyed by the step: the line comes in again when the step changes. */}
      <p key={current.index} className="study-strip-status" data-panel-in="">
        {status}
      </p>
      {/* What a screen reader hears: the step as it begins, then what closed it. */}
      <p className="ui-visually-hidden" role="status">
        {completeMessage ?? text.announce(position, total, kind, name)}
      </p>
      <div className="study-strip-actions">
        {away ? (
          <Button size="sm" variant="ghost" icon={<CornerDownLeft />} collapsible onClick={onBack}>
            {text.back}
          </Button>
        ) : null}
        {complete ? (
          <Button size="sm" variant="primary" onClick={onNext}>
            {last ? text.finish : text.next}
          </Button>
        ) : (
          <Button size="sm" icon={<SkipForward />} collapsible onClick={onNext}>
            {text.skip}
          </Button>
        )}
        <Button size="sm" variant="ghost" icon={<X />} collapsible onClick={onEnd}>
          {text.end}
        </Button>
      </div>
    </section>
  )
}
