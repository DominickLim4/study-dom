import type { VaultPath } from '@/platform/types'
import {
  ATTACHMENTS_DIR,
  COURSES_DIR,
  DRAWINGS_DIR,
  PROBLEMS_DIR,
  TRACKS_DIR,
  foldText,
  pathKey,
  type FolderAppearance,
  type NoteIssue,
  type NoteMarker,
  type TreeEntry,
} from '@/vault'
import { notesStrings } from '@/features/notes/strings'

// The file tree as the sidebar shows it: built from the index's listing, folders first, names in
// the order a person reads them (accents and case ignored, numbers by value), and flattened into
// the rows that are visible for a set of expanded folders.

export type TreeKind = 'dir' | 'note' | 'file'

/**
 * Folders the app writes to on its own (the daily notes, new drawings, the reading list), shown
 * by a name of theirs.
 */
export type FixedFolder = 'daily' | 'drawings' | 'readings'

export interface TreeNode {
  path: VaultPath
  /** What the row says: a note without '.md', anything else with its extension. */
  name: string
  kind: TreeKind
  size: number
  /** When the file last changed; 0 for a folder. */
  mtime: number
  children: TreeNode[]
  /** Notes under a folder, at any depth; 0 for a note or a file. */
  notes: number
  /** The latest change of a note under a folder, at any depth; 0 when it holds none. */
  latest: number
  /** Why the index could not read the note fully; only notes carry one. */
  issue?: NoteIssue
  /** A folder's chosen icon and colour (its `.folder.json`); absent for the default look. */
  appearance?: FolderAppearance
  /** A note's importance marker; absent when it has none. */
  marker?: NoteMarker
  /** In the notes view, a folder the app keeps in place: it is not renamed, moved or deleted there. */
  fixed?: FixedFolder
  /**
   * A row the arranged notes tree adds that is not a folder of the vault: a named separator, or
   * the "Fixadas" group at the top. Its path is not a vault path (it starts with ':').
   */
  group?: TreeGroup
  /**
   * A second showing of a note elsewhere in the tree (under "Fixadas"): its row is keyed by the
   * group's path and its own, so the note's row in its folder keeps its key.
   */
  alias?: true
}

export type TreeGroup = { type: 'section'; id: string } | { type: 'pinned' }

/**
 * What the sidebar's tree shows. 'notes', the default, is the person's own notes and drawings:
 * the inside of notes/ at the top, the daily notes and the drawings folder above them, and
 * anything else the person keeps outside the app's own areas. 'all' is every file of the vault.
 */
export type TreeView = 'notes' | 'all'

/** The folder of the person's notes: new notes go here, and the notes view starts inside it. */
export const NOTES_DIR = 'notes'
const DAILY_DIR = 'daily'

/**
 * The flashcards folder (DECKS_DIR), written out: importing it would bring the pack format's
 * module into the first load.
 */
const DECKS_DIR = 'flashcards'

/** The blog's folder (BLOG_DIR), written out for the same reason. */
const BLOG_DIR = 'blog'

/** The reading list's folder (READING_DIR), written out for the same reason. */
const READING_DIR = 'reading'

/** The bank of questions' folder (QUESTIONS_DIR), written out for the same reason. */
const QUESTIONS_DIR = 'questions'

/** Top-level folders the notes view leaves out: each has screens of its own (or its note). */
const OWN_AREAS = new Set(
  [COURSES_DIR, PROBLEMS_DIR, TRACKS_DIR, DECKS_DIR, BLOG_DIR, QUESTIONS_DIR, ATTACHMENTS_DIR].map(
    (dir) => pathKey(dir),
  ),
)

const FIXED: Readonly<Record<string, FixedFolder>> = {
  [pathKey(DAILY_DIR)]: 'daily',
  [pathKey(DRAWINGS_DIR)]: 'drawings',
  [pathKey(READING_DIR)]: 'readings',
}

const FIXED_ORDER: readonly FixedFolder[] = ['daily', 'drawings', 'readings']

const DRAWING_FILE = /\.excalidraw$/i

/** The folder that stands for the top of the tree in `view`: what is created or dropped there. */
export function viewRoot(view: TreeView): VaultPath {
  return view === 'notes' ? NOTES_DIR : ''
}

