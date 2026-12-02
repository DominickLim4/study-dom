import {
  CalendarDays,
  Check,
  ChevronRight,
  ChevronsDownUp,
  CircleAlert,
  Columns2,
  Ellipsis,
  ExternalLink,
  File,
  FileImage,
  FilePlus2,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  PenTool,
  Pencil,
  Shapes,
  Trash2,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useVaultIndex } from '@/session'
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  IconButton,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '@/ui'
import { notesStrings } from '@/features/notes/strings'
import type { FileActions } from './actions'
import { NameField } from './NameField'
import { editableName } from './names'
import { useExpandedFolders, useTreeData } from './tree-data'
import { isTypeAheadKey, treeKeyAction } from './tree-keys'
import {
  NOTES_DIR,
  isWithin,
  parentPath,
  placeIn,
  revealFolders,
  typeAhead,
  viewRoot,
  viewTree,
  visibleRows,
  type TreeKind,
  type TreeNode,
  type TreeRow,
  type TreeView,
} from './tree-model'
import './files.css'

const text = notesStrings.files
const DRAG_TYPE = 'application/x-study-dom-entry'
const TYPE_AHEAD_MS = 600
const OPEN_ON_HOVER_MS = 700
/** Where a note made from the tree goes when no folder is chosen: the app's notes folder. */
export const DEFAULT_NOTE_DIR = NOTES_DIR
const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i
const DRAWING = /\.excalidraw$/i

export interface FileTreeProps {
  vaultId: string
  local: LocalStore
  actions: FileActions
  /** The note or file the screen shows: its row is marked and revealed. */
  current: VaultPath | null
  /**
   * Shows a note or a file; `background` only adds the note's tab, and `beside` shows it next to
   * what is on screen.
   */
  onOpen: (
    path: VaultPath,
    kind: TreeKind,
    options: { background: boolean; beside?: boolean },
  ) => void
  /** ⌘ instead of Ctrl. */
  apple: boolean
  /** Formats a shortcut for this platform ('Mod+K' to ⌘K or Ctrl+K). */
  formatShortcut: (shortcut: string) => string
  /** 'sheet' in the phone menu: taller rows, and choosing something closes the menu. */
  variant?: 'sidebar' | 'sheet'
  /** Called after a note or file was opened from the tree. */
  onNavigate?: () => void
  /**
   * Creates a drawing in a folder (null: wherever the app keeps new drawings) and opens it;
   * without it the tree offers no drawing.
   */
  onCreateDrawing?: (dir: VaultPath | null) => void
  /** What the tree shows, remembered on the device; null until it is read. */
  view: TreeView | null
  onViewChange: (view: TreeView) => void
  /** Shows the notes' trash; offered in the tree's options. */
  onOpenTrash?: () => void
}

type Editing =
  | { mode: 'rename'; path: VaultPath; kind: TreeKind }
  | { mode: 'create'; parent: VaultPath; kind: 'note' | 'dir' }

type Drag = { path: VaultPath; kind: TreeKind } | null

function rowId(path: VaultPath): string {
  return `files-row-${encodeURIComponent(path)}`
}

function NodeIcon({ node, expanded }: { node: TreeNode; expanded: boolean }) {
  if (node.fixed === 'daily') return <CalendarDays className="files-icon" aria-hidden="true" />
  if (node.fixed === 'drawings') return <Shapes className="files-icon" aria-hidden="true" />
  if (node.kind === 'dir') {
    return expanded ? (
      <FolderOpen className="files-icon" aria-hidden="true" />
    ) : (
      <Folder className="files-icon" aria-hidden="true" />
    )
  }
  if (node.kind === 'note') return <FileText className="files-icon" aria-hidden="true" />
  if (DRAWING.test(node.path)) return <PenTool className="files-icon" aria-hidden="true" />
  return IMAGE.test(node.path) ? (
    <FileImage className="files-icon" aria-hidden="true" />
  ) : (
    <File className="files-icon" aria-hidden="true" />
  )
}

/**
 * The folder a new note or folder goes in when created from a row (or dropped on it); without a
 * row, the top of what the view shows.
 */
function folderFor(node: TreeNode | null, view: TreeView): VaultPath {
  if (node === null) return viewRoot(view) === '' ? DEFAULT_NOTE_DIR : viewRoot(view)
  return placeIn(view, node.kind === 'dir' ? node.path : parentPath(node.path))
}

