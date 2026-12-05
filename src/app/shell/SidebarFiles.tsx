import { FileTree } from '@/features/notes/files'
import { useDrawingsHost } from '@/app/drawings-host'
import { shownPath, useFilesHost } from '@/app/files-host'
import { formatShortcut } from '@/app/commands/shortcuts'
import { navigate, type Route } from '@/app/router'
import { useAnnounce } from '@/app/shell/Announcer'
import { useTreeViewState } from '@/app/shell/tree-view'
import { strings } from '@/app/strings'

export interface SidebarFilesProps {
  route: Route
  apple: boolean
  variant?: 'sidebar' | 'sheet'
  onNavigate?: () => void
}

/**
 * The person's notes (or, by choice, every file of the vault), in the sidebar under the
 * navigation or in the phone menu.
 */
export function SidebarFiles({ route, apple, variant = 'sidebar', onNavigate }: SidebarFilesProps) {
  const { actions, local, vaultId, openEntry, treeView } = useFilesHost()
  const view = useTreeViewState(treeView)
  const { create } = useDrawingsHost()
  const announce = useAnnounce()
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
      view={view}
      onViewChange={(next) => {
        void treeView.set(next)
      }}
      onAnnounce={(message, tone) => {
        announce(message, tone)
      }}
      onOpenTrash={() => {
        navigate({ name: 'trash' })
      }}
      onCreateDrawing={(dir) => {
        create(dir ?? undefined).then(
          (path) => {
            navigate({ name: 'drawing', path })
          },
          () => {
            announce(strings.drawings.createFailed, 'negative')
          },
        )
      }}
      {...(onNavigate === undefined ? {} : { onNavigate })}
    />
  )
}
