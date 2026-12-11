import type { ReactNode } from 'react'

// What a menu of the menu bar lists (see MenuBar.tsx), apart from the bar itself: plain types, so
// that what only describes a menu (a module's menu, src/kernel) does not reach the bar's code.

export interface MenuBarItem {
  kind: 'item'
  id: string
  label: string
  icon?: ReactNode
  /** A quiet fact after the label: a count, "3 de 10". */
  meta?: string
  /** What is said instead of the label and meta, when together they do not read as a phrase. */
  name?: string
  /** The place on screen now. */
  current?: boolean
  disabled?: boolean
  /** Goes to the item's place (click, Enter, or Space on an item without submenu). */
  onActivate?: () => void
  /** Its submenu, read only when it opens. */
  children?: () => readonly MenuBarEntry[]
}

export interface MenuBarHeading {
  kind: 'heading'
  id: string
  label: string
}

export interface MenuBarSeparator {
  kind: 'separator'
  id: string
}

export type MenuBarEntry = MenuBarItem | MenuBarHeading | MenuBarSeparator