interface RowViewProps {
  row: TreeRow
  focused: boolean
  selected: boolean
  dropTarget: boolean
  dragging: boolean
  renaming: boolean
  actions: FileActions
  register: (path: VaultPath, element: HTMLElement | null) => void
  onEndEdit: (focus: VaultPath | null) => void
}

const RowView = memo(function RowView({
  row,
  focused,
  selected,
  dropTarget,
  dragging,
  renaming,
  actions,
  register,
  onEndEdit,
}: RowViewProps) {
  const { node, level, expanded } = row
  return (
    <div
      ref={(element) => {
        register(node.path, element)
      }}
      id={rowId(node.path)}
      role="treeitem"
      className="files-row"
      data-path={node.path}
      data-kind={node.kind}
      data-current={selected || undefined}
      data-drop-target={dropTarget || undefined}
      data-dragging={dragging || undefined}
      aria-level={level}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-expanded={node.kind === 'dir' ? expanded : undefined}
      aria-selected={selected}
      tabIndex={focused ? 0 : -1}
      title={node.path}
      draggable={!renaming && node.fixed === undefined}
      style={{ '--files-level': level - 1 } as CSSProperties}
    >
      {node.kind === 'dir' ? (
        <ChevronRight
          className="files-chevron"
          data-open={expanded || undefined}
          aria-hidden="true"
        />
      ) : (
        <span className="files-chevron-space" aria-hidden="true" />
      )}
      <NodeIcon node={node} expanded={expanded} />
      {renaming ? (
        <NameField
          kind={node.kind}
          initial={editableName(node.kind, node.path.slice(node.path.lastIndexOf('/') + 1))}
          label={text.renameLabel(node.name)}
          onCommit={async (typed) => {
            const outcome = await actions.rename(node.path, node.kind, typed)
            if (!outcome.ok) return false
            onEndEdit(outcome.to)
            return true
          }}
          onCancel={() => {
            onEndEdit(node.path)
          }}
        />
      ) : (
        <span className="files-name">{node.name}</span>
      )}
      {node.kind === 'dir' && expanded && node.children.length === 0 ? (
        <span className="files-meta">{text.emptyFolder}</span>
      ) : null}
      {node.issue === undefined ? null : (
        <span className="files-issue" title={text.issue[node.issue.code]}>
          <CircleAlert aria-hidden="true" />
          <span className="ui-visually-hidden">{text.issue[node.issue.code]}</span>
        </span>
      )}
    </div>
  )
})

/**
 * The vault's files in the sidebar: an ARIA tree with one tab stop. Notes open on Enter or click;
 * folders open with the arrows; names are typed in place (F2, new note, new folder); rows move by
 * dragging onto a folder or with "Mover para…"; Delete sends to the trash with Desfazer.
 */
