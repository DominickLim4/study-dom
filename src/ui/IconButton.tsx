import type { ComponentPropsWithRef, FocusEvent, ReactNode } from 'react'
import { Kbd } from './Kbd'
import { Tooltip } from './Tooltip'
import './icon-button.css'

export interface IconButtonProps extends Omit<ComponentPropsWithRef<'button'>, 'children'> {
  /** The accessible name, always shown as the tooltip too. */
  label: string
  /** A 16px outline icon. */
  icon: ReactNode
  /** Shown in the tooltip, already formatted for the platform. */
  shortcut?: string
  /** On the tinted frame or on the white sheet; sets the hover fill. */
  ground?: 'frame' | 'sheet'
}

/**
 * Whether the last thing the person did was press Tab: focus that arrives that way is the person
 * moving to a control, and gets its tooltip. Focus that arrives any other way (a dialog opening
 * after Enter, a menu closing) does not, so Escape still closes the dialog in one press.
 */
let tabbing = false
if (typeof document !== 'undefined') {
  document.addEventListener(
    'keydown',
    (event) => {
      tabbing = event.key === 'Tab'
    },
    true,
  )
  document.addEventListener(
    'pointerdown',
    () => {
      tabbing = false
    },
    true,
  )
}

/**
 * A button that is only an icon: for universal actions (close, maximize, collapse, more). It
 * always has an accessible name and a tooltip, which opens on hover and when the button is reached
 * with Tab. Anything else is a labelled Button.
 */
export function IconButton({
  label,
  icon,
  shortcut,
  ground = 'sheet',
  className,
  type = 'button',
  onFocus,
  ...rest
}: IconButtonProps) {
  return (
    <Tooltip
      content={
        <>
          {label}
          {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
        </>
      }
    >
      <button
        {...rest}
        type={type}
        aria-label={label}
        className={['ui-icon-button', className].filter(Boolean).join(' ')}
        data-ground={ground}
        onFocus={(event: FocusEvent<HTMLButtonElement>) => {
          onFocus?.(event)
          // The tooltip's own focus handler skips a prevented event.
          if (!tabbing) event.preventDefault()
        }}
      >
        {icon}
      </button>
    </Tooltip>
  )
}
