import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useEffect, useId, useRef, useState, type SyntheticEvent, type ReactNode } from 'react'
import { Button } from './Button'
import { ConfirmDialog } from './ConfirmDialog'
import { Dialog, DialogContent } from './Dialog'
import { uiStrings } from './strings'
import './guide.css'

const text = uiStrings.guide

export interface GuideStepsProps {
  names: readonly string[]
  current: number
}

/** "Passo 2 de 4": the steps of a guide as a quiet numbered row, the current one marked. */
export function GuideSteps({ names, current }: GuideStepsProps) {
  return (
    <ol className="ui-guide-steps" aria-label={text.step(current + 1, names.length)}>
      {names.map((name, index) => (
        <li
          key={`${String(index)}-${name}`}
          aria-current={index === current ? 'step' : undefined}
          data-done={index < current || undefined}
        >
          <span className="ui-guide-step-number" aria-hidden="true">
            {index + 1}
          </span>
          <span className="ui-guide-step-name">{name}</span>
        </li>
      ))}
    </ol>
  )
}

export interface GuideStepProps {
  /** Changes with every step: the heading takes the focus each time it does. */
  stepKey: string
  title: string
  /** One or two sentences: what this step is for. */
  intro?: ReactNode
  children?: ReactNode
  /** Shown above the footer and announced: why the step cannot go on yet. */
  error?: string | null
  /** "Voltar"; absent on the first step. */
  onBack?: () => void
  backLabel?: string
  /** The step's main action (Enter in a field runs it too). */
  nextLabel: string
  nextIcon?: ReactNode
  onNext: () => void
  nextBusy?: boolean
  nextDisabled?: boolean
  /** Quiet actions beside the main one. */
  extra?: ReactNode
}

/**
 * One step of a guide: its heading (focused when the step appears, so a screen reader says where
 * the person is), a short intro, the fields, the error that stops it and Voltar / Continuar. A
 * form, so Enter in a field continues.
 */
export function GuideStep({
  stepKey,
  title,
  intro,
  children,
  error = null,
  onBack,
  backLabel = text.back,
  nextLabel,
  nextIcon = <ArrowRight />,
  onNext,
  nextBusy = false,
  nextDisabled = false,
  extra,
}: GuideStepProps) {
  const id = useId()
  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (!nextBusy && !nextDisabled) onNext()
  }
  return (
    <form className="ui-guide-step" aria-labelledby={`${id}-title`} noValidate onSubmit={submit}>
      <GuideHeading id={`${id}-title`} stepKey={stepKey} title={title} intro={intro} />
      <div className="ui-guide-step-body">{children}</div>
      <div className="ui-guide-error" role="alert">
        {error}
      </div>
      <footer className="ui-guide-footer">
        {onBack === undefined ? (
          <span />
        ) : (
          <Button variant="ghost" icon={<ArrowLeft />} onClick={onBack}>
            {backLabel}
          </Button>
        )}
        <div className="ui-guide-footer-end">
          {extra}
          <Button
            type="submit"
            variant="primary"
            icon={nextIcon}
            busy={nextBusy}
            disabled={nextDisabled}
          >
            {nextLabel}
          </Button>
        </div>
      </footer>
    </form>
  )
}

/**
 * A step's heading and intro, for steps that are not a GuideStep form: it takes the focus each
 * time `stepKey` changes, so a screen reader says where the person is.
 */
export function GuideHeading({
  id,
  stepKey,
  title,
  intro,
}: {
  id?: string
  stepKey: string
  title: string
  intro?: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [stepKey])
  return (
    <header className="ui-guide-step-head">
      <h3 ref={heading} id={id} tabIndex={-1} className="ui-guide-step-title">
        {title}
      </h3>
      {intro === undefined ? null : <div className="ui-guide-step-intro">{intro}</div>}
    </header>
  )
}

export interface FieldProps {
  label: string
  /** A short example or what the field is for, under the label. */
  hint?: ReactNode
  /** Why the value cannot be used; shown and announced next to the field. */
  error?: string | null
  optional?: boolean
  /** The control, given the ids that tie it to its label, hint and error. */
  children: (control: {
    id: string
    'aria-describedby'?: string
    'aria-invalid'?: boolean
  }) => ReactNode
  className?: string
}

/** A labelled field: label, hint with an example, the control, the error beside it. */
export function Field({
  label,
  hint,
  error = null,
  optional = false,
  children,
  className,
}: FieldProps) {
  const id = useId()
  const described = [
    hint === undefined ? null : `${id}-hint`,
    error === null ? null : `${id}-error`,
  ]
    .filter((item): item is string => item !== null)
    .join(' ')
  return (
    <div className={['ui-field', className].filter(Boolean).join(' ')}>
      <label className="ui-field-label" htmlFor={`${id}-control`}>
        {label}
        {optional ? <span className="ui-field-optional"> {text.optional}</span> : null}
      </label>
      {hint === undefined ? null : (
        <p id={`${id}-hint`} className="ui-field-hint">
          {hint}
        </p>
      )}
      {children({
        id: `${id}-control`,
        ...(described === '' ? {} : { 'aria-describedby': described }),
        ...(error === null ? {} : { 'aria-invalid': true }),
      })}
      {error === null ? null : (
        <p id={`${id}-error`} className="ui-field-error">
          {error}
        </p>
      )}
    </div>
  )
}

export interface GuideDialogProps {
  open: boolean
  title: string
  /** Something was filled in: closing asks first. */
  dirty: boolean
  /** Closes the guide; `discard` when the person chose to throw the draft away. */
  onClose: (discard: boolean) => void
  children?: ReactNode
}

/**
 * The dialog a guide lives in. Closing it with something filled in asks once: keep the draft for
 * the session (the guide opens again where it was), throw it away, or go on. Focus goes to the
 * step's heading, not to the first field.
 */
export function GuideDialog({ open, title, dirty, onClose, children }: GuideDialogProps) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (next) return
          if (dirty) setAsking(true)
          else onClose(false)
        }}
      >
        <DialogContent
          title={title}
          className="ui-guide"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
          }}
        >
          {children}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={open && asking}
        onOpenChange={setAsking}
        title={text.confirm.title}
        description={text.confirm.description}
        cancelLabel={text.confirm.cancel}
        confirmLabel={text.confirm.discard}
        secondary={{
          label: text.confirm.keep,
          onSelect: () => {
            setAsking(false)
            onClose(false)
          },
        }}
        onConfirm={() => {
          setAsking(false)
          onClose(true)
        }}
      />
    </>
  )
}
