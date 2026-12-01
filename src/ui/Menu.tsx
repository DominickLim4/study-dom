import { DropdownMenu } from 'radix-ui'
import type { ReactNode } from 'react'
import { Kbd } from './Kbd'
import './menu.css'

export const Menu = DropdownMenu.Root
export const MenuTrigger = DropdownMenu.Trigger

export interface MenuContentProps {
  children: ReactNode
  align?: 'start' | 'center' | 'end'
}

export function MenuContent({ children, align = 'start' }: MenuContentProps) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content className="ui-menu" align={align} sideOffset={6} collisionPadding={8}>
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  )
}

export interface MenuItemProps {
  children: ReactNode
  icon?: ReactNode
  shortcut?: string
  tone?: 'default' | 'danger'
  disabled?: boolean
  onSelect?: () => void
}

export function MenuItem({
  children,
  icon,
  shortcut,
  tone = 'default',
  disabled,
  onSelect,
}: MenuItemProps) {
  return (
    <DropdownMenu.Item
      className="ui-menu-item"
      data-tone={tone}
      {...(disabled === undefined ? {} : { disabled })}
      {...(onSelect === undefined ? {} : { onSelect })}
    >
      {icon}
      <span className="ui-menu-label">{children}</span>
      {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
    </DropdownMenu.Item>
  )
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="ui-menu-separator" />
}
