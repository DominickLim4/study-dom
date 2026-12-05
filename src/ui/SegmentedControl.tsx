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

/**
 * One choice among a few, as a radio group: arrow keys move, the selection follows. The option
 * chosen is the group's one tab stop. The group itself is never one: Radix makes it a stop that
 * sends the keyboard on to the option and steps aside on Shift+Tab only after a render, which
 * Firefox can miss, so Shift+Tab landed on the group and was sent straight back in.
 */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onValueChange,
  describedBy,
  'data-tour': tour,
}: SegmentedControlProps<T>) {
  const stop = options.some((option) => option.value === value) ? value : options[0]?.value
  return (
    <RadioGroup.Root
      className="ui-segmented"
      aria-label={label}
      aria-describedby={describedBy}
      data-tour={tour}
      tabIndex={-1}
      value={value}
      orientation="horizontal"
      onValueChange={(next) => {
        const option = options.find((candidate) => candidate.value === next)
        if (option !== undefined) onValueChange(option.value)
      }}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          value={option.value}
          className="ui-segmented-item"
          tabIndex={option.value === stop ? 0 : -1}
        >
          {option.icon}
          {option.label}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  )
}
