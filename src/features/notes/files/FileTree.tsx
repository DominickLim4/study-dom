import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  CalendarDays,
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
  FolderInput,
  FolderPlus,
  ListFilter,
  PaintBucket,
  PenTool,
  Pencil,
  Pin,
  PinOff,
  Rows3,
  Shapes,
  SeparatorHorizontal,
  Trash2,
} from 'lucide-react'
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useId,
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
import { useNotesTreeLayout } from '@/session/personal'
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  IconButton,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@/ui'
import { NOTES_TREE_LIMITS, isNotesTreeError, type NoteMarker, type NotesTreeLayout } from '@/vault'
import { notesStrings } from '@/features/notes/strings'
import type { FileActions } from './actions'
import { endAppDrag, startAppDrag } from './app-drag'
import { FolderGlyph } from './FolderGlyph'
import { ImportanceShape, MarkerSign } from './MarkerSign'
import { NameField } from './NameField'
import { editableName } from './names'
import {
  arrangeNotesTree,
  dropFolder,
  importantOnly,
  isGroupPath,
  isTopFolder,
  openFolders,
  placeOfFolder,
  shiftFolder,
  type FolderPlace,
} from './tree-arrange'
import { useExpandedFolders, useTreeData } from './tree-data'
import { isTypeAheadKey, treeKeyAction } from './tree-keys'
import {
  NOTES_DIR,
  claimedByHand,
  closedByHand,
  isHiddenIn,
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

const FolderLookDialog = lazy(() =>
  import('./FolderLookDialog').then((module) => ({ default: module.FolderLookDialog })),
)

const text = notesStrings.files
export const DRAG_TYPE = 'application/x-study-dom-entry'
/** The kind of what is dragged ('note', 'file', 'dir'), next to its path. */
export const DRAG_KIND_TYPE = 'application/x-study-dom-kind'
const TYPE_AHEAD_MS = 600
const OPEN_ON_HOVER_MS = 700
/** Where a note made from the tree goes when no folder is chosen: the app's notes folder. */
export const DEFAULT_NOTE_DIR = NOTES_DIR
const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i
const DRAWING = /\.excalidraw$/i
const TREE_VIEWS: readonly TreeView[] = ['notes', 'all']
const EMPTY_LAYOUT: NotesTreeLayout = { sections: [], loose: [] }
const NONE: ReadonlySet<VaultPath> = new Set()
/** The share of a top-level folder's row, at its top and bottom, that drops before or after it. */
const EDGE = 0.3
const NO_LEVEL = 'none'
const LEVEL_CHOICES = ['alta', 'media', 'baixa', NO_LEVEL] as const
type LevelChoice = (typeof LEVEL_CHOICES)[number]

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
  /** Says what happened to a separator (made, renamed, removed) or why it could not be. */
  onAnnounce?: (message: string, tone: 'positive' | 'negative') => void
}

type Editing =
  | { mode: 'rename'; path: VaultPath; kind: TreeKind }
  | { mode: 'create'; parent: VaultPath; kind: 'note' | 'dir' }
  | { mode: 'section'; id: string | null; name: string; place?: VaultPath }

type Drag = { path: VaultPath; kind: TreeKind } | null

/** Where a dragged top-level folder would go: before or after a row, or into a separator. */
type DropLine = { key: string; where: 'before' | 'after' | 'into' } | null

function rowId(key: string): string {
  return `files-row-${encodeURIComponent(key)}`
}

