import { Check, ChevronRight } from 'lucide-react'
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

export const ContextMenuSub = RadixContextMenu.Sub

export function ContextMenuSubTrigger({
  children,
  icon,
}: {
  children: ReactNode
  icon?: ReactNode
}) {
  return (
    <RadixContextMenu.SubTrigger className="ui-menu-item ui-menu-sub-trigger">
      {icon}
      <span className="ui-menu-label">{children}</span>
      <ChevronRight className="ui-menu-sub-arrow" aria-hidden="true" />
    </RadixContextMenu.SubTrigger>
  )
}

export function ContextMenuSubContent({ children }: { children: ReactNode }) {
  return (
    <RadixContextMenu.Portal>
      <RadixContextMenu.SubContent className="ui-menu" sideOffset={4} collisionPadding={8}>
        {children}
      </RadixContextMenu.SubContent>
    </RadixContextMenu.Portal>
  )
}

/** A set of radio items of which exactly one is chosen (see MenuRadioGroup). */
export function ContextMenuRadioGroup<Value extends string>({
  value,
  values,
  onValueChange,
  children,
}: {
  value: Value
  values: readonly Value[]
  onValueChange: (value: Value) => void
  children: ReactNode
}) {
  return (
    <RadixContextMenu.RadioGroup
      value={value}
      onValueChange={(next) => {
        const found = values.find((candidate) => candidate === next)
        if (found !== undefined) onValueChange(found)
      }}
    >
      {children}
    </RadixContextMenu.RadioGroup>
  )
}

export function ContextMenuRadioItem({
  value,
  children,
  icon,
}: {
  value: string
  children: ReactNode
  /** Drawn after the check, before the label. */
  icon?: ReactNode
}) {
  return (
    <RadixContextMenu.RadioItem value={value} className="ui-menu-item ui-menu-radio">
      <span className="ui-menu-check" aria-hidden="true">
        <RadixContextMenu.ItemIndicator>
          <Check />
        </RadixContextMenu.ItemIndicator>
      </span>
      {icon}
      <span className="ui-menu-label">{children}</span>
    </RadixContextMenu.RadioItem>
  )
}

export function ContextMenuLabel({ children }: { children: ReactNode }) {
  return <RadixContextMenu.Label className="ui-menu-group-label">{children}</RadixContextMenu.Label>
}
