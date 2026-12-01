import { FileTree } from '@/features/notes/files'
import { shownPath, useFilesHost } from '@/app/files-host'
import { formatShortcut } from '@/app/commands/shortcuts'
import type { Route } from '@/app/router'

export interface SidebarFilesProps {
  route: Route
  apple: boolean
  variant?: 'sidebar' | 'sheet'
  onNavigate?: () => void
}

/** The vault's file tree, in the sidebar under the navigation or in the phone menu. */
export function SidebarFiles({ route, apple, variant = 'sidebar', onNavigate }: SidebarFilesProps) {
  const { actions, local, vaultId, openEntry } = useFilesHost()
  return (
    <FileTree
      vaultId={vaultId}
      local={local}
      actions={actions}
      current={shownPath(route)}
      onOpen={openEntry}
      apple={apple}
      formatShortcut={(shortcut) => formatShortcut(shortcut, apple)}
      variant={variant}
      {...(onNavigate === undefined ? {} : { onNavigate })}
    />
  )
}