function NodeIcon({ node, expanded }: { node: TreeNode; expanded: boolean }) {
  if (node.fixed === 'daily') return <CalendarDays className="files-icon" aria-hidden="true" />
  if (node.fixed === 'drawings') return <Shapes className="files-icon" aria-hidden="true" />
  if (node.fixed === 'readings') return <BookMarked className="files-icon" aria-hidden="true" />
  if (node.group?.type === 'pinned') return <Pin className="files-icon" aria-hidden="true" />
  if (node.kind === 'dir') {
    return <FolderGlyph appearance={node.appearance} open={expanded} className="files-icon" />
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
 * row, the top of what the view shows. A separator or "Fixadas" stands for the top.
 */
function folderFor(node: TreeNode | null, view: TreeView): VaultPath {
  if (node === null || node.group !== undefined) {
    return viewRoot(view) === '' ? DEFAULT_NOTE_DIR : viewRoot(view)
  }
  return placeIn(view, node.kind === 'dir' ? node.path : parentPath(node.path))
}

function sectionError(error: unknown): string {
  return isNotesTreeError(error) ? text.sections.errors[error.code] : text.sections.errors.failed
}

interface RowViewProps {
  row: TreeRow
  focused: boolean
  selected: boolean
  dropTarget: boolean
  dropLine: 'before' | 'after' | 'into' | null
  dragging: boolean
  renaming: boolean
  actions: FileActions
  register: (key: string, element: HTMLElement | null) => void
  onEndEdit: (focus: VaultPath | null) => void
  /** The id of the hint on reordering, for the folders that can be reordered; null in no view. */
  hintId: string | null
}

const RowView = memo(function RowView({
  row,
  focused,
  selected,
  dropTarget,
  dropLine,
  dragging,
  renaming,
  actions,
  register,
  onEndEdit,
  hintId,
}: RowViewProps) {
  const { node, level, expanded, key, indent } = row
  const id = rowId(key)
  const section = node.group?.type === 'section'
  const pinnedGroup = node.group?.type === 'pinned'
  const countId = `${id}-count`
  const showCount = node.kind === 'dir' && !pinnedGroup && node.notes > 0
  const reorderable =
    hintId !== null &&
    (section || (node.kind === 'dir' && node.group === undefined && isTopFolder(node.path)))
  const describedBy =
    [showCount ? countId : null, reorderable ? hintId : null]
      .filter((part) => part !== null)
      .join(' ') || undefined
  return (
    <div
      ref={(element) => {
        register(key, element)
      }}
      id={id}
      role="treeitem"
      className="files-row"
      data-path={node.path}
      data-key={key}
      data-kind={node.kind}
      data-group={node.group?.type}
      data-current={selected || undefined}
      data-drop-target={dropTarget || undefined}
      data-drop-line={dropLine ?? undefined}
      data-dragging={dragging || undefined}
      aria-level={level}
      aria-setsize={row.setSize}
      aria-posinset={row.posInSet}
      aria-expanded={node.kind === 'dir' ? expanded : undefined}
      aria-selected={selected}
      aria-describedby={describedBy}
      tabIndex={focused ? 0 : -1}
      title={node.group === undefined ? node.path : undefined}
      draggable={!renaming && node.fixed === undefined && node.group === undefined}
      style={{ '--files-level': indent } as CSSProperties}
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
      {section ? null : <NodeIcon node={node} expanded={expanded} />}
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
        <span className="files-name">
          {node.name}
          {section ? (
            <span className="ui-visually-hidden">{`, ${text.sections.sectionKind}`}</span>
          ) : null}
        </span>
      )}
      {node.kind === 'note' ? <MarkerSign marker={node.marker} pin={node.alias !== true} /> : null}
      {node.alias === true ? (
        <span className="files-meta files-origin">
          {parentPath(node.path).split('/').at(-1) ?? ''}
        </span>
      ) : null}
      {section ? <span className="files-rule" aria-hidden="true" /> : null}
      {node.kind === 'dir' && !section && expanded && node.children.length === 0 ? (
        <span className="files-meta">{text.emptyFolder}</span>
      ) : null}
      {section && expanded && node.children.length === 0 ? (
        <span className="files-meta">{text.sections.emptyHint}</span>
      ) : null}
      {showCount ? (
        <>
          <span className="files-count" aria-hidden="true">
            {node.notes.toLocaleString('pt-BR')}
          </span>
          <span id={countId} hidden>
            {text.count(node.notes)}
          </span>
        </>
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

/** The folders opened to show `note`, the note on screen when they were. */
interface Reveal {
  note: VaultPath | null
  view: TreeView
  folders: ReadonlySet<VaultPath>
}

function sameSet(a: ReadonlySet<VaultPath>, b: ReadonlySet<VaultPath>): boolean {
  return a.size === b.size && [...a].every((path) => b.has(path))
}

/**
 * The vault's files in the sidebar: an ARIA tree with one tab stop. Notes open on Enter or click;
 * folders open with the arrows; names are typed in place (F2, new note, new folder); rows move by
 * dragging onto a folder or with "Mover para…"; Delete sends to the trash with Desfazer. In the
 * notes view the first level is arranged by the person: pinned notes first, then named separators
 * holding folders in a manual order (dragged, or Alt+arrows).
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
  onAnnounce,
}: FileTreeProps) {
  const data = useTreeData()
  const view: TreeView = chosenView ?? 'notes'
  const top = viewRoot(view)
  const index = useVaultIndex()
  const tree = useNotesTreeLayout()
  const layout = tree.state.status === 'ready' ? tree.state.value : EMPTY_LAYOUT
  const { expanded, set: setExpanded } = useExpandedFolders(local, vaultId)
  const { expanded: collapsed, set: setCollapsed } = useExpandedFolders(
    local,
    vaultId,
    'notes-tree-collapsed',
  )
  /**
   * The folders open only to reveal the note on screen (unless the view leaves it out: a lesson, a
   * problem's statement): shown open, never kept on the device, and closed again when another
   * note is revealed (see claimedByHand for when they become kept).
   */
  const [reveal, setReveal] = useState<Reveal>({ note: null, view, folders: NONE })
  if (current !== null && (reveal.note !== current || reveal.view !== view)) {
    // Another note on screen: its folders replace the ones revealed for the note before.
    const next = new Set(revealFolders(view, current))
    setReveal({
      note: current,
      view,
      folders: sameSet(reveal.folders, next) ? reveal.folders : next,
    })
  }
  const revealed = reveal.folders
  const setRevealed = useCallback(
    (update: (now: ReadonlySet<VaultPath>) => ReadonlySet<VaultPath>) => {
      setReveal((now) => {
        const folders = update(now.folders)
        return folders === now.folders ? now : { ...now, folders }
      })
    },
    [],
  )
  const open = useMemo(
    () => (revealed.size === 0 ? expanded : new Set<VaultPath>([...expanded, ...revealed])),
    [expanded, revealed],
  )
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [drag, setDrag] = useState<Drag>(null)
  const [dropAt, setDropAt] = useState<VaultPath | null>(null)
  const [dropLine, setDropLine] = useState<DropLine>(null)
  const [menuFor, setMenuFor] = useState<TreeNode | null>(null)
  const [dressing, setDressing] = useState<TreeNode | null>(null)
  const [important, setImportant] = useState(false)
  const treeId = useId()
  const reorderHintId = `${treeId}-reorder`
  const [rebuilding, setRebuilding] = useState(false)
  const elements = useRef(new Map<string, HTMLElement>())
  const treeElement = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<string | null>(null)
  /** Asking for focus always renders, so the effect below runs even when the tab stop stays. */
  const [, setFocusAsked] = useState(0)
  /** The row that has the focus; kept when the focus is lost to nothing (see the effect below). */
  const holding = useRef<string | null>(null)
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
  const announce = useCallback(
    (message: string, tone: 'positive' | 'negative') => {
      onAnnounce?.(message, tone)
    },
    [onAnnounce],
  )

  const vaultRoot = data.kind === 'ready' && chosenView !== null ? data.root : null
  const viewed = useMemo(
    () => (vaultRoot === null ? null : viewTree(vaultRoot, view)),
    [vaultRoot, view],
  )
  const arranged = useMemo(
    () =>
      viewed === null || view !== 'notes'
        ? viewed
        : arrangeNotesTree(viewed, layout, { pinned: text.sections.pinned }),
    [viewed, view, layout],
  )
  const root = useMemo(
    () => (arranged !== null && important ? importantOnly(arranged) : arranged),
    [arranged, important],
  )
  const rows = useMemo(() => {
    if (root === null) return []
    return important ? visibleRows(root, openFolders(root)) : visibleRows(root, open, collapsed)
  }, [root, open, collapsed, important])
  const indexOf = useMemo(() => {
    const map = new Map<string, number>()
    rows.forEach((row, at) => map.set(row.key, at))
    return map
  }, [rows])
  /** The rows in blocks: a key press re-renders the one or two blocks it touches, not every row. */
  const blocks = useMemo(() => {
    const list: TreeRow[][] = []
    for (let at = 0; at < rows.length; at += ROW_BLOCK) list.push(rows.slice(at, at + ROW_BLOCK))
    return list
  }, [rows])

  const focusedIndex = (() => {
    const at = focusKey === null ? undefined : indexOf.get(focusKey)
    if (at !== undefined) return at
    const shown = current === null ? undefined : indexOf.get(current)
    return shown ?? (rows.length > 0 ? 0 : -1)
  })()
  const focusedRow = rows[focusedIndex] ?? null

  const register = useCallback((key: string, element: HTMLElement | null) => {
    if (element === null) elements.current.delete(key)
    else elements.current.set(key, element)
  }, [])

  const focusRow = useCallback((key: string) => {
    setFocusKey(key)
    pendingFocus.current = key
    setFocusAsked((asked) => asked + 1)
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
    const key = pendingFocus.current
    if (key !== null) {
      const element = elements.current.get(key)
      if (element === undefined) return
      pendingFocus.current = null
      element.focus({ preventScroll: true })
      element.scrollIntoView({ block: 'nearest' })
      return
    }
    // A row the tree moved (a folder reordered, put in a separator) can drop the focus to the
    // page on the way: it goes back to that row, so the keyboard keeps its place.
    const held = holding.current
    if (held === null) return
    const active = document.activeElement
    if (active !== null && active !== document.body) return
    const element = elements.current.get(held)
    if (element === undefined) holding.current = null
    else element.focus({ preventScroll: true })
  })

  // The note on screen scrolls into view once its folders are open (above).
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
          const opening = revealFolders(view, request.path)
          if (request.open === true && !isHiddenIn(view, request.path)) opening.push(request.path)
          setExpanded((now) => new Set([...now, ...opening]))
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
        if (opening.length > 0) setExpanded((now) => new Set([...now, ...opening]))
        setEditing({ mode: 'create', parent, kind: request.kind })
      }),
    [actions, focusRow, setExpanded, top, variant, view],
  )

  const toggle = (path: VaultPath, opening: boolean) => {
    // A separator or "Fixadas" is open unless remembered as closed.
    if (isGroupPath(path)) {
      setCollapsed((now) => {
        if (now.has(path) !== opening) return now
        const next = new Set(now)
        if (opening) next.delete(path)
        else next.add(path)
        return next
      })
      return
    }
    if (opening) {
      // The person's now, with the folders above it that were open only for a reveal.
      const claimed = claimedByHand(revealed, path)
      setExpanded((now) =>
        claimed.every((folder) => now.has(folder)) ? now : new Set([...now, ...claimed]),
      )
      setRevealed((now) => {
        const left = [...now].filter((folder) => !claimed.includes(folder))
        return left.length === now.size ? now : new Set(left)
      })
      return
    }
    // Closing a folder keeps what the person opened inside it, for when it opens again; what was
    // open inside only for a reveal closes with it.
    setRevealed((now) => closedByHand(now, path))
    setExpanded((now) => {
      if (!now.has(path)) return now
      const next = new Set(now)
      next.delete(path)
      return next
    })
  }

  const openNode = (node: TreeNode, background: boolean) => {
    onOpen(node.path, node.kind, { background })
    if (!background) onNavigate?.()
  }

  const startCreate = (kind: 'note' | 'dir', from: TreeNode | null) => {
    const parent =
      from === null ? (kind === 'note' ? folderFor(null, view) : top) : folderFor(from, view)
    if (parent !== top) toggle(parent, true)
    setEditing({ mode: 'create', parent, kind })
  }

  // ---- separators and the order of the first level -------------------------------------------

  const writeOrder = (place: FolderPlace | null, focus?: string) => {
    if (place === null) return
    tree.orderFolders(place.section, place.folders).then(
      () => {
        if (focus !== undefined) focusRow(focus)
      },
      (error: unknown) => {
        announce(sectionError(error), 'negative')
      },
    )
  }

  const reorder = (node: TreeNode, delta: -1 | 1) => {
    if (arranged === null || view !== 'notes') return
    if (node.group?.type === 'section') {
      const ids = layout.sections.map((section) => section.id)
      const at = ids.indexOf(node.group.id)
      const to = at + delta
      if (at === -1 || to < 0 || to >= ids.length) return
      const [moved] = ids.splice(at, 1)
      if (moved === undefined) return
      ids.splice(to, 0, moved)
      tree.orderSections(ids).then(
        () => {
          focusRow(node.path)
        },
        (error: unknown) => {
          announce(sectionError(error), 'negative')
        },
      )
      return
    }
    if (node.kind !== 'dir' || !isTopFolder(node.path)) return
    writeOrder(shiftFolder(arranged, node.path, delta), node.path)
  }

  const putInSection = (folder: VaultPath, section: string | null) => {
    tree.placeFolder(folder, section).then(
      () => {
        focusRow(folder)
      },
      (error: unknown) => {
        announce(sectionError(error), 'negative')
      },
    )
  }

  const removeSection = (node: TreeNode) => {
    if (node.group?.type !== 'section') return
    const name = node.name
    tree.removeSection(node.group.id).then(
      () => {
        announce(text.sections.removed(name), 'positive')
      },
      (error: unknown) => {
        announce(sectionError(error), 'negative')
      },
    )
  }

  const commitSection = async (typedName: string): Promise<boolean> => {
    if (editing?.mode !== 'section') return true
    try {
      if (editing.id === null) {
        const added = await tree.addSection(typedName)
        if (editing.place !== undefined) await tree.placeFolder(editing.place, added.id)
        setEditing(null)
        focusRow(editing.place ?? `:section:${added.id}`)
      } else {
        await tree.renameSection(editing.id, typedName)
        setEditing(null)
        focusRow(`:section:${editing.id}`)
      }
      return true
    } catch (error) {
      announce(sectionError(error), 'negative')
      return false
    }
  }

  const validateSection = (value: string): string | null => {
    const clean = value.replace(/\s+/gu, ' ').trim()
    if (clean === '' || Array.from(clean).length > NOTES_TREE_LIMITS.nameLength) {
      return text.sections.errors.invalid
    }
    const key = clean.toLocaleLowerCase('pt-BR')
    const taken = layout.sections.some(
      (section) =>
        section.name.toLocaleLowerCase('pt-BR') === key &&
        (editing?.mode !== 'section' || section.id !== editing.id),
    )
    return taken ? text.sections.errors.duplicate : null
  }

  // ---- markers ---------------------------------------------------------------------------------

  const mark = (node: TreeNode, marker: NoteMarker) => {
    void actions.mark(node.path, marker)
  }

  const remove = (node: TreeNode) => {
    if (node.group?.type === 'section') {
      removeSection(node)
      return
    }
    // A note shown again under "Fixadas" is only a shortcut: its menu offers no "Apagar" either.
    if (node.fixed !== undefined || node.group !== undefined || node.alias === true) return
    const at = indexOf.get(node.path) ?? -1
    const neighbour = rows
      .slice(at + 1)
      .find((row) => row.node.alias !== true && !isWithin(row.node.path, node.path))
    const before = rows[at - 1]
    void actions.trash(node.path, node.kind).then((outcome) => {
      if (!outcome.ok) return
      const next = neighbour?.key ?? before?.key ?? null
      if (next !== null && treeElement.current?.contains(document.activeElement) === true) {
        focusRow(next)
      }
    })
  }

  const openMenuAt = (key: string) => {
    const element = elements.current.get(key)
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
      const now = typedAt()
      const buffer = now - typed.current.at > TYPE_AHEAD_MS ? key.key : typed.current.text + key.key
      typed.current = { text: buffer, at: now }
      const found = typeAhead(rows, focusedIndex, buffer)
      const row = rows[found]
      if (row !== undefined) {
        event.preventDefault()
        focusRow(row.key)
      }
      return
    }
    event.preventDefault()
    event.stopPropagation()
    switch (action.type) {
      case 'focus': {
        const row = rows[action.index]
        if (row !== undefined) focusRow(row.key)
        break
      }
      case 'expand':
        toggle(action.path, true)
        break
      case 'collapse':
        toggle(action.path, false)
        break
      case 'expand-all':
        for (const path of action.paths) toggle(path, true)
        break
      case 'open': {
        const row = rows[focusedIndex]
        if (row !== undefined) openNode(row.node, action.background)
        break
      }
      case 'rename':
        // A note shown again under "Fixadas" is renamed at its own row (as in its menu).
        if (focusedRow === null || focusedRow.node.alias === true) break
        if (focusedRow.node.group?.type === 'section') {
          setEditing({ mode: 'section', id: focusedRow.node.group.id, name: focusedRow.node.name })
        } else if (focusedRow.node.fixed === undefined && focusedRow.node.group === undefined) {
          setEditing({ mode: 'rename', path: focusedRow.node.path, kind: focusedRow.node.kind })
        }
        break
      case 'delete':
        if (focusedRow !== null) remove(focusedRow.node)
        break
      case 'menu':
        if (focusedRow !== null) openMenuAt(focusedRow.key)
        break
      case 'reorder':
        if (focusedRow !== null) reorder(focusedRow.node, action.delta)
        break
    }
  }

  const rowFromEvent = (event: { target: EventTarget }): TreeRow | null => {
    const element = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')
    const key = element?.dataset['key']
    if (key === undefined) return null
    return rows[indexOf.get(key) ?? -1] ?? null
  }

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const row = rowFromEvent(event)
    if (row === null || editing?.mode === 'rename') return
    const { node } = row
    setFocusKey(row.key)
    if (node.kind === 'dir') toggle(node.path, !row.expanded)
    else openNode(node, event.metaKey || event.ctrlKey)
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

  /** Where a top-level folder dragged over `row` would be put in the order, if anywhere. */
  const orderDrop = (row: TreeRow | null, clientY: number): DropLine => {
    if (drag?.kind !== 'dir' || view !== 'notes' || row === null) return null
    if (!isTopFolder(drag.path) || important) return null
    const { node } = row
    if (node.group?.type === 'section') return { key: row.key, where: 'into' }
    if (node.kind !== 'dir' || !isTopFolder(node.path) || node.path === drag.path) return null
    const element = elements.current.get(row.key)
    if (element === undefined) return null
    const box = element.getBoundingClientRect()
    const at = (clientY - box.top) / Math.max(1, box.height)
    if (at < EDGE) return { key: row.key, where: 'before' }
    if (at > 1 - EDGE) return { key: row.key, where: 'after' }
    return null
  }

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (drag === null || !event.dataTransfer.types.includes(DRAG_TYPE)) return
    const row = rowFromEvent(event)
    const line = orderDrop(row, event.clientY)
    if (line !== null) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      setDropAt(null)
      setDropLine((now) => (now?.key === line.key && now.where === line.where ? now : line))
      clearHover()
      return
    }
    setDropLine(null)
    const node = row?.node ?? null
    if (node?.group !== undefined) {
      setDropAt(null)
      return
    }
    const target = node === null ? top : folderFor(node, view)
    if (!canDrop(target)) {
      setDropAt(null)
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropAt(target)
    // Hovering over a closed folder opens it, to reach the folders inside.
    if (node?.kind === 'dir' && row !== null && !row.expanded) {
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
    endAppDrag()
    clearHover()
    setDrag(null)
    setDropAt(null)
    setDropLine(null)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (drag === null) return
    event.preventDefault()
    const row = rowFromEvent(event)
    const line = orderDrop(row, event.clientY)
    const moving = drag
    endDrag()
    if (line !== null && row !== null && arranged !== null) {
      writeOrder(
        dropFolder(
          arranged,
          moving.path,
          row.node.path,
          line.where === 'before' ? 'before' : 'after',
        ),
        moving.path,
      )
      return
    }
    const node = row?.node ?? null
    if (node?.group !== undefined) return
    const target = node === null ? top : folderFor(node, view)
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
  const statusLine = status?.phase === 'error' ? failure(status.error) : null
  const reading = status !== null && (status.phase === 'scanning' || status.phase === 'idle')
  // While the vault is read: a word beside the heading and a hairline of progress under it, in the
  // room the heading row already has. The tree below keeps its height, so nothing under it moves
  // when the reading ends.
  const readingStatus = reading ? (
    <p className="files-status files-reading" role="status">
      <span aria-hidden="true">{text.reading}</span>
      <span className="ui-visually-hidden">{text.scanning(status.indexed, status.total)}</span>
      <span className="files-progress" aria-hidden="true">
        <span
          style={{
            transform: `scaleX(${String(status.total === 0 ? 0 : status.indexed / status.total)})`,
          }}
        />
      </span>
    </p>
  ) : null
  const filterLine = important ? (
    <div className="files-filter" role="status">
      <ListFilter aria-hidden="true" />
      <span>{rows.length === 0 ? text.filter.nothing : text.filter.showing}</span>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setImportant(false)
        }}
      >
        {text.filter.showAll}
      </Button>
    </div>
  ) : null

  const creatingAt = editing?.mode === 'create' ? editing : null
  const parentRow = creatingAt === null ? undefined : rows[indexOf.get(creatingAt.parent) ?? -1]
  /** How far the name field is indented: one step deeper than its folder's row. */
  const createLevel = parentRow === undefined ? 0 : parentRow.indent + 1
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
          <FolderGlyph appearance={undefined} className="files-icon" />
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
            const back = parentRow === undefined ? focusedRow?.key : creatingAt.parent
            if (back !== undefined && treeElement.current !== null) focusRow(back)
          }}
        />
      </div>
    )
  const createAfter = creatingAt === null ? null : (indexOf.get(creatingAt.parent) ?? -1)

  const sectionEdit = editing?.mode === 'section' ? editing : null
  const sectionField =
    sectionEdit === null ? null : (
      <div className="files-row" data-editing data-group="section" role="none">
        <span className="files-chevron-space" aria-hidden="true" />
        <NameField
          kind="dir"
          initial={sectionEdit.name}
          creating={sectionEdit.id === null}
          label={
            sectionEdit.id === null
              ? text.sections.newSectionName
              : text.sections.renameLabel(sectionEdit.name)
          }
          validate={validateSection}
          onCommit={commitSection}
          onCancel={() => {
            setEditing(null)
            const back =
              sectionEdit.id === null
                ? (sectionEdit.place ?? focusedRow?.key)
                : `:section:${sectionEdit.id}`
            if (back !== undefined) focusRow(back)
          }}
        />
      </div>
    )
  const renamingSection =
    sectionEdit !== null && sectionEdit.id !== null ? `:section:${sectionEdit.id}` : null

  const placeholder = (
    <div className="files-placeholder" aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  )
  let body
  if (data.kind === 'loading' || chosenView === null) {
    body = placeholder
  } else if (data.kind === 'failed') {
    body = failure(data.detail)
  } else {
    const nothing = rows.length === 0 && creatingAt === null && !important
    const showEmpty = nothing && !reading
    // Nothing listed yet, still reading: the empty state is not said before it is known, but its
    // room is kept, hidden under the placeholder, so the tree does not change height when it shows.
    const waiting = nothing && reading
    const emptyState = (
      <div className="files-empty" {...(waiting ? { 'aria-hidden': true, inert: true } : {})}>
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
    )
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
              const row = rowFromEvent(event)
              setMenuFor(row?.node ?? null)
              if (row !== null) setFocusKey(row.key)
            }}
            // Entering a row (or any element in it) answers like moving over it: WebKit fires only
            // dragenter when the pointer reaches another element, and takes the drop there only
            // if that event was cancelled.
            onDragEnter={onDragOver}
            onDragOver={onDragOver}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setDropAt(null)
                setDropLine(null)
              }
            }}
            onDrop={onDrop}
          >
            {waiting ? (
              <div className="files-waiting">
                {emptyState}
                {placeholder}
              </div>
            ) : showEmpty ? (
              emptyState
            ) : (
              <div
                role="tree"
                aria-label={text.treeLabel[view]}
                className="files-tree"
                onKeyDown={onKeyDown}
                onClick={onClick}
                onFocus={(event) => {
                  const row = rowFromEvent(event)
                  // Focus that lands on a row wins over a programmatic focus still waiting for
                  // a render (one asked for the row that already held the tab stop renders
                  // nothing, and would otherwise pull the focus back on the next render).
                  if (row !== null && pendingFocus.current !== row.key) pendingFocus.current = null
                  if (row !== null && row.key !== focusKey) setFocusKey(row.key)
                  holding.current = row?.key ?? null
                }}
                onBlur={(event) => {
                  const key = rowFromEvent(event)?.key ?? null
                  holding.current = null
                  // Lost to nothing: a click on no control, or the row moved by the tree. The
                  // row is kept for the commit under way only (moved rows are put back by the
                  // effect in that same commit; a click leaves the focus where it went).
                  if (event.relatedTarget !== null || key === null) return
                  holding.current = key
                  queueMicrotask(() => {
                    const back = elements.current.get(key) === document.activeElement
                    if (!back && holding.current === key) holding.current = null
                  })
                }}
                onDragStart={(event) => {
                  const row = rowFromEvent(event)
                  if (row === null || row.node.group !== undefined) return
                  const { node } = row
                  event.dataTransfer.setData(DRAG_TYPE, node.path)
                  event.dataTransfer.setData(DRAG_KIND_TYPE, node.kind)
                  event.dataTransfer.setData('text/plain', node.path)
                  event.dataTransfer.effectAllowed = 'move'
                  startAppDrag(node.path)
                  setDrag({ path: node.path, kind: node.kind })
                }}
                onDragEnd={endDrag}
              >
                {createAfter === -1 ? createRow : null}
                {blocks.map((block, at) => {
                  const start = at * ROW_BLOCK
                  const holds = (index: number | null) =>
                    index !== null && index >= start && index < start + block.length
                  return (
                    <RowBlock
                      key={block[0]?.key ?? at}
                      rows={block}
                      start={start}
                      focusedIndex={holds(focusedIndex) ? focusedIndex : -1}
                      current={current}
                      createAfter={holds(createAfter) ? createAfter : null}
                      createRow={holds(createAfter) ? createRow : null}
                      renamingSection={renamingSection}
                      sectionField={
                        renamingSection !== null && block.some((row) => row.key === renamingSection)
                          ? sectionField
                          : null
                      }
                      dropAt={dropAt !== null && dropAt !== top ? dropAt : null}
                      dropLine={dropLine}
                      drag={drag}
                      renaming={editing?.mode === 'rename' ? editing.path : null}
                      actions={actions}
                      register={register}
                      onEndEdit={endEdit}
                      hintId={view === 'notes' && !important ? reorderHintId : null}
                    />
                  )
                })}
                {sectionEdit !== null && sectionEdit.id === null ? sectionField : null}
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
            const back = focusedRow?.key
            if (back !== undefined) elements.current.get(back)?.focus({ preventScroll: true })
            run?.()
          }}
        >
          <TreeMenu
            node={menuFor}
            view={view}
            layout={layout}
            place={
              menuFor !== null && arranged !== null && view === 'notes' && menuFor.kind === 'dir'
                ? placeOfFolder(arranged, menuFor.path)
                : null
            }
            apple={apple}
            formatShortcut={formatShortcut}
            after={(run) => {
              afterMenu.current = run
            }}
            onOpen={(node, background) => {
              openNode(node, background)
            }}
            onOpenBeside={(node) => {
              onOpen(node.path, node.kind, { background: false, beside: true })
              onNavigate?.()
            }}
            onCreate={(kind, node) => {
              startCreate(kind, node)
            }}
            {...(onCreateDrawing === undefined
              ? {}
              : {
                  onCreateDrawing: (node: TreeNode | null) => {
                    onCreateDrawing(node === null ? null : folderFor(node, view))
                    onNavigate?.()
                  },
                })}
            onRename={(node) => {
              if (node.group?.type === 'section') {
                setEditing({ mode: 'section', id: node.group.id, name: node.name })
              } else setEditing({ mode: 'rename', path: node.path, kind: node.kind })
            }}
            onMove={(node) => {
              actions.request({ type: 'move', path: node.path, kind: node.kind })
            }}
            onDelete={remove}
            onMark={mark}
            onDress={(node) => {
              setDressing(node)
            }}
            onReorder={reorder}
            onPlace={(node, section) => {
              putInSection(node.path, section)
            }}
            onNewSection={(node) => {
              setEditing({
                mode: 'section',
                id: null,
                name: '',
                ...(node === null ? {} : { place: node.path }),
              })
            }}
          />
        </ContextMenuContent>
      </ContextMenu>
    )
  }

  return (
    <section
      className="files"
      data-variant={variant}
      data-tour="notes-tree"
      aria-labelledby={`files-heading-${variant}`}
    >
      <header className="files-head">
        <h2 id={`files-heading-${variant}`} className="files-heading">
          {text.heading[view]}
        </h2>
        {readingStatus}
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
            {view === 'notes' ? (
              <MenuItem
                icon={<SeparatorHorizontal aria-hidden="true" />}
                onSelect={() => {
                  optionsAfter.current = () => {
                    setImportant(false)
                    setEditing({ mode: 'section', id: null, name: '' })
                  }
                }}
              >
                {text.sections.newSection}
              </MenuItem>
            ) : null}
            <MenuItem
              icon={<ListFilter aria-hidden="true" />}
              onSelect={() => {
                setImportant((now) => !now)
              }}
            >
              {important ? text.filter.showAll : text.filter.important}
            </MenuItem>
            <MenuItem
              icon={<ChevronsDownUp aria-hidden="true" />}
              disabled={open.size === 0}
              onSelect={() => {
                setRevealed(() => NONE)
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
      {filterLine}
      <span id={reorderHintId} hidden>
        {text.sections.reorderHint}
      </span>
      <div className="files-scroll">{body}</div>
      {dressing === null ? null : (
        <Suspense fallback={null}>
          <FolderLookDialog
            name={dressing.name}
            appearance={dressing.appearance}
            onClose={() => {
              const path = dressing.path
              setDressing(null)
              focusRow(path)
            }}
            onSave={(patch) => actions.dress(dressing.path, patch)}
          />
        </Suspense>
      )}
    </section>
  )
}

/** The time of a typed key, for type-ahead (read in the key handler, never while rendering). */
function typedAt(): number {
  return Date.now()
}

/** Rows rendered together; see `blocks`. */
const ROW_BLOCK = 64

interface RowBlockProps {
  rows: readonly TreeRow[]
  /** The index of the first row in the whole list. */
  start: number
  /** The focused row's index when it is in this block, -1 otherwise. */
  focusedIndex: number
  current: VaultPath | null
  /** The row after which the name field of a new entry shows, when it is in this block. */
  createAfter: number | null
  createRow: ReactNode
  renamingSection: string | null
  sectionField: ReactNode
  dropAt: VaultPath | null
  dropLine: DropLine
  drag: Drag
  /** The path being renamed in place, if any. */
  renaming: VaultPath | null
  actions: FileActions
  register: (key: string, element: HTMLElement | null) => void
  onEndEdit: (focus: VaultPath | null) => void
  hintId: string | null
}

const RowBlock = memo(function RowBlock({
  rows,
  start,
  focusedIndex,
  current,
  createAfter,
  createRow,
  renamingSection,
  sectionField,
  dropAt,
  dropLine,
  drag,
  renaming,
  actions,
  register,
  onEndEdit,
  hintId,
}: RowBlockProps) {
  return (
    <>
      {rows.map((row, offset) => {
        const at = start + offset
        return row.key === renamingSection ? (
          <RowFragment key={row.key} sectionField={sectionField} />
        ) : (
          <RowFragment
            key={row.key}
            after={at === createAfter ? createRow : null}
            row={row}
            focused={at === focusedIndex}
            selected={row.node.path === current}
            dropTarget={dropAt !== null && row.node.path === dropAt}
            dropLine={dropLine?.key === row.key ? dropLine.where : null}
            dragging={drag !== null && isWithin(row.node.path, drag.path)}
            renaming={renaming === row.node.path && row.node.alias !== true}
            actions={actions}
            register={register}
            onEndEdit={onEndEdit}
            hintId={hintId}
          />
        )
      })}
    </>
  )
})

function RowFragment(props: (RowViewProps & { after: ReactNode }) | { sectionField: ReactNode }) {
  if ('sectionField' in props) return <>{props.sectionField}</>
  const { after, ...rest } = props
  return (
    <>
      <RowView {...rest} />
      {after}
    </>
  )
}

interface TreeMenuProps {
  node: TreeNode | null
  view: TreeView
  layout: NotesTreeLayout
  /** The list a top-level folder is shown in (notes view), for the order and separator items. */
  place: FolderPlace | null
  apple: boolean
  formatShortcut: (shortcut: string) => string
  /** Runs `run` once the menu has closed and given the focus back. */
  after: (run: () => void) => void
  onOpen: (node: TreeNode, background: boolean) => void
  onOpenBeside: (node: TreeNode) => void
  onCreate: (kind: 'note' | 'dir', node: TreeNode | null) => void
  onCreateDrawing?: (node: TreeNode | null) => void
  onRename: (node: TreeNode) => void
  onMove: (node: TreeNode) => void
  onDelete: (node: TreeNode) => void
  onMark: (node: TreeNode, marker: NoteMarker) => void
  onDress: (node: TreeNode) => void
  onReorder: (node: TreeNode, delta: -1 | 1) => void
  onPlace: (node: TreeNode, section: string | null) => void
  onNewSection: (node: TreeNode | null) => void
}

function TreeMenu(props: TreeMenuProps) {
  const { node, view, layout, place, apple, formatShortcut, after } = props
  const menu = text.menu
  const later = (run: () => void) => () => {
    after(run)
  }
  const creating = (
    <>
      <ContextMenuItem
        icon={<FilePlus2 aria-hidden="true" />}
        onSelect={later(() => {
          props.onCreate('note', node)
        })}
      >
        {menu.newNote}
      </ContextMenuItem>
      <ContextMenuItem
        icon={<FolderPlus aria-hidden="true" />}
        onSelect={later(() => {
          props.onCreate('dir', node)
        })}
      >
        {menu.newFolder}
      </ContextMenuItem>
      {props.onCreateDrawing === undefined ? null : (
        <ContextMenuItem
          icon={<PenTool aria-hidden="true" />}
          onSelect={later(() => {
            props.onCreateDrawing?.(node)
          })}
        >
          {menu.newDrawing}
        </ContextMenuItem>
      )}
    </>
  )
  const orderItems = (target: TreeNode, canUp: boolean, canDown: boolean) => (
    <>
      <ContextMenuItem
        icon={<ArrowUp aria-hidden="true" />}
        shortcut={apple ? '⌥↑' : 'Alt+↑'}
        disabled={!canUp}
        onSelect={later(() => {
          props.onReorder(target, -1)
        })}
      >
        {text.sections.moveUp}
      </ContextMenuItem>
      <ContextMenuItem
        icon={<ArrowDown aria-hidden="true" />}
        shortcut={apple ? '⌥↓' : 'Alt+↓'}
        disabled={!canDown}
        onSelect={later(() => {
          props.onReorder(target, 1)
        })}
      >
        {text.sections.moveDown}
      </ContextMenuItem>
    </>
  )

  if (node === null) {
    return (
      <>
        {creating}
        {view === 'notes' ? (
          <ContextMenuItem
            icon={<SeparatorHorizontal aria-hidden="true" />}
            onSelect={later(() => {
              props.onNewSection(null)
            })}
          >
            {text.sections.newSection}
          </ContextMenuItem>
        ) : null}
      </>
    )
  }
  if (node.group?.type === 'section') {
    const ids = layout.sections.map((section) => section.id)
    const at = ids.indexOf(node.group.id)
    return (
      <>
        <ContextMenuItem
          icon={<Pencil aria-hidden="true" />}
          shortcut="F2"
          onSelect={later(() => {
            props.onRename(node)
          })}
        >
          {text.sections.renameSection}
        </ContextMenuItem>
        {orderItems(node, at > 0, at !== -1 && at < ids.length - 1)}
        <ContextMenuSeparator />
        <ContextMenuItem
          icon={<Trash2 aria-hidden="true" />}
          tone="danger"
          onSelect={later(() => {
            props.onDelete(node)
          })}
        >
          {text.sections.remove}
        </ContextMenuItem>
      </>
    )
  }
  if (node.group !== undefined) return creating
  // The app's own folders stay where it expects them: only what can be made inside them.
  if (node.fixed !== undefined) return creating
  const marker = node.marker ?? { importance: null, pinned: false }
  const placeAt = place === null ? -1 : place.folders.indexOf(node.path)
  return (
    <>
      {node.kind === 'dir' ? (
        <>
          {creating}
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<PaintBucket aria-hidden="true" />}
            onSelect={later(() => {
              props.onDress(node)
            })}
          >
            {text.look.menu}
          </ContextMenuItem>
          {place === null ? null : (
            <>
              <ContextMenuSub>
                <ContextMenuSubTrigger icon={<Rows3 aria-hidden="true" />}>
                  {text.sections.placeIn}
                </ContextMenuSubTrigger>
                <ContextMenuSubContent>
                  <ContextMenuRadioGroup
                    value={place.section ?? ''}
                    values={['', ...layout.sections.map((section) => section.id)]}
                    onValueChange={(id) => {
                      after(() => {
                        props.onPlace(node, id === '' ? null : id)
                      })
                    }}
                  >
                    <ContextMenuRadioItem value="">{text.sections.noSection}</ContextMenuRadioItem>
                    {layout.sections.map((section) => (
                      <ContextMenuRadioItem key={section.id} value={section.id}>
                        {section.name}
                      </ContextMenuRadioItem>
                    ))}
                  </ContextMenuRadioGroup>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    icon={<SeparatorHorizontal aria-hidden="true" />}
                    onSelect={later(() => {
                      props.onNewSection(node)
                    })}
                  >
                    {text.sections.newSection}
                  </ContextMenuItem>
                </ContextMenuSubContent>
              </ContextMenuSub>
              {orderItems(node, placeAt > 0, placeAt !== -1 && placeAt < place.folders.length - 1)}
            </>
          )}
        </>
      ) : (
        <>
          <ContextMenuItem
            icon={<FileText aria-hidden="true" />}
            shortcut="Enter"
            onSelect={later(() => {
              props.onOpen(node, false)
            })}
          >
            {menu.open}
          </ContextMenuItem>
          {node.kind === 'note' ? (
            <ContextMenuItem
              icon={<ExternalLink aria-hidden="true" />}
              shortcut={formatShortcut('Mod+Enter')}
              onSelect={later(() => {
                props.onOpen(node, true)
              })}
            >
              {menu.openBackground}
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem
            icon={<Columns2 aria-hidden="true" />}
            onSelect={later(() => {
              props.onOpenBeside(node)
            })}
          >
            {menu.openBeside}
          </ContextMenuItem>
          {node.kind === 'note' ? (
            <>
              <ContextMenuSeparator />
              <ContextMenuSub>
                <ContextMenuSubTrigger
                  icon={<ImportanceShape level={marker.importance ?? 'alta'} />}
                >
                  {text.marker.menu}
                </ContextMenuSubTrigger>
                <ContextMenuSubContent>
                  <ContextMenuRadioGroup<LevelChoice>
                    value={marker.importance ?? NO_LEVEL}
                    values={LEVEL_CHOICES}
                    onValueChange={(choice) => {
                      props.onMark(node, {
                        ...marker,
                        importance: choice === NO_LEVEL ? null : choice,
                      })
                    }}
                  >
                    {(['alta', 'media', 'baixa'] as const).map((level) => (
                      <ContextMenuRadioItem
                        key={level}
                        value={level}
                        icon={<ImportanceShape level={level} />}
                      >
                        {text.marker.choice[level]}
                      </ContextMenuRadioItem>
                    ))}
                    <ContextMenuRadioItem value={NO_LEVEL}>
                      {text.marker.choice.none}
                    </ContextMenuRadioItem>
                  </ContextMenuRadioGroup>
                </ContextMenuSubContent>
              </ContextMenuSub>
              <ContextMenuItem
                icon={marker.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
                onSelect={() => {
                  props.onMark(node, { ...marker, pinned: !marker.pinned })
                }}
              >
                {marker.pinned ? text.marker.unpin : text.marker.pin}
              </ContextMenuItem>
            </>
          ) : null}
        </>
      )}
      {node.alias === true ? null : (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<Pencil aria-hidden="true" />}
            shortcut="F2"
            onSelect={later(() => {
              props.onRename(node)
            })}
          >
            {menu.rename}
          </ContextMenuItem>
          <ContextMenuItem
            icon={<FolderInput aria-hidden="true" />}
            onSelect={later(() => {
              props.onMove(node)
            })}
          >
            {menu.move}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<Trash2 aria-hidden="true" />}
            tone="danger"
            shortcut={apple ? '⌘⌫' : 'Delete'}
            onSelect={later(() => {
              props.onDelete(node)
            })}
          >
            {menu.delete}
          </ContextMenuItem>
        </>
      )}
    </>
  )
}

/** The choice between the person's notes and every file, in the tree's options menu. */
function ViewChoice({ view, onChange }: { view: TreeView; onChange: (view: TreeView) => void }) {
  return (
    <MenuRadioGroup value={view} values={TREE_VIEWS} onValueChange={onChange}>
      <MenuLabel>{text.view.label}</MenuLabel>
      <MenuRadioItem value="notes" hint={text.view.notesHint}>
        {text.view.notes}
      </MenuRadioItem>
      <MenuRadioItem value="all" hint={text.view.allHint}>
        {text.view.all}
      </MenuRadioItem>
    </MenuRadioGroup>
  )
}
