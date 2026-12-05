import { Ellipsis } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton } from './IconButton'
import { Menu, MenuContent, MenuTrigger } from './Menu'

export interface MoreMenuProps {
  /** The accessible name and tooltip of the "⋯" button, saying whose actions it holds. */
  label: string
  /** MenuItem, MenuSeparator and so on. */
  children: ReactNode
  /** On the tinted frame or on the white sheet. */
  ground?: 'frame' | 'sheet'
  className?: string
  /** Marks the part for the app's guided tours. */
  'data-tour'?: string
}

/**
 * The named "⋯" menu at the end of a header: the secondary and maintenance actions of a screen or
 * a part of it, out of the way of the one main action.
 */
export function MoreMenu({
  label,
  children,
  ground = 'sheet',
  className,
  'data-tour': tour,
}: MoreMenuProps) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton
          label={label}
          icon={<Ellipsis aria-hidden="true" />}
          ground={ground}
          data-tour={tour}
          {...(className === undefined ? {} : { className })}
        />
      </MenuTrigger>
      <MenuContent align="end">{children}</MenuContent>
    </Menu>
  )
}
