import type { Ref } from 'react'
import { TaskCapture } from '@/ui'
import type { TaskMeta, TaskPriority } from '@/vault'
import { tasksStrings as text } from './strings'
import { addDays, nextWeek } from './views'
import type { TaskWriter } from './writes'

type DateChoice = 'none' | 'today' | 'tomorrow' | 'week'
type PriorityChoice = 'none' | TaskPriority

const dateOptions = [
  { value: 'none', label: text.menu.noDate },
  { value: 'today', label: text.menu.today },
  { value: 'tomorrow', label: text.menu.tomorrow },
  { value: 'week', label: text.capture.nextWeek },
] as const satisfies readonly { value: DateChoice; label: string }[]

const priorityOptions = [
  { value: 'none', label: text.menu.noPriority },
  { value: 'high', label: text.menu.high },
  { value: 'medium', label: text.menu.medium },
  { value: 'low', label: text.menu.low },
] as const satisfies readonly { value: PriorityChoice; label: string }[]

function dueOf(choice: DateChoice, today: string): string | undefined {
  switch (choice) {
    case 'none':
      return undefined
    case 'today':
      return today
    case 'tomorrow':
      return addDays(today, 1)
    case 'week':
      return nextWeek(today)
  }
}

export interface CaptureFieldProps {
  writer: TaskWriter
  today: string
  /** The date chosen when the field opens. */
  defaultDate?: DateChoice
  autoFocus?: boolean
  inputRef?: Ref<HTMLInputElement>
  /** After a task was written. */
  onCaptured?: () => void
  /** The date and priority show only once something is typed (see TaskCapture). */
  compact?: boolean
}

/** Quick capture: a line of text appended as a task to today's daily note. */
export function CaptureField({
  writer,
  today,
  defaultDate = 'none',
  autoFocus,
  inputRef,
  onCaptured,
  compact,
}: CaptureFieldProps) {
  return (
    <TaskCapture<DateChoice, PriorityChoice>
      labels={text.capture}
      dateOptions={dateOptions}
      defaultDate={defaultDate}
      priorityOptions={priorityOptions}
      defaultPriority="none"
      {...(autoFocus === undefined ? {} : { autoFocus })}
      {...(inputRef === undefined ? {} : { inputRef })}
      {...(compact === undefined ? {} : { compact })}
      onSubmit={async (line, date, priority) => {
        const meta: TaskMeta = {}
        const due = dueOf(date, today)
        if (due !== undefined) meta.due = due
        if (priority !== 'none') meta.priority = priority
        const outcome = await writer.capture(line, meta)
        if (outcome.ok) onCaptured?.()
        return outcome.ok
      }}
    />
  )
}
