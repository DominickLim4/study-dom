import { useId, useRef, useState } from 'react'
import { Button, Dialog, DialogContent, Spinner } from '@/ui'
import type { DayCloseFacts } from '@/vault'
import { dayCloseStrings as text } from './strings'
import './day-close.css'

/** The day as the dialog shows it: read from the index when the dialog opens. */
export type DayCloseData =
  | { status: 'loading' }
  | { status: 'error' }
  /** `closedBefore`: today's daily note has a closing already. */
  | { status: 'ready'; facts: DayCloseFacts; closedBefore: boolean }

/** How "Fechar o dia" went; nothing was written unless `closed`. */
export type DayCloseOutcome =
  | { closed: true }
  | { closed: false; reason: 'blocked-text' | 'blocked-daily' | 'unsaved' | 'error' }

export interface CloseDayDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Today, as a person says it ("Domingo, 6 de dezembro"). */
  dateLabel: string
  data: DayCloseData
  /** "Como foi?", kept by the host on this device until the day is closed. */
  text: string
  onTextChange: (text: string) => void
  /** Appends the closing to today's daily note; the dialog closes when it was written. */
  onConfirm: () => Promise<DayCloseOutcome>
}

/** Tasks named in the dialog; the rest are counted. */
const TASKS_SHOWN = 5

const FAILURES: Record<Exclude<DayCloseOutcome, { closed: true }>['reason'], string> = {
  'blocked-text': text.blocked.text,
  'blocked-daily': text.blocked.daily,
  unsaved: text.unsaved,
  error: text.failed,
}

/**
 * "Fechar o dia": today's numbers and tasks to read, then "Como foi?" (optional) and the one
 * action, which appends both to today's daily note. "Agora não" closes and keeps the text.
 */
export function CloseDayDialog({
  open,
  onOpenChange,
  dateLabel,
  data,
  text: written,
  onTextChange,
  onConfirm,
}: CloseDayDialogProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  const ids = useId()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const confirm = () => {
    if (busy || data.status !== 'ready') return
    setBusy(true)
    setFailure(null)
    onConfirm().then(
      (outcome) => {
        setBusy(false)
        if (outcome.closed) onOpenChange(false)
        else {
          setFailure(FAILURES[outcome.reason])
          field.current?.focus()
        }
      },
      () => {
        setBusy(false)
        setFailure(text.failed)
      },
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return
        if (!next) setFailure(null)
        onOpenChange(next)
      }}
    >
      <DialogContent
        title={text.title}
        description={dateLabel}
        className="dc"
        onOpenAutoFocus={(event) => {
          // The day is read first by eye; the keyboard goes where there is something to do.
          event.preventDefault()
          field.current?.focus()
        }}
        footer={
          <>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                onOpenChange(false)
              }}
            >
              {text.later}
            </Button>
            <Button
              variant="primary"
              busy={busy}
              disabled={data.status !== 'ready'}
              onClick={confirm}
            >
              {text.close}
            </Button>
          </>
        }
      >
        <section className="dc-day" aria-labelledby={`${ids}-today`}>
          <h3 id={`${ids}-today`} className="dc-heading">
            {text.todayHeading}
          </h3>
          {data.status === 'ready' ? (
            <DayFacts facts={data.facts} />
          ) : data.status === 'error' ? (
            <p className="dc-state" role="alert">
              {text.loadFailed}
            </p>
          ) : (
            <p className="dc-state" role="status">
              <Spinner size={14} label={null} />
              {text.loading}
            </p>
          )}
        </section>

        {data.status === 'ready' ? (
          <div className="dc-tasks">
            <TaskList
              heading={text.doneHeading}
              empty={text.doneEmpty}
              tasks={data.facts.tasksDone}
            />
            <TaskList
              heading={text.tomorrowHeading}
              empty={text.tomorrowEmpty}
              tasks={data.facts.tasksTomorrow}
            />
          </div>
        ) : null}

        {data.status === 'ready' && data.closedBefore ? (
          <p className="dc-note">{text.closedBefore}</p>
        ) : null}

        <div className="dc-field">
          <label className="dc-label" htmlFor={`${ids}-how`}>
            {text.howLabel}
          </label>
          <p id={`${ids}-hint`} className="dc-hint">
            {text.howHint}
          </p>
          <textarea
            ref={field}
            id={`${ids}-how`}
            className="ui-input dc-text"
            name="day-close-how"
            autoComplete="off"
            rows={4}
            value={written}
            aria-describedby={`${ids}-hint${failure === null ? '' : ` ${ids}-failure`}`}
            aria-invalid={failure === null ? undefined : true}
            onChange={(event) => {
              onTextChange(event.target.value)
              setFailure(null)
            }}
            onKeyDown={(event) => {
              // Mod+Enter closes the day from the field, as in the other writing dialogs.
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                confirm()
              }
            }}
          />
          {failure === null ? (
            <p className="dc-hint">{text.where}</p>
          ) : (
            <p id={`${ids}-failure`} className="ui-field-error" role="alert">
              {failure}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function DayFacts({ facts }: { facts: DayCloseFacts }) {
  const rows: [string, string][] = [
    [text.facts.focus, text.facts.focusValue(facts.focusMinutes)],
    [text.facts.reviews, text.value(facts.reviews)],
    [text.facts.problems, text.facts.problemsValue(facts.problemsTried, facts.problemsSolved)],
    [text.facts.lessons, text.value(facts.lessons)],
    [text.facts.points, text.value(facts.points)],
  ]
  return (
    <dl className="dc-facts">
      {rows.map(([label, value]) => (
        <div key={label} className="dc-fact">
          <dt>{label}</dt>
          <dd className="ui-num">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function TaskList({
  heading,
  empty,
  tasks,
}: {
  heading: string
  empty: string
  tasks: readonly string[]
}) {
  const id = useId()
  const shown = tasks.slice(0, TASKS_SHOWN)
  const rest = tasks.length - shown.length
  return (
    <section className="dc-list" aria-labelledby={id}>
      <h3 id={id} className="dc-heading">
        {heading}
      </h3>
      {tasks.length === 0 ? (
        <p className="dc-empty">{empty}</p>
      ) : (
        <ul>
          {shown.map((task, at) => (
            <li key={at}>{task}</li>
          ))}
          {rest > 0 ? <li className="dc-more">{text.more(rest)}</li> : null}
        </ul>
      )}
    </section>
  )
}
