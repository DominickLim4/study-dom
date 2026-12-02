import { Popover as RadixPopover } from 'radix-ui'
import type { ReactNode } from 'react'
import './popover.css'

export const Popover = RadixPopover.Root
export const PopoverTrigger = RadixPopover.Trigger
export const PopoverClose = RadixPopover.Close

export interface PopoverContentProps {
  /** The accessible name of the panel. */
  label: string
  children: ReactNode
  align?: 'start' | 'center' | 'end'
  className?: string
}

/** A small floating panel anchored to its trigger: focus moves in, Escape closes it. */
export function PopoverContent({ label, children, align = 'end', className }: PopoverContentProps) {
  return (
    <RadixPopover.Portal>
      <RadixPopover.Content
        className={['ui-popover', className].filter(Boolean).join(' ')}
        aria-label={label}
        align={align}
        sideOffset={8}
        collisionPadding={12}
      >
        {children}
      </RadixPopover.Content>
    </RadixPopover.Portal>
  )
}
