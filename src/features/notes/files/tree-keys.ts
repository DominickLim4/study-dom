import type { VaultPath } from '@/platform/types'
import type { TreeRow } from './tree-model'

// Keyboard of the file tree, after the ARIA tree pattern: one tab stop; arrows move and open or
// close folders; Home and End; Enter opens a note or toggles a folder; '*' opens every folder
// beside the focused one; F2 renames; Delete moves to the trash; Shift+F10 or the context-menu
// key opens the actions menu; Alt+Up and Alt+Down ask to move the row among its siblings (a
// top-level folder in its separator, a separator among the others). Letters are type-ahead,
// handled by the component.

export type TreeKeyAction =
  | { type: 'focus'; index: number }
  | { type: 'expand'; path: VaultPath }
  | { type: 'collapse'; path: VaultPath }
  | { type: 'expand-all'; paths: VaultPath[] }
  | { type: 'open'; path: VaultPath; background: boolean }
  | { type: 'rename'; path: VaultPath }
  | { type: 'delete'; path: VaultPath }
  | { type: 'menu'; path: VaultPath }
  /** Alt+Up or Alt+Down: the row asks to move one place among its siblings (where it can). */
  | { type: 'reorder'; path: VaultPath; delta: -1 | 1 }

export interface TreeKey {
  key: string
  shiftKey: boolean
  altKey: boolean
  /** Ctrl elsewhere, ⌘ on Apple platforms. */
  modKey: boolean
}

/** What a key does on the row at `index`; null when the tree does not use it. */
export function treeKeyAction(
  event: TreeKey,
  rows: readonly TreeRow[],
  index: number,
): TreeKeyAction | null {
  const row = rows[index]
  if (row === undefined) {
    return rows.length > 0 && (event.key === 'ArrowDown' || event.key === 'Home')
      ? { type: 'focus', index: 0 }
      : null
  }
  const { node } = row
  const plain = !event.altKey && !event.modKey
  if (event.altKey && !event.modKey && !event.shiftKey) {
    if (event.key === 'ArrowUp') return { type: 'reorder', path: node.path, delta: -1 }
    if (event.key === 'ArrowDown') return { type: 'reorder', path: node.path, delta: 1 }
  }
  switch (event.key) {
    case 'ArrowDown':
      return plain && index < rows.length - 1 ? { type: 'focus', index: index + 1 } : null
    case 'ArrowUp':
      return plain && index > 0 ? { type: 'focus', index: index - 1 } : null
    case 'Home':
      return plain ? { type: 'focus', index: 0 } : null
    case 'End':
      return plain ? { type: 'focus', index: rows.length - 1 } : null
    case 'ArrowRight':
      if (!plain || node.kind !== 'dir') return null
      if (!row.expanded) return { type: 'expand', path: node.path }
      return node.children.length > 0 ? { type: 'focus', index: index + 1 } : null
    case 'ArrowLeft':
      if (!plain) return null
      if (node.kind === 'dir' && row.expanded) return { type: 'collapse', path: node.path }
      return row.parent === -1 ? null : { type: 'focus', index: row.parent }
    case 'Enter':
      if (event.altKey || event.shiftKey) return null
      if (node.kind === 'dir') {
        return row.expanded
          ? { type: 'collapse', path: node.path }
          : { type: 'expand', path: node.path }
      }
      return { type: 'open', path: node.path, background: event.modKey }
    case '*': {
      const siblings = rows.filter(
        (other) => other.parent === row.parent && other.node.kind === 'dir' && !other.expanded,
      )
      return siblings.length === 0
        ? null
        : { type: 'expand-all', paths: siblings.map((other) => other.node.path) }
    }
    case 'F2':
      return plain && !event.shiftKey ? { type: 'rename', path: node.path } : null
    case 'Delete':
      return plain && !event.shiftKey ? { type: 'delete', path: node.path } : null
    case 'Backspace':
      // The Mac keyboard has no forward Delete key: ⌘⌫ is how Finder moves to the trash.
      return event.modKey && !event.altKey && !event.shiftKey
        ? { type: 'delete', path: node.path }
        : null
    case 'F10':
      return event.shiftKey && plain ? { type: 'menu', path: node.path } : null
    case 'ContextMenu':
      return { type: 'menu', path: node.path }
    default:
      return null
  }
}

/** A key that types a character for type-ahead (no modifier but Shift, one character). */
export function isTypeAheadKey(event: TreeKey & { key: string }): boolean {
  return !event.altKey && !event.modKey && event.key.length === 1 && event.key !== '*'
}
