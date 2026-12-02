import { useRef, useState, type ComponentPropsWithRef, type ReactNode } from 'react'
import { Spinner } from './Spinner'
import { Tooltip } from './Tooltip'
import './button.css'

/**
 * primary: the one main action of a screen (the accent's fill). secondary: an outlined action.
 * ghost: a quiet action, no fill until hovered. danger: destroys or replaces something.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant
  size?: 'md' | 'sm'
  /** A 16px outline icon before the label. */
  icon?: ReactNode
  /**
   * In a narrow pane or on a phone, show only the icon: the label stays the accessible name and
   * becomes the tooltip. Needs an icon. This is how a labelled button stays labelled where there
   * is room, instead of being an icon-only button everywhere.
   */
  collapsible?: boolean
  /** Shows a spinner and blocks the button while an action runs. */
  busy?: boolean
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  collapsible = false,
  busy = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const label = useRef<HTMLSpanElement>(null)
  const [tip, setTip] = useState(false)
  const canCollapse = collapsible && icon !== undefined
  const button = (
    <button
      {...rest}
      type={type}
      className={['ui-button', className].filter(Boolean).join(' ')}
      data-variant={variant}
      data-size={size}
      data-collapsible={canCollapse ? '' : undefined}
      disabled={disabled === true || busy}
      aria-busy={busy || undefined}
    >
      {busy ? <Spinner size={14} label={null} /> : icon}
      {children === undefined || children === null ? null : (
        <span ref={label} className="ui-button-label">
          {children}
        </span>
      )}
    </button>
  )
  if (!canCollapse) return button
  return (
    <Tooltip
      content={children}
      open={tip}
      onOpenChange={(open) => {
        // Only while the label is folded away: a visible label needs no tooltip repeating it.
        // (Folded, the label is visually hidden, one pixel wide, and still names the button.)
        const folded = label.current !== null && label.current.offsetWidth <= 1
        setTip(open && folded)
      }}
    >
      {button}
    </Tooltip>
  )
}
