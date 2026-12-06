import { Ellipsis, FolderInput, Pencil, Trash2 } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import type { VaultPath } from '@/platform/types'
import { IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/ui'
import { notesStrings } from '@/features/notes/strings'
import type { FileActions } from './actions'
import type { TreeKind } from './tree-model'

const text = notesStrings.noteMenu

export interface EntryMenuProps {
  path: VaultPath
  kind: Exclude<TreeKind, 'dir'>
  /** The name shown on screen, for the menu button's name. */
  title: string
  files: FileActions
  /** Renames in place, where the entry is shown (its title). */
  onRename: () => void
  /**
   * Actions on the entry's content ("Explicar de memória"), first in the menu. Each runs once the
   * menu has closed and let go of the focus, so it can move the focus elsewhere.
   */
  actions?: readonly EntryAction[]
  /** Items about the entry's content (a note's fonts), after the actions. */
  extra?: ReactNode
}

export interface EntryAction {
  label: string
  icon: ReactNode
  run: () => void
}

/**
 * "Mais ações" of a note or a drawing shown on screen: what the tree's menu does to it (Renomear,
 * Mover para…, Mover para a lixeira), where it is.
 */
export function EntryMenu({
  path,
  kind,
  title,
  files,
  onRename,
  actions = [],
  extra,
}: EntryMenuProps) {
  // A choice runs once the menu has closed and let go of the focus (the name field, the picker).
  const after = useRef<(() => void) | null>(null)
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton label={text.label(title)} icon={<Ellipsis />} />
      </MenuTrigger>
      <MenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          const run = after.current
          after.current = null
          if (run === null) return
          event.preventDefault()
          run()
        }}
      >
        {actions.map((action) => (
          <MenuItem
            key={action.label}
            icon={action.icon}
            onSelect={() => {
              after.current = action.run
            }}
          >
            {action.label}
          </MenuItem>
        ))}
        {actions.length === 0 ? null : <MenuSeparator />}
        {extra === undefined ? null : (
          <>
            {extra}
            <MenuSeparator />
          </>
        )}
        <MenuItem
          icon={<Pencil aria-hidden="true" />}
          shortcut="F2"
          onSelect={() => {
            after.current = onRename
          }}
        >
          {text.rename}
        </MenuItem>
        <MenuItem
          icon={<FolderInput aria-hidden="true" />}
          onSelect={() => {
            after.current = () => {
              files.request({ type: 'move', path, kind })
            }
          }}
        >
          {text.move}
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          icon={<Trash2 aria-hidden="true" />}
          tone="danger"
          onSelect={() => {
            void files.trash(path, kind)
          }}
        >
          {text.trash}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
