import { ContextMenu as RadixContextMenu } from 'radix-ui'
import type { ReactNode } from 'react'
import { Kbd } from './Kbd'
import './menu.css'

export const ContextMenu = RadixContextMenu.Root
export const ContextMenuTrigger = RadixContextMenu.Trigger

export interface ContextMenuContentProps {
  children: ReactNode
  /** Names the menu for assistive technology. */
  label?: string
  /** Prevent the default to keep focus where an action moved it. */
  onCloseAutoFocus?: (event: Event) => void
}

/** The right-click menu: the same surface and rows as the dropdown menu. */
export function ContextMenuContent({ children, label, onCloseAutoFocus }: ContextMenuContentProps) {
  return (
    <RadixContextMenu.Portal>
      <RadixContextMenu.Content
        className="ui-menu"
        collisionPadding={8}
        {...(label === undefined ? {} : { 'aria-label': label })}
        {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
      >
        {children}
      </RadixContextMenu.Content>
    </RadixContextMenu.Portal>
  )
}

export interface ContextMenuItemProps {
  children: ReactNode
  icon?: ReactNode
  shortcut?: string
  tone?: 'default' | 'danger'
  disabled?: boolean
  onSelect?: () => void
}

export function ContextMenuItem({
  children,
  icon,
  shortcut,
  tone = 'default',
  disabled,
  onSelect,
}: ContextMenuItemProps) {
  return (
    <RadixContextMenu.Item
      className="ui-menu-item"
      data-tone={tone}
      {...(disabled === undefined ? {} : { disabled })}
      {...(onSelect === undefined ? {} : { onSelect })}
    >
      {icon}
      <span className="ui-menu-label">{children}</span>
      {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
    </RadixContextMenu.Item>
  )
}

export function ContextMenuSeparator() {
  return <RadixContextMenu.Separator className="ui-menu-separator" />
}
