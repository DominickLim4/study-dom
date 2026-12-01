import { Command as Cmdk } from 'cmdk'
import { Folder, House } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { Dialog, DialogContent } from '@/ui'
import { foldText } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import type { FileActions } from './actions'
import { useTreeData } from './tree-data'
import { allFolders, displayName, isWithin, parentPath, type TreeKind } from './tree-model'

const text = notesStrings.files.move

interface Target {
  path: VaultPath
  kind: TreeKind
}

/**
 * "Mover para…": a folder picker for whatever asked to move (the tree's menu, the palette).
 * Typing filters the folders; arrows and Enter choose; the vault root is always offered.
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

  const folders = useMemo(() => {
    if (data.kind !== 'ready' || target === null) return []
    const options = [
      { path: '', label: notesStrings.files.root },
      ...allFolders(data.root).map((node) => ({ path: node.path, label: node.path })),
    ]
    const folded = foldText(query.trim())
    return options.filter(
      (option) =>
        !(target.kind === 'dir' && isWithin(option.path, target.path) && option.path !== '') &&
        (folded === '' || foldText(option.label).includes(folded)),
    )
  }, [data, query, target])

  const name = target === null ? '' : displayName(target.path, target.kind)
  const here = target === null ? null : parentPath(target.path)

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
            {folders.map((folder) => (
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
                {folder.path === '' ? <House aria-hidden="true" /> : <Folder aria-hidden="true" />}
                <span className="files-move-label">{folder.label}</span>
                {folder.path === here ? <span className="files-move-here">{text.here}</span> : null}
              </Cmdk.Item>
            ))}
          </Cmdk.List>
        </Cmdk>
      </DialogContent>
    </Dialog>
  )
}