/** Whether `path` lives in an area the view leaves out (a course, a problem, a track, an image). */
export function isHiddenIn(view: TreeView, path: VaultPath): boolean {
  if (view === 'all') return false
  const top = path.split('/')[0] ?? ''
  return OWN_AREAS.has(pathKey(top))
}

/** The nodes as the notes view shows them: drawings by their name alone, without '.excalidraw'. */
function asNotesNode(node: TreeNode): TreeNode {
  if (node.kind === 'dir') return { ...node, children: node.children.map(asNotesNode) }
  if (node.kind === 'file' && DRAWING_FILE.test(node.name)) {
    return { ...node, name: node.name.replace(DRAWING_FILE, '') }
  }
  return node
}

/**
 * The tree `view` shows, from the whole vault's. In the notes view the inside of notes/ is the
 * top level, next to whatever the person keeps outside the app's areas (a note at the vault's root,
 * a folder of their own); the daily notes and the drawings folder come first, by their names; the
 * folders of courses, problems, tracks and attachments are left out. Paths stay what they are.
 */
export function viewTree(root: TreeNode, view: TreeView): TreeNode {
  if (view === 'all') return root
  const fixed: TreeNode[] = []
  const rest: TreeNode[] = []
  for (const child of root.children) {
    const key = pathKey(child.path)
    if (child.kind === 'dir' && key === pathKey(NOTES_DIR)) {
      rest.push(...child.children.map(asNotesNode))
      continue
    }
    if (child.kind === 'dir' && OWN_AREAS.has(key)) continue
    const kind = child.kind === 'dir' ? FIXED[key] : undefined
    if (kind !== undefined) {
      fixed.push({ ...asNotesNode(child), name: notesStrings.files.fixed[kind], fixed: kind })
      continue
    }
    rest.push(asNotesNode(child))
  }
  fixed.sort(
    (a, b) => FIXED_ORDER.indexOf(a.fixed ?? 'daily') - FIXED_ORDER.indexOf(b.fixed ?? 'daily'),
  )
  rest.sort(compareNodes)
  return emptyFolder('', '', [...fixed, ...rest])
}

/**
 * A folder's name as the notes view shows it: its top ('notes' and the vault's root, whose notes
 * it lists at the top level) is "Minhas notas", a folder inside notes/ loses the 'notes/', and the
 * daily notes and drawings folders go by their names ('daily/2026' is 'Diário/2026'). Null for a
 * folder the view leaves out (a course's, a problem's, a track's, the attachments).
 */
export function notesViewFolderName(folder: VaultPath): string | null {
  if (isHiddenIn('notes', folder)) return null
  const strings = notesStrings.files
  if (folder === '' || pathKey(folder) === pathKey(NOTES_DIR)) return strings.heading.notes
  const [top = '', ...rest] = folder.split('/')
  if (pathKey(top) === pathKey(NOTES_DIR)) return rest.join('/')
  const fixed = FIXED[pathKey(top)]
  return fixed === undefined ? folder : [strings.fixed[fixed], ...rest].join('/')
}

/**
 * The folder something created or dropped at `folder` goes to in `view`: the vault's root stands
 * for notes/ in the notes view, and an area the view leaves out is never chosen from it.
 */
export function placeIn(view: TreeView, folder: VaultPath): VaultPath {
  if (view === 'all') return folder
  return folder === '' || isHiddenIn(view, folder) ? NOTES_DIR : folder
}

/** The folders to open so the row of `path` shows in `view`; none when the view leaves it out. */
export function revealFolders(view: TreeView, path: VaultPath): VaultPath[] {
  if (isHiddenIn(view, path)) return []
  const ancestors = ancestorsOf(path)
  return view === 'notes'
    ? ancestors.filter((folder) => pathKey(folder) !== pathKey(NOTES_DIR))
    : ancestors
}

// The folders open only to reveal the note on screen are not the person's: they are not kept on
// the device, and they close when another note is revealed. A folder the person opens (or opens
// something inside of) is theirs, with the revealed folders above it.

/** The folders that become the person's when they open `path`: it, and the revealed ones above. */
export function claimedByHand(revealed: ReadonlySet<VaultPath>, path: VaultPath): VaultPath[] {
  return [...ancestorsOf(path).filter((folder) => revealed.has(folder)), path]
}

