import { Check } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { ReactNode } from 'react'
import { Kbd } from './Kbd'
import './menu.css'

export const Menu = DropdownMenu.Root
export const MenuTrigger = DropdownMenu.Trigger

export interface MenuContentProps {
  children: ReactNode
  align?: 'start' | 'center' | 'end'
  /** Prevent the default to keep focus where an action moved it instead of on the trigger. */
  onCloseAutoFocus?: (event: Event) => void
}

export function MenuContent({ children, align = 'start', onCloseAutoFocus }: MenuContentProps) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        className="ui-menu"
        align={align}
        sideOffset={6}
        collisionPadding={8}
        {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
      >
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

export function MenuLabel({ children }: { children: ReactNode }) {
  return <DropdownMenu.Label className="ui-menu-group-label">{children}</DropdownMenu.Label>
}

export const MenuGroup = DropdownMenu.Group

export interface MenuRadioGroupProps<Value extends string> {
  value: Value
  /** The values the group offers: a value outside them (never chosen by an item) is ignored. */
  values: readonly Value[]
  onValueChange: (value: Value) => void
  children: ReactNode
}

/** A set of radio items of which exactly one is chosen. */
export function MenuRadioGroup<Value extends string>({
  value,
  values,
  onValueChange,
  children,
}: MenuRadioGroupProps<Value>) {
  return (
    <DropdownMenu.RadioGroup
      value={value}
      onValueChange={(next) => {
        const found = values.find((candidate) => candidate === next)
        if (found !== undefined) onValueChange(found)
      }}
    >
      {children}
    </DropdownMenu.RadioGroup>
  )
}

export interface MenuRadioItemProps {
  value: string
  children: ReactNode
  /** A second line under the label that says what choosing it means. */
  hint?: ReactNode
  disabled?: boolean
}

/** A choice in a MenuRadioGroup, marked with a check when chosen. */
export function MenuRadioItem({ value, children, hint, disabled }: MenuRadioItemProps) {
  return (
    <DropdownMenu.RadioItem
      value={value}
      className="ui-menu-item ui-menu-radio"
      data-hint={hint === undefined ? undefined : ''}
      {...(disabled === undefined ? {} : { disabled })}
    >
      <span className="ui-menu-check" aria-hidden="true">
        <DropdownMenu.ItemIndicator>
          <Check />
        </DropdownMenu.ItemIndicator>
      </span>
      <span className="ui-menu-label">
        {children}
        {hint === undefined ? null : <span className="ui-menu-hint">{hint}</span>}
      </span>
    </DropdownMenu.RadioItem>
  )
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="ui-menu-separator" />
}
