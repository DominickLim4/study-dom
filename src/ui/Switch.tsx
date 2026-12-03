import { useId, type ReactNode } from 'react'
import './switch.css'

export interface SwitchProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  /** The switch's name, shown beside it. */
  label: ReactNode
  /** One line under the name: what it does, or its state. */
  description?: ReactNode
  disabled?: boolean
}

/**
 * An on/off setting: a button with the switch role, its name beside the track and an optional line
 * under it. Imported from '@/ui/Switch' by the screens that use it, never by the first page.
 */
export function Switch({ checked, onCheckedChange, label, description, disabled }: SwitchProps) {
  const id = useId()
  return (
    <div className="ui-switch-field">
      <button
        type="button"
        role="switch"
        className="ui-switch"
        aria-checked={checked}
        aria-describedby={description === undefined ? undefined : `${id}-text`}
        disabled={disabled}
        onClick={() => {
          onCheckedChange(!checked)
        }}
      >
        <span className="ui-switch-track" aria-hidden="true">
          <span className="ui-switch-thumb" />
        </span>
        <span className="ui-switch-label">{label}</span>
      </button>
      {description === undefined ? null : (
        <p id={`${id}-text`} className="ui-switch-text">
          {description}
        </p>
      )}
    </div>
  )
}
