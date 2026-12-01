import type { ComponentPropsWithRef, ReactNode } from 'react'
import { Kbd } from './Kbd'
import { Tooltip } from './Tooltip'
import './icon-button.css'

export interface IconButtonProps extends Omit<ComponentPropsWithRef<'button'>, 'children'> {
  /** The accessible name, also shown as the tooltip. */
  label: string
  /** A 16px outline icon. */
  icon: ReactNode
  /** Shown in the tooltip, already formatted for the platform. */
  shortcut?: string
  /** On the tinted frame or on the white sheet; sets the hover fill. */
  ground?: 'frame' | 'sheet'
  /** Off where the icon says it all and a tooltip would only get in the way (a dialog's close). */
  tooltip?: boolean
}

export function IconButton({
  label,
  icon,
  shortcut,
  ground = 'sheet',
  tooltip = true,
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  const button = (
    <button
      {...rest}
      type={type}
      aria-label={label}
      className={['ui-icon-button', className].filter(Boolean).join(' ')}
      data-ground={ground}
    >
      {icon}
    </button>
  )
  if (!tooltip) return button
  return (
    <Tooltip
      content={
        <>
          {label}
          {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
        </>
      }
    >
      {button}
    </Tooltip>
  )
}
