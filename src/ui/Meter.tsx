import './meter.css'

export interface MeterProps {
  /** The accessible name. */
  label: string
  value: number
  max: number
  /** The value in words, for example '12 MB de 10 GB'. */
  valueText: string
}

/** A usage bar at the true ratio; a zero has no stub. */
export function Meter({ label, value, max, valueText }: MeterProps) {
  const ratio = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0
  return (
    <div
      className="ui-meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
    >
      <div className="ui-meter-fill" style={{ transform: `scaleX(${String(ratio)})` }} />
    </div>
  )
}
