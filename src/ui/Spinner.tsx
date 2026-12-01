import { uiStrings } from './strings'
import './spinner.css'

export interface SpinnerProps {
  size?: number
  /** Announced to assistive technology; null when a parent already says what is loading. */
  label?: string | null
}

export function Spinner({ size = 16, label = uiStrings.loading }: SpinnerProps) {
  return (
    <span
      className="ui-spinner"
      style={{ width: size, height: size }}
      role={label === null ? undefined : 'status'}
      aria-hidden={label === null ? true : undefined}
    >
      <svg viewBox="0 0 16 16" width={size} height={size} fill="none">
        <circle
          cx="8"
          cy="8"
          r="6.5"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeWidth="1.5"
        />
        <path
          d="M8 1.5a6.5 6.5 0 0 1 6.5 6.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      {label === null ? null : <span className="ui-visually-hidden">{label}</span>}
    </span>
  )
}
