import { ArrowLeftRight, Check, ListOrdered, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button, Popover, PopoverContent, PopoverTrigger } from '@/ui'
import { wholeMinutes } from './presence'
import {
  breakStep,
  currentPart,
  finishPart,
  makeStep,
  partsFrom,
  partsText,
  type Step,
  type StepSource,
} from './steps'
import { attentionStrings as text } from './strings'
import './attention.css'

// The attention mode at the top of the work area: the time bar, the next step, the banner shown on
// coming back, and the gentle reminder. Nothing here takes the focus unless the person asks.

// ---- Tempo visível ----------------------------------------------------------------------------

export interface FocusClock {
  elapsedMs: number
  remainingMs: number
  plannedMs: number
  countUp: boolean
  paused: boolean
}

/** What the quiet line counts when no session runs: the step, or the open page. */
export interface OpenSince {
  kind: 'step' | 'page'
  /** Epoch milliseconds. */
  at: number
}

const HOUR = 3_600_000

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** The bar's fill (0 to 1) and its words. */
export function timeBarView(
  focus: FocusClock | null,
  since: OpenSince | null,
  now: number,
  stepwise: boolean,
): { fill: number | null; words: string | null; paused: boolean } {
  if (focus !== null) {
    if (focus.countUp) {
      // No end: the fill goes round once an hour, like a minute hand.
      const lap = focus.elapsedMs % HOUR
      const fill = stepwise ? Math.floor(lap / 60_000) / 60 : lap / HOUR
      return {
        fill,
        words: focus.paused
          ? text.bar.paused
          : text.bar.counted(Math.floor(focus.elapsedMs / 60_000)),
        paused: focus.paused,
      }
    }
    const left = Math.max(0, focus.remainingMs)
    const raw = focus.plannedMs > 0 ? left / focus.plannedMs : 0
    // Under reduced motion it moves in whole minutes, without sliding.
    const fill = stepwise
      ? Math.ceil(left / 60_000) / Math.max(1, Math.ceil(focus.plannedMs / 60_000))
      : raw
    const leftMinutes = Math.ceil(left / 60_000)
    return {
      fill: Math.min(1, Math.max(0, fill)),
      words: focus.paused
        ? text.bar.paused
        : leftMinutes <= 1
          ? text.bar.lastMinute
          : text.bar.left(leftMinutes),
      paused: focus.paused,
    }
  }
  if (since === null) return { fill: null, words: null, paused: false }
  const minutes = Math.floor(Math.max(0, now - since.at) / 60_000)
  return {
    fill: null,
    words: since.kind === 'step' ? text.bar.inStep(minutes) : text.bar.inPage(minutes),
    paused: false,
  }
}

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
    }, everyMs)
    return () => {
      clearInterval(timer)
    }
  }, [everyMs])
  return now
}

/** The thin bar across the top of the work area; it empties with the focus session. */
export function TimeBar({ focus, since }: { focus: FocusClock | null; since: OpenSince | null }) {
  const now = useNow(focus === null ? 30_000 : 1000)
  const stepwise = reducedMotion()
  const view = timeBarView(focus, since, now, stepwise)
  return (
    <div
      className="att-time"
      data-paused={view.paused || undefined}
      data-quiet={view.fill === null || undefined}
    >
      <div className="att-time-track" aria-hidden="true">
        {view.fill === null ? null : (
          <div className="att-time-fill" style={{ transform: `scaleX(${String(view.fill)})` }} />
        )}
      </div>
    </div>
  )
}

/** The words of the bar, at the end of the step row. */
export function TimeWords({ focus, since }: { focus: FocusClock | null; since: OpenSince | null }) {
  const now = useNow(focus === null ? 30_000 : 1000)
  const view = timeBarView(focus, since, now, true)
  if (view.words === null) return null
  return (
    <p className="att-time-words ui-mono" aria-live="off">
      {view.words}
    </p>
  )
}

// ---- Próximo passo ----------------------------------------------------------------------------

export interface TaskOption {
  key: string
  text: string
  /** The note it is in. */
  title: string
  overdue: boolean
  source: Extract<StepSource, { kind: 'task' }>
}

export type TaskChoices =
  { status: 'loading' } | { status: 'ready'; today: TaskOption[]; open: TaskOption[] }

export interface NextStepRowProps {
  step: Step | null
  onStepChange: (step: Step | null) => void
  tasks: TaskChoices
  /** Ticks the task through the tasks' own path; resolves to whether it was ticked. */
  onTick: (source: Extract<StepSource, { kind: 'task' }>) => Promise<boolean>
  /** Changes each time the palette (or the reminder) asks to set the step. */
  pickRequest: number
  /** The time words, at the end of the row. */
  time?: ReactNode
}

const MAX_SHOWN = 8

