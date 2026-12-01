import type { VaultPath } from '@/platform/types'
import { foldText, pathKey, type NoteIssue, type TreeEntry } from '@/vault'

// The file tree as the sidebar shows it: built from the index's listing, folders first, names in
// the order a person reads them (accents and case ignored, numbers by value), and flattened into
// the rows that are visible for a set of expanded folders.

export type TreeKind = 'dir' | 'note' | 'file'

export interface TreeNode {
  path: VaultPath
  /** What the row says: a note without '.md', anything else with its extension. */
  name: string
  kind: TreeKind
  size: number
  children: TreeNode[]
  /** Why the index could not read the note fully; only notes carry one. */
  issue?: NoteIssue
}

export interface TreeRow {
  node: TreeNode
  /** 1 for the vault's top level. */
  level: number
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
): TreeNode {
  const root: TreeNode = { path: '', name: '', kind: 'dir', size: 0, children: [] }
  const dirs = new Map<VaultPath, TreeNode>([['', root]])
  const dirFor = (path: VaultPath): TreeNode => {
    const known = dirs.get(path)
    if (known !== undefined) return known
    const node: TreeNode = { path, name: baseName(path), kind: 'dir', size: 0, children: [] }
    dirs.set(path, node)
    dirFor(parentPath(path)).children.push(node)
    return node
  }
  for (const entry of entries) {
    if (entry.path === '') continue
    if (entry.kind === 'dir') {
      dirFor(entry.path)
      continue
    }
    const kind: TreeKind = isNotePath(entry.path) ? 'note' : 'file'
    const issue = kind === 'note' ? issues.get(entry.path) : undefined
    dirFor(parentPath(entry.path)).children.push({
      path: entry.path,
      name: displayName(entry.path, kind),
      kind,
      size: entry.size,
      children: [],
      ...(issue === undefined ? {} : { issue }),
    })
  }
  for (const dir of dirs.values()) dir.children.sort(compareNodes)
  return root
}

/** The rows shown when the folders in `expanded` are open; ARIA level, position and parent. */
export function visibleRows(root: TreeNode, expanded: ReadonlySet<VaultPath>): TreeRow[] {
  const rows: TreeRow[] = []
  const walk = (nodes: TreeNode[], level: number, parent: number) => {
    nodes.forEach((node, index) => {
      const open = node.kind === 'dir' && expanded.has(node.path)
      rows.push({
        node,
        level,
        parent,
        posInSet: index + 1,
        setSize: nodes.length,
        expanded: open,
      })
      if (open) walk(node.children, level + 1, rows.length - 1)
    })
  }
  walk(root.children, 1, -1)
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

/** Notes, files and folders counted under a folder (not the folder itself). */
export function countWithin(node: TreeNode): { notes: number; files: number; folders: number } {
  const count = { notes: 0, files: 0, folders: 0 }
  const walk = (current: TreeNode) => {
    for (const child of current.children) {
      if (child.kind === 'dir') {
        count.folders++
        walk(child)
      } else if (child.kind === 'note') count.notes++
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
