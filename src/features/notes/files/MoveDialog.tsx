import { Command as Cmdk } from 'cmdk'
import { BookMarked, CalendarDays, Folder, House, NotebookPen, Shapes } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { Dialog, DialogContent } from '@/ui'
import { foldText } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import type { FileActions } from './actions'
import { useTreeData } from './tree-data'
import {
  NOTES_DIR,
  allFolders,
  displayName,
  isHiddenIn,
  isWithin,
  notesViewFolderName,
  parentPath,
  viewTree,
  type FixedFolder,
  type TreeKind,
} from './tree-model'

const text = notesStrings.files.move

interface FolderOption {
  path: VaultPath
  label: string
  /** The notes view's own folders (Diário, Desenhos, Leituras) and its top, drawn by their icons. */
  icon: 'notes' | FixedFolder | 'root' | 'folder'
}

function OptionIcon({ icon }: { icon: FolderOption['icon'] }) {
  switch (icon) {
    case 'notes':
      return <NotebookPen aria-hidden="true" />
    case 'daily':
      return <CalendarDays aria-hidden="true" />
    case 'drawings':
      return <Shapes aria-hidden="true" />
    case 'readings':
      return <BookMarked aria-hidden="true" />
    case 'root':
      return <House aria-hidden="true" />
    case 'folder':
      return <Folder aria-hidden="true" />
  }
}

interface Target {
  path: VaultPath
  kind: TreeKind
}

/**
 * "Mover para…": a folder picker for whatever asked to move (the tree's menu, the palette).
 * Typing filters the folders; arrows and Enter choose. The person's folders come first, by the
 * names "Minhas notas" gives them; the vault's root and the app's other areas follow, apart.
 */
export function MoveDialogHost({ actions }: { actions: FileActions }) {
  const [target, setTarget] = useState<Target | null>(null)
  const [query, setQuery] = useState('')
  const data = useTreeData()
  const input = useRef<HTMLInputElement>(null)
  /** A folder was chosen: the tree reveals the moved entry and takes the focus itself. */
  const chosen = useRef(false)

  useEffect(
    () =>
      actions.onRequest((request) => {
        if (request.type !== 'move') return
        setQuery('')
        setTarget({ path: request.path, kind: request.kind })
      }),
    [actions],
  )

  // First the folders as "Minhas notas" names them; then, apart, the vault's root and the folders
  // of the areas that view leaves out (courses, problems, tracks, attachments) by their paths.
  const groups = useMemo(() => {
    if (data.kind !== 'ready' || target === null) return { notes: [], rest: [] }
    const notes: FolderOption[] = [
      { path: NOTES_DIR, label: notesStrings.files.heading.notes, icon: 'notes' },
      ...allFolders(viewTree(data.root, 'notes')).map((node): FolderOption => ({
        path: node.path,
        label: notesViewFolderName(node.path) ?? node.path,
        icon: node.fixed ?? 'folder',
      })),
    ]
    const rest: FolderOption[] = [
      { path: '', label: notesStrings.files.root, icon: 'root' },
      ...allFolders(data.root)
        .filter((node) => isHiddenIn('notes', node.path))
        .map((node): FolderOption => ({ path: node.path, label: node.path, icon: 'folder' })),
    ]
    const folded = foldText(query.trim())
    const offered = (option: FolderOption) =>
      !(target.kind === 'dir' && isWithin(option.path, target.path) && option.path !== '') &&
      (folded === '' || foldText(option.label).includes(folded))
    return { notes: notes.filter(offered), rest: rest.filter(offered) }
  }, [data, query, target])

  const name = target === null ? '' : displayName(target.path, target.kind)
  const here = target === null ? null : parentPath(target.path)

  const option = (folder: FolderOption) => (
    <Cmdk.Item
      key={folder.path === '' ? '/' : folder.path}
      value={folder.path === '' ? '/' : folder.path}
      className="files-move-item"
      onSelect={() => {
        const moving = target
        chosen.current = true
        setTarget(null)
        if (moving === null) return
        void actions.move(moving.path, moving.kind, folder.path).then((outcome) => {
          if (outcome.ok) actions.request({ type: 'reveal', path: outcome.to })
        })
      }}
    >
      <OptionIcon icon={folder.icon} />
      <span className="files-move-label">{folder.label}</span>
      {folder.path === here ? <span className="files-move-here">{text.here}</span> : null}
    </Cmdk.Item>
  )

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) setTarget(null)
      }}
    >
      <DialogContent
        title={text.title(name)}
        description={text.description}
        className="files-move"
        onOpenAutoFocus={(event) => {
          // Straight to the filter, not the close button that comes first.
          event.preventDefault()
          chosen.current = false
          input.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (chosen.current) event.preventDefault()
        }}
      >
        <Cmdk
          className="files-move-picker"
          label={text.title(name)}
          loop
          shouldFilter={false}
          vimBindings={false}
        >
          <Cmdk.Input
            ref={input}
            className="files-move-input"
            placeholder={text.filter}
            value={query}
            onValueChange={setQuery}
          />
          <Cmdk.List className="files-move-list">
            <Cmdk.Empty className="files-move-empty">{text.empty}</Cmdk.Empty>
            {groups.notes.map(option)}
            {groups.rest.length === 0 ? null : (
              <Cmdk.Group heading={notesStrings.files.heading.all} className="files-move-group">
                {groups.rest.map(option)}
              </Cmdk.Group>
            )}
          </Cmdk.List>
        </Cmdk>
      </DialogContent>
    </Dialog>
  )
}
