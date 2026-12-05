import { ChevronDown, Check } from 'lucide-react'
import { useId, useState, type Ref } from 'react'
import { Button } from './Button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from './Menu'
import { SegmentedControl, type SegmentedOption } from './SegmentedControl'
import './task-capture.css'

export interface TaskCaptureLabels {
  field: string
  placeholder: string
  submit: string
  date: string
  priority: string
}

export interface TaskCaptureProps<D extends string, P extends string> {
  labels: TaskCaptureLabels
  dateOptions: readonly SegmentedOption<D>[]
  defaultDate: D
  priorityOptions: readonly SegmentedOption<P>[]
  defaultPriority: P
  /** Resolves true when the task was written; the field clears only then. */
  onSubmit: (text: string, date: D, priority: P) => Promise<boolean>
  inputRef?: Ref<HTMLInputElement>
  autoFocus?: boolean
  /**
   * Shows the date and the priority only once something is typed, so the field reads as one quiet
   * line where it is not the main thing (Início). Until then the defaults apply.
   */
  compact?: boolean
}

/** One line of text, a quick date and a priority; Enter writes it. */
export function TaskCapture<D extends string, P extends string>({
  labels,
  dateOptions,
  defaultDate,
  priorityOptions,
  defaultPriority,
  onSubmit,
  inputRef,
  autoFocus,
  compact = false,
}: TaskCaptureProps<D, P>) {
  const fieldId = useId()
  const [text, setText] = useState('')
  const [date, setDate] = useState<D>(defaultDate)
  const [priority, setPriority] = useState<P>(defaultPriority)
  const [busy, setBusy] = useState(false)
  const chosen = priorityOptions.find((option) => option.value === priority)

  const submit = async () => {
    if (busy || text.trim() === '') return
    setBusy(true)
    try {
      if (await onSubmit(text.trim(), date, priority)) {
        setText('')
        setDate(defaultDate)
        setPriority(defaultPriority)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="ui-capture"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="ui-capture-line">
        <label className="ui-visually-hidden" htmlFor={fieldId}>
          {labels.field}
        </label>
        <input
          ref={inputRef}
          id={fieldId}
          className="ui-capture-input"
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          placeholder={labels.placeholder}
          value={text}
          autoFocus={autoFocus}
          onChange={(event) => {
            setText(event.currentTarget.value)
          }}
        />
        <Button type="submit" variant="primary" busy={busy} disabled={text.trim() === ''}>
          {labels.submit}
        </Button>
      </div>
      {compact && text === '' ? null : (
        <div className="ui-capture-options" data-reveal={compact ? '' : undefined}>
          <SegmentedControl
            label={labels.date}
            value={date}
            options={dateOptions}
            onValueChange={setDate}
          />
          <Menu>
            <MenuTrigger asChild>
              <button
                type="button"
                className="ui-capture-priority"
                aria-label={`${labels.priority}: ${chosen?.label ?? ''}`}
              >
                {chosen?.label}
                <ChevronDown aria-hidden="true" />
              </button>
            </MenuTrigger>
            <MenuContent align="start">
              {priorityOptions.map((option) => (
                <MenuItem
                  key={option.value}
                  icon={
                    <Check
                      aria-hidden="true"
                      style={{ visibility: option.value === priority ? 'visible' : 'hidden' }}
                    />
                  }
                  onSelect={() => {
                    setPriority(option.value)
                  }}
                >
                  {option.label}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        </div>
      )}
    </form>
  )
}