export function FileTree({
  vaultId,
  local,
  actions,
  current,
  onOpen,
  apple,
  formatShortcut,
  variant = 'sidebar',
  onNavigate,
  onCreateDrawing,
  view: chosenView,
  onViewChange,
  onOpenTrash,
}: FileTreeProps) {
  const data = useTreeData()
  const view: TreeView = chosenView ?? 'notes'
  const top = viewRoot(view)
  const index = useVaultIndex()
  const { expanded, set: setExpanded } = useExpandedFolders(local, vaultId)
  const [focusPath, setFocusPath] = useState<VaultPath | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [drag, setDrag] = useState<Drag>(null)
  const [dropAt, setDropAt] = useState<VaultPath | null>(null)
  const [menuFor, setMenuFor] = useState<TreeNode | null>(null)
  const [rebuilding, setRebuilding] = useState(false)
  const elements = useRef(new Map<VaultPath, HTMLElement>())
  const treeElement = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<VaultPath | null>(null)
  const typed = useRef({ text: '', at: 0 })
  const hoverTimer = useRef<{ path: VaultPath; timer: ReturnType<typeof setTimeout> } | null>(null)
  /** What a menu item asked for, run once the menu has closed and let go of the focus. */
  const afterMenu = useRef<(() => void) | null>(null)
  const optionsAfter = useRef<(() => void) | null>(null)
  /** The options menu's choice runs once it has closed (the name field then takes the focus). */
  const onOptionsClosed = (event: Event) => {
    const run = optionsAfter.current
    optionsAfter.current = null
    if (run === null) return
    event.preventDefault()
    run()
  }

  const vaultRoot = data.kind === 'ready' && chosenView !== null ? data.root : null
  const root = useMemo(
    () => (vaultRoot === null ? null : viewTree(vaultRoot, view)),
    [vaultRoot, view],
  )
  const rows = useMemo(() => (root === null ? [] : visibleRows(root, expanded)), [root, expanded])
  const indexOf = useMemo(() => {
    const map = new Map<VaultPath, number>()
    rows.forEach((row, at) => map.set(row.node.path, at))
    return map
  }, [rows])

  const focusedIndex = (() => {
    const at = focusPath === null ? undefined : indexOf.get(focusPath)
    if (at !== undefined) return at
    const shown = current === null ? undefined : indexOf.get(current)
    return shown ?? (rows.length > 0 ? 0 : -1)
  })()
  const focusedRow = rows[focusedIndex] ?? null

  const register = useCallback((path: VaultPath, element: HTMLElement | null) => {
    if (element === null) elements.current.delete(path)
    else elements.current.set(path, element)
  }, [])

  const focusRow = useCallback((path: VaultPath) => {
    setFocusPath(path)
    pendingFocus.current = path
  }, [])

  const endEdit = useCallback(
    (path: VaultPath | null) => {
      setEditing(null)
      if (path !== null) focusRow(path)
    },
    [focusRow],
  )

  // Focus follows the roving tab stop once its row is rendered.
  useLayoutEffect(() => {
    const path = pendingFocus.current
    if (path === null) return
    const element = elements.current.get(path)
    if (element === undefined) return
    pendingFocus.current = null
    element.focus({ preventScroll: true })
    element.scrollIntoView({ block: 'nearest' })
  })

  // The note on screen is revealed: its folders open and its row scrolls into view (unless the
  // view leaves it out: a lesson, a problem's statement).
  useEffect(() => {
    if (current === null) return
    const ancestors = revealFolders(view, current)
    setExpanded((open) =>
      ancestors.every((path) => open.has(path)) ? open : new Set([...open, ...ancestors]),
    )
  }, [current, setExpanded, view])

  useEffect(() => {
    if (current === null) return
    const frame = requestAnimationFrame(() => {
      elements.current.get(current)?.scrollIntoView({ block: 'nearest' })
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [current, rows])

  // A new note or folder asked for elsewhere (the palette) is named here, in the sidebar's tree.
  useEffect(
    () =>
      actions.onRequest((request) => {
        if (request.type === 'reveal') {
          if (variant !== 'sidebar') return
          setExpanded((open) => new Set([...open, ...revealFolders(view, request.path)]))
          focusRow(request.path)
          return
        }
        if (request.type !== 'create' || variant !== 'sidebar') return
        // Asked for without a folder, or for one the view leaves out: the top of what it shows.
        const parent =
          request.parent === undefined
            ? folderFor(null, view)
            : view === 'notes'
              ? placeIn(view, request.parent)
              : request.parent
        const opening = [...revealFolders(view, parent), ...(parent === top ? [] : [parent])]
        if (opening.length > 0) setExpanded((open) => new Set([...open, ...opening]))
        setEditing({ mode: 'create', parent, kind: request.kind })
      }),
    [actions, focusRow, setExpanded, top, variant, view],
  )

  const toggle = (path: VaultPath, open: boolean) => {
    setExpanded((current) => {
      if (current.has(path) === open) return current
      // Closing a folder keeps what was open inside it, for when it opens again.
      const next = new Set(current)
      if (open) next.add(path)
      else next.delete(path)
      return next
    })
  }

  const open = (node: TreeNode, background: boolean) => {
    onOpen(node.path, node.kind, { background })
    if (!background) onNavigate?.()
  }

  const startCreate = (kind: 'note' | 'dir', from: TreeNode | null) => {
    const parent =
      from === null ? (kind === 'note' ? folderFor(null, view) : top) : folderFor(from, view)
    if (parent !== top) toggle(parent, true)
    setEditing({ mode: 'create', parent, kind })
  }

  const remove = (node: TreeNode) => {
    if (node.fixed !== undefined) return
    const at = indexOf.get(node.path) ?? -1
    const neighbour = rows.slice(at + 1).find((row) => !isWithin(row.node.path, node.path))
    const before = rows[at - 1]
    void actions.trash(node.path, node.kind).then((outcome) => {
      if (!outcome.ok) return
      const next = neighbour?.node.path ?? before?.node.path ?? null
      if (next !== null && treeElement.current?.contains(document.activeElement) === true) {
        focusRow(next)
      }
    })
  }

  const openMenuAt = (path: VaultPath) => {
    const element = elements.current.get(path)
    if (element === undefined) return
    const box = element.getBoundingClientRect()
    element.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: box.left + Math.min(48, box.width / 2),
        clientY: box.bottom - 4,
      }),
    )
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (editing !== null || event.target === event.currentTarget) return
    const key = {
      key: event.key,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      modKey: apple ? event.metaKey : event.ctrlKey,
    }
    const action = treeKeyAction(key, rows, focusedIndex)
    if (action === null) {
      if (!isTypeAheadKey(key)) return
      const now = Date.now()
      const buffer = now - typed.current.at > TYPE_AHEAD_MS ? key.key : typed.current.text + key.key
      typed.current = { text: buffer, at: now }
      const found = typeAhead(rows, focusedIndex, buffer)
      const row = rows[found]
      if (row !== undefined) {
        event.preventDefault()
        focusRow(row.node.path)
      }
      return
    }
    event.preventDefault()
    event.stopPropagation()
    switch (action.type) {
      case 'focus': {
        const row = rows[action.index]
        if (row !== undefined) focusRow(row.node.path)
        break
      }
      case 'expand':
        toggle(action.path, true)
        break
      case 'collapse':
        toggle(action.path, false)
        break
      case 'expand-all':
        setExpanded((open) => new Set([...open, ...action.paths]))
        break
      case 'open': {
        const row = rows[focusedIndex]
        if (row !== undefined) open(row.node, action.background)
        break
      }
      case 'rename':
        if (focusedRow !== null && focusedRow.node.fixed === undefined) {
          setEditing({ mode: 'rename', path: focusedRow.node.path, kind: focusedRow.node.kind })
        }
        break
      case 'delete':
        if (focusedRow !== null) remove(focusedRow.node)
        break
      case 'menu':
        openMenuAt(action.path)
        break
    }
  }

  const rowFromEvent = (event: { target: EventTarget }): TreeNode | null => {
    const element = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')
    const path = element?.dataset['path']
    if (path === undefined) return null
    return rows[indexOf.get(path) ?? -1]?.node ?? null
  }

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const node = rowFromEvent(event)
    if (node === null || editing?.mode === 'rename') return
    setFocusPath(node.path)
    if (node.kind === 'dir') toggle(node.path, !expanded.has(node.path))
    else open(node, event.metaKey || event.ctrlKey)
  }

  // ---- dragging -----------------------------------------------------------------------------

  const canDrop = (target: VaultPath): boolean => {
    if (drag === null) return false
    if (drag.kind === 'dir' && isWithin(target, drag.path)) return false
    return parentPath(drag.path) !== target
  }

  const clearHover = () => {
    if (hoverTimer.current !== null) clearTimeout(hoverTimer.current.timer)
    hoverTimer.current = null
  }

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (drag === null || !event.dataTransfer.types.includes(DRAG_TYPE)) return
    const node = rowFromEvent(event)
    const target = node === null ? top : folderFor(node, view)
    if (!canDrop(target)) {
      setDropAt(null)
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropAt(target)
    // Hovering over a closed folder opens it, to reach the folders inside.
    if (node?.kind === 'dir' && !expanded.has(node.path)) {
      if (hoverTimer.current?.path !== node.path) {
        clearHover()
        const path = node.path
        hoverTimer.current = {
          path,
          timer: setTimeout(() => {
            toggle(path, true)
          }, OPEN_ON_HOVER_MS),
        }
      }
    } else clearHover()
  }

  const endDrag = () => {
    clearHover()
    setDrag(null)
    setDropAt(null)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (drag === null) return
    event.preventDefault()
    const node = rowFromEvent(event)
    const target = node === null ? top : folderFor(node, view)
    const moving = drag
    endDrag()
    if (!canDrop(target)) return
    void actions.move(moving.path, moving.kind, target).then((outcome) => {
      if (outcome.ok) focusRow(outcome.to)
    })
  }

  // ---- rendering ----------------------------------------------------------------------------

  const rebuildButton = (
    <Button
      size="sm"
      busy={rebuilding}
      onClick={() => {
        if (index === null) return
        setRebuilding(true)
        index
          .rebuild()
          .catch(() => undefined)
          .finally(() => {
            setRebuilding(false)
          })
      }}
    >
      {text.rebuild}
    </Button>
  )
  const failure = (detail: string | undefined) => (
    <div className="files-status" data-tone="negative" role="alert">
      <p>
        <CircleAlert aria-hidden="true" />
        <span>{text.indexFailed}</span>
      </p>
      {detail === undefined || detail === '' ? null : (
        <p className="files-status-detail">{text.indexFailedDetail(detail)}</p>
      )}
      {rebuildButton}
    </div>
  )
  const status = data.kind === 'ready' ? data.status : null
  const statusLine =
    status === null ? null : status.phase === 'error' ? (
      failure(status.error)
    ) : status.phase === 'scanning' || status.phase === 'idle' ? (
      <div className="files-status" role="status">
        <p>{text.scanning(status.indexed, status.total)}</p>
        <span className="files-progress" aria-hidden="true">
          <span
            style={{
              transform: `scaleX(${String(status.total === 0 ? 0 : status.indexed / status.total)})`,
            }}
          />
        </span>
      </div>
    ) : null

  const creatingAt = editing?.mode === 'create' ? editing : null
  const parentRow = creatingAt === null ? undefined : rows[indexOf.get(creatingAt.parent) ?? -1]
  /** How far the name field is indented: one step deeper than its folder's row. */
  const createLevel = parentRow?.level ?? 0
  const createRow =
    creatingAt === null ? null : (
      <div
        className="files-row"
        data-editing
        role="none"
        style={
          {
            '--files-level': createLevel,
          } as CSSProperties
        }
      >
        <span className="files-chevron-space" aria-hidden="true" />
        {creatingAt.kind === 'dir' ? (
          <Folder className="files-icon" aria-hidden="true" />
        ) : (
          <FileText className="files-icon" aria-hidden="true" />
        )}
        <NameField
          kind={creatingAt.kind}
          initial=""
          creating
          label={creatingAt.kind === 'dir' ? text.newFolderName : text.newNoteName}
          onCommit={async (typedName) => {
            const outcome =
              creatingAt.kind === 'dir'
                ? await actions.createFolder(creatingAt.parent, typedName)
                : await actions.createNote(creatingAt.parent, typedName)
            if (!outcome.ok) return false
            setEditing(null)
            if (creatingAt.kind === 'dir') focusRow(outcome.path)
            return true
          }}
          onCancel={() => {
            setEditing(null)
            const back = parentRow === undefined ? focusedRow?.node.path : creatingAt.parent
            if (back !== undefined && treeElement.current !== null) focusRow(back)
          }}
        />
      </div>
    )
  const createAfter = creatingAt === null ? null : (indexOf.get(creatingAt.parent) ?? -1)

  let body
  if (data.kind === 'loading' || chosenView === null) {
    body = (
      <div className="files-placeholder" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    )
  } else if (data.kind === 'failed') {
    body = failure(data.detail)
  } else {
    const showEmpty = rows.length === 0 && creatingAt === null
    body = (
      <ContextMenu
        onOpenChange={(openMenu) => {
          if (openMenu) afterMenu.current = null
        }}
      >
        <ContextMenuTrigger asChild>
          <div
            ref={treeElement}
            className="files-body"
            data-drop-target={dropAt === top || undefined}
            onContextMenu={(event) => {
              const node = rowFromEvent(event)
              setMenuFor(node)
              if (node !== null) setFocusPath(node.path)
            }}
            onDragOver={onDragOver}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropAt(null)
            }}
            onDrop={onDrop}
          >
            {showEmpty ? (
              <div className="files-empty">
                <p>{view === 'notes' ? text.emptyNotes : text.emptyVault}</p>
                <Button
                  size="sm"
                  icon={<FilePlus2 aria-hidden="true" />}
                  onClick={() => {
                    startCreate('note', null)
                  }}
                >
                  {text.emptyVaultAction}
                </Button>
              </div>
            ) : (
              <div
                role="tree"
                aria-label={text.treeLabel[view]}
                className="files-tree"
                onKeyDown={onKeyDown}
                onClick={onClick}
                onFocus={(event) => {
                  const node = rowFromEvent(event)
                  if (node !== null && node.path !== focusPath) setFocusPath(node.path)
                }}
                onDragStart={(event) => {
                  const node = rowFromEvent(event)
                  if (node === null) return
                  event.dataTransfer.setData(DRAG_TYPE, node.path)
                  event.dataTransfer.setData('text/plain', node.path)
                  event.dataTransfer.effectAllowed = 'move'
                  setDrag({ path: node.path, kind: node.kind })
                }}
                onDragEnd={endDrag}
              >
                {createAfter === -1 ? createRow : null}
                {rows.map((row, at) => (
                  <RowFragment
                    key={row.node.path}
                    after={at === createAfter ? createRow : null}
                    row={row}
                    focused={at === focusedIndex}
                    selected={row.node.path === current}
                    dropTarget={dropAt !== null && dropAt !== top && row.node.path === dropAt}
                    dragging={drag !== null && isWithin(row.node.path, drag.path)}
                    renaming={editing?.mode === 'rename' && editing.path === row.node.path}
                    actions={actions}
                    register={register}
                    onEndEdit={endEdit}
                  />
                ))}
              </div>
            )}
            {drag === null ? null : (
              <p className="files-drag-hint" aria-hidden="true">
                {text.drag.hint}
              </p>
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent
          label={text.menu.label(menuFor?.name ?? text.root)}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const run = afterMenu.current
            afterMenu.current = null
            const back = menuFor?.path ?? focusedRow?.node.path
            if (back !== undefined) elements.current.get(back)?.focus({ preventScroll: true })
            run?.()
          }}
        >
          <TreeMenu
            node={menuFor}
            apple={apple}
            formatShortcut={formatShortcut}
            onOpen={(background) => {
              const node = menuFor
              if (node !== null)
                afterMenu.current = () => {
                  open(node, background)
                }
            }}
            onOpenBeside={() => {
              const node = menuFor
              if (node !== null)
                afterMenu.current = () => {
                  onOpen(node.path, node.kind, { background: false, beside: true })
                  onNavigate?.()
                }
            }}
            onCreate={(kind) => {
              const node = menuFor
              afterMenu.current = () => {
                startCreate(kind, node)
              }
            }}
            {...(onCreateDrawing === undefined
              ? {}
              : {
                  onCreateDrawing: () => {
                    const node = menuFor
                    afterMenu.current = () => {
                      onCreateDrawing(node === null ? null : folderFor(node, view))
                      onNavigate?.()
                    }
                  },
                })}
            onRename={() => {
              const node = menuFor
              if (node === null) return
              afterMenu.current = () => {
                setEditing({ mode: 'rename', path: node.path, kind: node.kind })
              }
            }}
            onMove={() => {
              const node = menuFor
              if (node === null) return
              afterMenu.current = () => {
                actions.request({ type: 'move', path: node.path, kind: node.kind })
              }
            }}
            onDelete={() => {
              const node = menuFor
              if (node !== null)
                afterMenu.current = () => {
                  remove(node)
                }
            }}
          />
        </ContextMenuContent>
      </ContextMenu>
    )
  }

  return (
    <section className="files" data-variant={variant} aria-labelledby={`files-heading-${variant}`}>
      <header className="files-head">
        <h2 id={`files-heading-${variant}`} className="files-heading">
          {text.heading[view]}
        </h2>
        <Menu>
          <MenuTrigger asChild>
            <IconButton
              label={text.options(text.heading[view])}
              icon={<Ellipsis />}
              ground="frame"
            />
          </MenuTrigger>
          <MenuContent align="end" onCloseAutoFocus={onOptionsClosed}>
            <MenuItem
              icon={<FolderPlus aria-hidden="true" />}
              onSelect={() => {
                optionsAfter.current = () => {
                  startCreate('dir', null)
                }
              }}
            >
              {text.newFolder}
            </MenuItem>
            <MenuItem
              icon={<ChevronsDownUp aria-hidden="true" />}
              disabled={expanded.size === 0}
              onSelect={() => {
                setExpanded(() => new Set())
              }}
            >
              {text.collapseAll}
            </MenuItem>
            {onOpenTrash === undefined ? null : (
              <MenuItem
                icon={<Trash2 aria-hidden="true" />}
                onSelect={() => {
                  onOpenTrash()
                  onNavigate?.()
                }}
              >
                {text.openTrash}
              </MenuItem>
            )}
            <MenuSeparator />
            <ViewChoice view={view} onChange={onViewChange} />
          </MenuContent>
        </Menu>
      </header>
      {statusLine}
      <div className="files-scroll">{body}</div>
    </section>
  )
}

