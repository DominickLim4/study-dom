import { Check, ChevronRight } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { ReactNode } from 'react'
import { Kbd } from './Kbd'
import './menu.css'

export const Menu = DropdownMenu.Root
export const MenuTrigger = DropdownMenu.Trigger

export interface MenuContentProps {
  children: ReactNode
  align?: 'start' | 'center' | 'end'
  /** The side of the trigger it opens on when there is room (the other one otherwise). */
  side?: 'top' | 'bottom'
  /**
   * Where the menu is put in the page; the body by default. A menu opened from inside another
   * floating element goes inside it, so that element knows the focus is still its own.
   */
  container?: HTMLElement | null
  className?: string
  /** Prevent the default to keep focus where an action moved it instead of on the trigger. */
  onCloseAutoFocus?: (event: Event) => void
}

export function MenuContent({
  children,
  align = 'start',
  side = 'bottom',
  container,
  className,
  onCloseAutoFocus,
}: MenuContentProps) {
  return (
    <DropdownMenu.Portal {...(container === undefined ? {} : { container })}>
      <DropdownMenu.Content
        className={['ui-menu', className].filter(Boolean).join(' ')}
        align={align}
        side={side}
        sideOffset={6}
        collisionPadding={8}
        {...(onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus })}
      >
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  )
}

export const MenuSub = DropdownMenu.Sub

export function MenuSubTrigger({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <DropdownMenu.SubTrigger className="ui-menu-item ui-menu-sub-trigger">
      {icon}
      <span className="ui-menu-label">{children}</span>
      <ChevronRight className="ui-menu-sub-arrow" aria-hidden="true" />
    </DropdownMenu.SubTrigger>
  )
}

export function MenuSubContent({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.SubContent
        className={['ui-menu', className].filter(Boolean).join(' ')}
        sideOffset={4}
        collisionPadding={8}
      >
        {children}
      </DropdownMenu.SubContent>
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

export function MenuLabel({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <DropdownMenu.Label className="ui-menu-group-label" {...(id === undefined ? {} : { id })}>
      {children}
    </DropdownMenu.Label>
  )
}

export const MenuGroup = DropdownMenu.Group

export interface MenuRadioGroupProps<Value extends string> {
  value: Value
  /** The values the group offers: a value outside them (never chosen by an item) is ignored. */
  values: readonly Value[]
  onValueChange: (value: Value) => void
  children: ReactNode
  /** Names the group for assistive technology (say what is being chosen). */
  label?: string
}

/** A set of radio items of which exactly one is chosen. */
export function MenuRadioGroup<Value extends string>({
  value,
  values,
  onValueChange,
  children,
  label,
}: MenuRadioGroupProps<Value>) {
  return (
    <DropdownMenu.RadioGroup
      {...(label === undefined ? {} : { 'aria-label': label })}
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
  /** Drawn after the check, before the label. */
  icon?: ReactNode
}

/** A choice in a MenuRadioGroup, marked with a check when chosen. */
export function MenuRadioItem({ value, children, hint, disabled, icon }: MenuRadioItemProps) {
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
      {icon}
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
