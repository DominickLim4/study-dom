import { RadioGroup } from 'radix-ui'
import type { ReactNode } from 'react'
import './segmented-control.css'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: ReactNode
}

export interface SegmentedControlProps<T extends string> {
  /** The accessible name of the group. */
  label: string
  value: T
  options: readonly SegmentedOption<T>[]
  onValueChange: (value: T) => void
  /** The id of a line that says more about the choice. */
  describedBy?: string
  /** Marks the part for the app's guided tours. */
  'data-tour'?: string
}

/** One choice among a few, as a radio group: arrow keys move, the selection follows. */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onValueChange,
  describedBy,
  'data-tour': tour,
}: SegmentedControlProps<T>) {
  return (
    <RadioGroup.Root
      className="ui-segmented"
      aria-label={label}
      aria-describedby={describedBy}
      data-tour={tour}
      value={value}
      orientation="horizontal"
      onValueChange={(next) => {
        const option = options.find((candidate) => candidate.value === next)
        if (option !== undefined) onValueChange(option.value)
      }}
    >
      {options.map((option) => (
        <RadioGroup.Item key={option.value} value={option.value} className="ui-segmented-item">
          {option.icon}
          {option.label}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  )
}