function RowFragment(props: RowViewProps & { after: ReactNode }) {
  const { after, ...rest } = props
  return (
    <>
      <RowView {...rest} />
      {after}
    </>
  )
}

function TreeMenu({
  node,
  apple,
  formatShortcut,
  onOpen,
  onOpenBeside,
  onCreate,
  onCreateDrawing,
  onRename,
  onMove,
  onDelete,
}: {
  node: TreeNode | null
  apple: boolean
  formatShortcut: (shortcut: string) => string
  onOpen: (background: boolean) => void
  onOpenBeside: () => void
  onCreate: (kind: 'note' | 'dir') => void
  onCreateDrawing?: () => void
  onRename: () => void
  onMove: () => void
  onDelete: () => void
}) {
  const menu = text.menu
  const creating = (
    <>
      <ContextMenuItem
        icon={<FilePlus2 aria-hidden="true" />}
        onSelect={() => {
          onCreate('note')
        }}
      >
        {menu.newNote}
      </ContextMenuItem>
      <ContextMenuItem
        icon={<FolderPlus aria-hidden="true" />}
        onSelect={() => {
          onCreate('dir')
        }}
      >
        {menu.newFolder}
      </ContextMenuItem>
      {onCreateDrawing === undefined ? null : (
        <ContextMenuItem icon={<PenTool aria-hidden="true" />} onSelect={onCreateDrawing}>
          {menu.newDrawing}
        </ContextMenuItem>
      )}
    </>
  )
  // The app's own folders stay where it expects them: only what can be made inside them.
  if (node === null || node.fixed !== undefined) return creating
  return (
    <>
      {node.kind === 'dir' ? (
        creating
      ) : (
        <>
          <ContextMenuItem
            icon={<FileText aria-hidden="true" />}
            shortcut="Enter"
            onSelect={() => {
              onOpen(false)
            }}
          >
            {menu.open}
          </ContextMenuItem>
          {node.kind === 'note' ? (
            <ContextMenuItem
              icon={<ExternalLink aria-hidden="true" />}
              shortcut={formatShortcut('Mod+Enter')}
              onSelect={() => {
                onOpen(true)
              }}
            >
              {menu.openBackground}
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem icon={<Columns2 aria-hidden="true" />} onSelect={onOpenBeside}>
            {menu.openBeside}
          </ContextMenuItem>
        </>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem icon={<Pencil aria-hidden="true" />} shortcut="F2" onSelect={onRename}>
        {menu.rename}
      </ContextMenuItem>
      <ContextMenuItem icon={<FolderInput aria-hidden="true" />} onSelect={onMove}>
        {menu.move}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Trash2 aria-hidden="true" />}
        tone="danger"
        shortcut={apple ? '⌘⌫' : 'Delete'}
        onSelect={onDelete}
      >
        {menu.delete}
      </ContextMenuItem>
    </>
  )
}

/**
 * The choice between the person's notes and every file, as radio items of the tree's options menu
 * (composed here: the menu primitive has no radio item yet).
 */
function ViewChoice({ view, onChange }: { view: TreeView; onChange: (view: TreeView) => void }) {
  const choices = [
    { value: 'notes', label: text.view.notes, hint: text.view.notesHint },
    { value: 'all', label: text.view.all, hint: text.view.allHint },
  ] as const
  return (
    <DropdownMenu.RadioGroup
      value={view}
      onValueChange={(value) => {
        if (value === 'notes' || value === 'all') onChange(value)
      }}
    >
      <DropdownMenu.Label className="ui-menu-group-label">{text.view.label}</DropdownMenu.Label>
      {choices.map((choice) => (
        <DropdownMenu.RadioItem
          key={choice.value}
          value={choice.value}
          className="ui-menu-item files-view-item"
        >
          <span className="files-view-check" aria-hidden="true">
            <DropdownMenu.ItemIndicator>
              <Check />
            </DropdownMenu.ItemIndicator>
          </span>
          <span className="ui-menu-label files-view-label">
            {choice.label}
            <span className="files-view-hint">{choice.hint}</span>
          </span>
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  )
}
