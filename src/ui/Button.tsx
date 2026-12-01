import type { ComponentPropsWithRef, ReactNode } from 'react'
import { Spinner } from './Spinner'
import './button.css'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant
  size?: 'md' | 'sm'
  /** A 16px outline icon before the label. */
  icon?: ReactNode
  /** Shows a spinner and blocks the button while an action runs. */
  busy?: boolean
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  busy = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={['ui-button', className].filter(Boolean).join(' ')}
      data-variant={variant}
      data-size={size}
      disabled={disabled === true || busy}
      aria-busy={busy || undefined}
    >
      {busy ? <Spinner size={14} label={null} /> : icon}
      {children}
    </button>
  )
}