function normalize(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function StepPicker({
  tasks,
  onPick,
  onCancel,
}: {
  tasks: TaskChoices
  onPick: (text: string, source: StepSource) => void
  onCancel: () => void
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const trimmed = query.trim()
  const list =
    tasks.status === 'loading'
      ? []
      : trimmed === ''
        ? tasks.today
        : tasks.open.filter((task) => normalize(task.text).includes(normalize(trimmed)))
  return (
    <form
      className="att-picker"
      onSubmit={(event) => {
        event.preventDefault()
        if (trimmed !== '') onPick(trimmed, { kind: 'typed' })
      }}
    >
      <div className="ui-field">
        <label className="ui-field-label" htmlFor={`${id}-field`}>
          {text.step.field}
        </label>
        <div className="att-picker-input">
          <Search aria-hidden="true" />
          <input
            id={`${id}-field`}
            className="ui-input"
            value={query}
            autoComplete="off"
            aria-describedby={`${id}-hint`}
            onChange={(event) => {
              setQuery(event.target.value)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query !== '') {
                event.stopPropagation()
                setQuery('')
              }
            }}
          />
        </div>
        <p id={`${id}-hint`} className="ui-field-hint">
          {text.step.fieldHint}
        </p>
      </div>
      {trimmed === '' ? null : (
        <Button type="submit" size="sm" variant="primary" className="att-picker-typed">
          {text.step.useTyped(trimmed.length > 60 ? `${trimmed.slice(0, 60)}…` : trimmed)}
        </Button>
      )}
      <section className="att-picker-tasks" aria-labelledby={`${id}-list`}>
        <h3 id={`${id}-list`} className="att-picker-heading">
          {trimmed === '' ? text.step.today : text.step.found}
        </h3>
        {tasks.status === 'loading' ? (
          <p className="att-quiet">{text.step.loading}</p>
        ) : list.length === 0 ? (
          <p className="att-quiet">{trimmed === '' ? text.step.noTasks : text.step.noMatch}</p>
        ) : (
          <ul className="att-picker-list">
            {list.slice(0, MAX_SHOWN).map((task) => (
              <li key={task.key}>
                <button
                  type="button"
                  className="att-picker-task"
                  onClick={() => {
                    onPick(task.text, task.source)
                  }}
                >
                  <span className="att-picker-task-text">{task.text}</span>
                  <span className="att-quiet">
                    {task.overdue ? `${text.step.overdue} · ` : ''}
                    {text.step.fromNote(task.title)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="att-picker-foot">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {text.step.cancel}
        </Button>
      </div>
    </form>
  )
}

function PartsEditor({
  step,
  onSave,
  onCancel,
}: {
  step: Step
  onSave: (parts: string[]) => void
  onCancel: () => void
}) {
  const id = useId()
  const [value, setValue] = useState(() => partsText(step))
  return (
    <form
      className="att-parts"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(partsFrom(value))
      }}
    >
      <div className="ui-field">
        <label className="ui-field-label" htmlFor={`${id}-parts`}>
          {text.step.partsField}
        </label>
        <textarea
          id={`${id}-parts`}
          className="ui-input att-parts-input"
          rows={5}
          value={value}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            setValue(event.target.value)
          }}
        />
        <p id={`${id}-hint`} className="ui-field-hint">
          {text.step.partsHint}
        </p>
      </div>
      <div className="att-picker-foot">
        {step.parts.length === 0 ? null : (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onSave([])
            }}
          >
            {text.step.partsClear}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {text.step.cancel}
        </Button>
        <Button size="sm" variant="primary" type="submit">
          {text.step.partsSave}
        </Button>
      </div>
    </form>
  )
}

/** The one thing being done now, with "Feito"; or the question of what it is. */
export function NextStepRow({
  step,
  onStepChange,
  tasks,
  onTick,
  pickRequest,
  time,
}: NextStepRowProps) {
  const [picking, setPicking] = useState(false)
  const [parting, setParting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const chooser = useRef<HTMLButtonElement>(null)
  const askNext = useRef(false)

  // The palette asks to set the step: the picker opens (its field takes the keyboard).
  const seen = useRef(pickRequest)
  useEffect(() => {
    if (pickRequest === seen.current) return
    seen.current = pickRequest
    setParting(false)
    setPicking(true)
  }, [pickRequest])

  // After "Feito" the row asks for the next step, and the keyboard goes to that question.
  useEffect(() => {
    if (step === null && askNext.current) {
      askNext.current = false
      chooser.current?.focus()
    }
  }, [step])

  const pick = (words: string, source: StepSource) => {
    const next = makeStep(words, source, new Date())
    if (next === null) return
    setFailed(false)
    onStepChange(next)
    setPicking(false)
  }

  const done = () => {
    if (step === null) return
    const result = finishPart(step)
    if (result.kind === 'next-part') {
      onStepChange(result.step)
      return
    }
    if (result.task === null) {
      askNext.current = true
      onStepChange(null)
      return
    }
    setBusy(true)
    setFailed(false)
    onTick(result.task)
      .then((ticked) => {
        if (ticked) {
          askNext.current = true
          onStepChange(null)
        } else setFailed(true)
      })
      .catch(() => {
        setFailed(true)
      })
      .finally(() => {
        setBusy(false)
      })
  }

  const part = step === null ? null : currentPart(step)
  const picker = (
    <PopoverContent label={text.step.pickerTitle} className="att-popover" align="start">
      <StepPicker
        tasks={tasks}
        onPick={pick}
        onCancel={() => {
          setPicking(false)
        }}
      />
    </PopoverContent>
  )

  return (
    <section className="att-step" aria-label={text.step.region}>
      {step === null ? (
        <>
          <p className="att-step-empty">{text.step.empty}</p>
          <Popover open={picking} onOpenChange={setPicking}>
            <PopoverTrigger asChild>
              <Button ref={chooser} size="sm" icon={<Search />}>
                {text.step.choose}
              </Button>
            </PopoverTrigger>
            {picker}
          </Popover>
          {time}
        </>
      ) : (
        <>
          <p className="att-step-now">
            <span className="att-step-kicker">{text.step.now}</span>
            <span className="att-step-text" title={step.text}>
              {step.text}
            </span>
            {part === null ? null : (
              <span className="att-step-part" title={part.text}>
                <span className="att-step-count ui-mono">
                  {text.step.partOf(part.number, part.of)}
                </span>
                <span className="att-step-part-text">{part.text}</span>
              </span>
            )}
          </p>
          {failed ? (
            <p className="att-step-error" role="alert">
              {text.step.tickFailed}
            </p>
          ) : null}
          {time}
          <div className="att-step-actions">
            <Popover open={parting} onOpenChange={setParting}>
              <PopoverTrigger asChild>
                <Button size="sm" variant="ghost" icon={<ListOrdered />} collapsible>
                  {step.parts.length === 0 ? text.step.breakDown : text.step.editParts}
                </Button>
              </PopoverTrigger>
              <PopoverContent label={text.step.partsTitle} className="att-popover" align="end">
                <PartsEditor
                  step={step}
                  onSave={(parts) => {
                    onStepChange(breakStep(step, parts))
                    setParting(false)
                  }}
                  onCancel={() => {
                    setParting(false)
                  }}
                />
              </PopoverContent>
            </Popover>
            <Popover open={picking} onOpenChange={setPicking}>
              <PopoverTrigger asChild>
                <Button size="sm" variant="ghost" icon={<ArrowLeftRight />} collapsible>
                  {text.step.change}
                </Button>
              </PopoverTrigger>
              {picker}
            </Popover>
            <Button size="sm" variant="primary" icon={<Check />} busy={busy} onClick={done}>
              {text.step.done}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

// ---- "Onde eu estava" and the gentle reminder -------------------------------------------------

export interface ResumeBannerProps {
  awayMs: number
  /** What the focused pane shows. */
  openTitle: string | null
  stepText: string | null
  onContinue: () => void
  onClose: () => void
}

/** Said once, politely, on coming back; it never takes the focus. */
export function ResumeBanner({
  awayMs,
  openTitle,
  stepText,
  onContinue,
  onClose,
}: ResumeBannerProps) {
  return (
    <section className="att-float att-resume" role="status" aria-label={text.resume.region}>
      <div className="att-float-text">
        <p className="att-float-title">{text.resume.title(wholeMinutes(awayMs))}</p>
        {openTitle === null ? null : <p className="att-quiet">{text.resume.open(openTitle)}</p>}
        <p className="att-quiet">
          {stepText === null ? text.resume.noStep : text.resume.step(stepText)}
        </p>
      </div>
      <div className="att-float-actions">
        <Button size="sm" variant="ghost" onClick={onClose}>
          {text.resume.close}
        </Button>
        <Button size="sm" variant="primary" onClick={onContinue}>
          {text.resume.resume}
        </Button>
      </div>
    </section>
  )
}

const NUDGE_MS = 20_000

/** "Ainda em …?": small, silent, gone by itself after 20 s. */
export function GentleNudge({
  stepText,
  onYes,
  onChange,
  onGone,
}: {
  stepText: string
  onYes: () => void
  onChange: () => void
  onGone: () => void
}) {
  const [held, setHeld] = useState(false)
  // The 20 s count only restarts when the pointer or the keyboard leaves it, never on a re-render.
  const gone = useRef(onGone)
  useEffect(() => {
    gone.current = onGone
  })
  useEffect(() => {
    if (held) return
    const timer = setTimeout(() => {
      gone.current()
    }, NUDGE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [held])
  return (
    <section
      className="att-float att-nudge"
      role="status"
      aria-label={text.nudge.region}
      onPointerEnter={() => {
        setHeld(true)
      }}
      onPointerLeave={() => {
        setHeld(false)
      }}
      onFocus={() => {
        setHeld(true)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false)
      }}
    >
      <p className="att-float-title">{text.nudge.question(stepText)}</p>
      <div className="att-float-actions">
        <Button size="sm" variant="ghost" onClick={onChange}>
          {text.nudge.change}
        </Button>
        <Button size="sm" onClick={onYes}>
          {text.nudge.yes}
        </Button>
      </div>
    </section>
  )
}
