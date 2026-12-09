import { Check, ChevronRight } from 'lucide-react'
import { ContextMenu as RadixContextMenu } from 'radix-ui'
import type { KeyboardEvent, ReactNode } from 'react'
import { Kbd } from './Kbd'
import './menu.css'

export const ContextMenu = RadixContextMenu.Root
export const ContextMenuTrigger = RadixContextMenu.Trigger

/**
 * For a menu's `onCloseAutoFocus`: whether an action already gave the keyboard to something (a
 * section it opened), which then keeps it instead of the menu's trigger.
 */
export function tookFocus(): boolean {
  const active = document.activeElement
  return active !== null && active !== document.body && active.closest('[role="menu"]') === null
}

/** Shift+F10 or the menu key: the keys that open a context menu from the keyboard. */
export function isContextMenuKey(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
): boolean {
  if (event.key === 'ContextMenu') return true
  return event.key === 'F10' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
}

/**
 * Opens the context menu of the element a key was pressed on (Shift+F10, the menu key), under it,
 * as a right click there would. Returns whether the key was one of those.
 */
export function openContextMenuFromKeyboard(event: KeyboardEvent<HTMLElement>): boolean {
  if (!isContextMenuKey(event)) return false
  event.preventDefault()
  const element = event.currentTarget
  const box = element.getBoundingClientRect()
  element.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: box.left + Math.min(24, box.width / 2),
      clientY: box.bottom - 2,
    }),
  )
  return true
}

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