/** The revealed folders left when the person closes `path`: none in it or inside it. */
export function closedByHand(
  revealed: ReadonlySet<VaultPath>,
  path: VaultPath,
): ReadonlySet<VaultPath> {
  const left = [...revealed].filter((folder) => !isWithin(folder, path))
  return left.length === revealed.size ? revealed : new Set(left)
}

export interface TreeRow {
  /**
   * Unique among the rows: the node's path, or for a second showing of a note (under "Fixadas")
   * the group's path and the note's.
   */
  key: string
  node: TreeNode
  /** 1 for the vault's top level. */
  level: number
  /**
   * How many steps the row is drawn in: its depth, where the rows of a group (a separator,
   * "Fixadas") sit level with the group, which reads as a heading over them.
   */
  indent: number
  /** Index of the row of the folder holding it, or -1 at the top level. */
  parent: number
  posInSet: number
  setSize: number
  expanded: boolean
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

export function isNotePath(path: VaultPath): boolean {
  return /\.md$/i.test(path)
}

export function baseName(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function parentPath(path: VaultPath): VaultPath {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

/** The name a row shows: notes lose their '.md'. */
export function displayName(path: VaultPath, kind: TreeKind): string {
  const name = baseName(path)
  return kind === 'note' ? name.slice(0, -'.md'.length) : name
}

/** Folders first; then by name as read (accents, case and leading zeros ignored), then exactly. */
export function compareNodes(a: TreeNode, b: TreeNode): number {
  if ((a.kind === 'dir') !== (b.kind === 'dir')) return a.kind === 'dir' ? -1 : 1
  const byName = collator.compare(a.name, b.name)
  if (byName !== 0) return byName
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
}

/** True for `path` itself and everything under it. */
export function isWithin(path: VaultPath, scope: VaultPath): boolean {
  if (scope === '') return true
  const key = pathKey(path)
  const scopeKey = pathKey(scope)
  return key === scopeKey || key.startsWith(`${scopeKey}/`)
}

/** The folders above `path`, outermost first ('a/b/c.md' gives 'a', 'a/b'). */
export function ancestorsOf(path: VaultPath): VaultPath[] {
  const parts = path.split('/')
  return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'))
}

/**
 * The tree under a root node with path ''. Folders the listing leaves out but a file implies are
 * added, so nothing is ever orphaned; a folder whose only file is a placeholder is an empty folder.
 */
export function buildTree(
  entries: readonly TreeEntry[],
  issues: ReadonlyMap<VaultPath, NoteIssue> = new Map(),
  markers: ReadonlyMap<VaultPath, NoteMarker> = new Map(),
): TreeNode {
  const root = emptyFolder('', '')
  const dirs = new Map<VaultPath, TreeNode>([['', root]])
  const dirFor = (path: VaultPath): TreeNode => {
    const known = dirs.get(path)
    if (known !== undefined) return known
    const node = emptyFolder(path, baseName(path))
    dirs.set(path, node)
    dirFor(parentPath(path)).children.push(node)
    return node
  }
  for (const entry of entries) {
    if (entry.path === '') continue
    if (entry.kind === 'dir') {
      const node = dirFor(entry.path)
      if (entry.appearance !== undefined) node.appearance = { ...entry.appearance }
      continue
    }
    const kind: TreeKind = isNotePath(entry.path) ? 'note' : 'file'
    const issue = kind === 'note' ? issues.get(entry.path) : undefined
    const marker = kind === 'note' ? markers.get(entry.path) : undefined
    dirFor(parentPath(entry.path)).children.push({
      path: entry.path,
      name: displayName(entry.path, kind),
      kind,
      size: entry.size,
      mtime: entry.mtime,
      children: [],
      notes: 0,
      latest: 0,
      ...(issue === undefined ? {} : { issue }),
      ...(marker === undefined ? {} : { marker: { ...marker } }),
    })
  }
  for (const dir of dirs.values()) dir.children.sort(compareNodes)
  tally(root)
  return root
}

/** A folder node with nothing counted yet. */
export function emptyFolder(path: VaultPath, name: string, children: TreeNode[] = []): TreeNode {
  return { path, name, kind: 'dir', size: 0, mtime: 0, children, notes: 0, latest: 0 }
}

/** Sets each folder's note count and latest change from what is under it (iteratively: deep trees). */
function tally(root: TreeNode): void {
  const order: TreeNode[] = []
  const stack = [root]
  while (stack.length > 0) {
    const node = stack.pop()
    if (node?.kind !== 'dir') continue
    order.push(node)
    for (const child of node.children) if (child.kind === 'dir') stack.push(child)
  }
  for (let at = order.length - 1; at >= 0; at--) {
    const folder = order[at]
    if (folder === undefined) continue
    let notes = 0
    let latest = 0
    for (const child of folder.children) {
      if (child.kind === 'dir') {
        notes += child.notes
        latest = Math.max(latest, child.latest)
      } else if (child.kind === 'note') {
        notes++
        latest = Math.max(latest, child.mtime)
      }
    }
    folder.notes = notes
    folder.latest = latest
  }
}

const NOTHING: ReadonlySet<string> = new Set()

/**
 * The rows shown when the folders in `expanded` are open; ARIA level, position and parent. Groups
 * of the arranged tree (separators, "Fixadas") are open unless their path is in `collapsed`.
 */
export function visibleRows(
  root: TreeNode,
  expanded: ReadonlySet<VaultPath>,
  collapsed: ReadonlySet<string> = NOTHING,
): TreeRow[] {
  const rows: TreeRow[] = []
  const walk = (
    nodes: TreeNode[],
    level: number,
    parent: number,
    parentKey: string,
    indent: number,
  ) => {
    nodes.forEach((node, index) => {
      const open =
        node.kind === 'dir' &&
        (node.group === undefined ? expanded.has(node.path) : !collapsed.has(node.path))
      const key = node.alias === true ? `${parentKey}/${node.path}` : node.path
      rows.push({
        key,
        node,
        level,
        indent,
        parent,
        posInSet: index + 1,
        setSize: nodes.length,
        expanded: open,
      })
      if (open) {
        walk(
          node.children,
          level + 1,
          rows.length - 1,
          key,
          node.group === undefined ? indent + 1 : indent,
        )
      }
    })
  }
  walk(root.children, 1, -1, '', 0)
  return rows
}

/** Every folder of the tree, outermost first; for the folder picker. */
export function allFolders(root: TreeNode): TreeNode[] {
  const folders: TreeNode[] = []
  const walk = (node: TreeNode) => {
    for (const child of node.children) {
      if (child.kind !== 'dir') continue
      folders.push(child)
      walk(child)
    }
  }
  walk(root)
  return folders
}

export function findNode(root: TreeNode, path: VaultPath): TreeNode | null {
  if (path === '') return root
  let current = root
  for (const step of [...ancestorsOf(path), path]) {
    const key = pathKey(step)
    const child = current.children.find((candidate) => pathKey(candidate.path) === key)
    if (child === undefined) return null
    current = child
  }
  return current
}

/** Notes, drawings, other files and folders counted under a folder (not the folder itself). */
export function countWithin(node: TreeNode): {
  notes: number
  drawings: number
  files: number
  folders: number
} {
  const count = { notes: 0, drawings: 0, files: 0, folders: 0 }
  const walk = (current: TreeNode) => {
    for (const child of current.children) {
      if (child.kind === 'dir') {
        count.folders++
        walk(child)
      } else if (child.kind === 'note') count.notes++
      else if (DRAWING_FILE.test(child.path)) count.drawings++
      else count.files++
    }
  }
  walk(node)
  return count
}

/**
 * Type-ahead: the first row after `from` (wrapping) whose name starts with `text`, accents and
 * case ignored; -1 when none does. Typing the same letter again moves to the next match.
 */
export function typeAhead(rows: readonly TreeRow[], from: number, text: string): number {
  const query = foldText(text)
  if (query === '' || rows.length === 0) return -1
  // The same letter typed again ('aaa') walks through the names starting with it.
  const repeated = /^(.)\1*$/u.test(query)
  const prefix = repeated ? (/^./u.exec(query)?.[0] ?? '') : query
  const start = repeated || query.length === 1 ? from + 1 : from
  for (let step = 0; step < rows.length; step++) {
    const index = (((start + step) % rows.length) + rows.length) % rows.length
    const row = rows[index]
    if (row !== undefined && foldText(row.node.name).startsWith(prefix)) return index
  }
  return -1
}
