import type { VaultPath } from '@/platform/types'
import { compareMarked, groupTopFolders, isImportant, pathKey, type NotesTreeLayout } from '@/vault'
import { NOTES_DIR, emptyFolder, isHiddenIn, parentPath, type TreeNode } from './tree-model'

// The notes view arranged the way the person chose: notes they pinned first, under "Fixadas"
// (shown again there, never taken from their folder); the app's own folders; the folders under no
// separator, in their manual order, and the notes at the top level; then each named separator with
// its folders in their manual order. Separators and "Fixadas" are rows of the tree (folders that
// are not in the vault: their paths start with ':'), so the keyboard, collapsing and the ARIA tree
// treat them like any folder.

/** The path of the "Fixadas" group. */
export const PINNED_GROUP = ':pinned'

/** The path of the row of the separator `id`. */
export function sectionPath(id: string): string {
  return `:section:${id}`
}

/** True for a row the arrangement adds (a separator, "Fixadas"), never for a vault path. */
export function isGroupPath(path: string): boolean {
  return path.startsWith(':')
}

const FIXED_DIRS = new Set(['daily', 'drawings', 'reading'].map((dir) => pathKey(dir)))

/**
 * A folder of the first level of the notes view, which a separator can hold: a folder right
 * inside notes/, or one of the person's at the vault's root (not the app's own areas or folders).
 */
export function isTopFolder(path: VaultPath): boolean {
  if (path === '' || isGroupPath(path) || isHiddenIn('notes', path)) return false
  const parent = parentPath(path)
  if (pathKey(parent) === pathKey(NOTES_DIR)) return true
  return parent === '' && pathKey(path) !== pathKey(NOTES_DIR) && !FIXED_DIRS.has(pathKey(path))
}

function counted(node: TreeNode): TreeNode {
  let notes = 0
  let latest = 0
  for (const child of node.children) {
    notes += child.kind === 'note' ? 1 : child.notes
    latest = Math.max(latest, child.kind === 'note' ? child.mtime : child.latest)
  }
  return { ...node, notes, latest }
}

function pinnedNotes(root: TreeNode): TreeNode[] {
  const found: TreeNode[] = []
  const stack = [root]
  while (stack.length > 0) {
    const node = stack.pop()
    if (node === undefined) continue
    for (const child of node.children) {
      if (child.kind === 'dir') stack.push(child)
      else if (child.kind === 'note' && child.marker?.pinned === true) found.push(child)
    }
  }
  return found
    .map((note) => ({ note, marker: note.marker ?? { importance: null, pinned: true } }))
    .sort((a, b) => compareMarked({ ...a, title: a.note.name }, { ...b, title: b.note.name }))
    .map(({ note }) => ({ ...note, alias: true as const }))
}

/**
 * The notes view's tree (viewTree(…, 'notes')) arranged by `layout`, with "Fixadas" (named by
 * `labels.pinned`) when a note is pinned. An empty separator is kept: it shows where to drop.
 */
export function arrangeNotesTree(
  view: TreeNode,
  layout: NotesTreeLayout,
  labels: { pinned: string },
): TreeNode {
  const fixed = view.children.filter((node) => node.fixed !== undefined)
  const tops = view.children.filter(
    (node) => node.fixed === undefined && node.kind === 'dir' && isTopFolder(node.path),
  )
  const others = view.children.filter(
    (node) => node.fixed === undefined && !(node.kind === 'dir' && isTopFolder(node.path)),
  )
  const grouped = groupTopFolders(tops, (node) => node.path, layout)
  const sections = grouped.sections.map((section) =>
    counted({
      ...emptyFolder(sectionPath(section.id), section.name, section.items),
      group: { type: 'section', id: section.id },
    }),
  )
  const pinned = pinnedNotes(view)
  const pinnedGroup =
    pinned.length === 0
      ? []
      : [
          counted({
            ...emptyFolder(PINNED_GROUP, labels.pinned, pinned),
            group: { type: 'pinned' },
          }),
        ]
  return {
    ...view,
    children: [...pinnedGroup, ...fixed, ...grouped.loose, ...others, ...sections],
  }
}

/**
 * The tree with only the notes marked important (a level or pinned), and the folders and
 * separators holding one; empty folders and other files go.
 */
export function importantOnly(root: TreeNode): TreeNode {
  const keep = (node: TreeNode): TreeNode | null => {
    if (node.kind === 'note')
      return node.marker !== undefined && isImportant(node.marker) ? node : null
    if (node.kind !== 'dir') return null
    const children = node.children.flatMap((child) => keep(child) ?? [])
    return children.length === 0 ? null : { ...node, children }
  }
  return { ...root, children: root.children.flatMap((child) => keep(child) ?? []) }
}

/** Every folder and group of the tree: all open (the "Só importantes" view). */
export function openFolders(root: TreeNode): Set<VaultPath> {
  const open = new Set<VaultPath>()
  const stack = [...root.children]
  while (stack.length > 0) {
    const node = stack.pop()
    if (node?.kind !== 'dir') continue
    open.add(node.path)
    stack.push(...node.children)
  }
  return open
}

/** The list a top-level folder is shown in: its separator's (by id), or the loose one (null). */
export interface FolderPlace {
  section: string | null
  folders: VaultPath[]
}

function looseFolders(arranged: TreeNode): VaultPath[] {
  return arranged.children
    .filter((node) => node.kind === 'dir' && node.group === undefined && isTopFolder(node.path))
    .map((node) => node.path)
}

/** Where `folder` is shown in the arranged tree; null for a folder no separator can hold. */
export function placeOfFolder(arranged: TreeNode, folder: VaultPath): FolderPlace | null {
  const key = pathKey(folder)
  for (const node of arranged.children) {
    if (node.group?.type !== 'section') continue
    const folders = node.children.map((child) => child.path)
    if (folders.some((path) => pathKey(path) === key)) return { section: node.group.id, folders }
  }
  const loose = looseFolders(arranged)
  return loose.some((path) => pathKey(path) === key) ? { section: null, folders: loose } : null
}

/** The list with `folder` one place up (-1) or down (1); null when it is at that end already. */
export function shiftFolder(
  arranged: TreeNode,
  folder: VaultPath,
  delta: -1 | 1,
): FolderPlace | null {
  const place = placeOfFolder(arranged, folder)
  if (place === null) return null
  const at = place.folders.findIndex((path) => pathKey(path) === pathKey(folder))
  const to = at + delta
  if (to < 0 || to >= place.folders.length) return null
  const folders = [...place.folders]
  const [moved] = folders.splice(at, 1)
  if (moved === undefined) return null
  folders.splice(to, 0, moved)
  return { section: place.section, folders }
}

/**
 * The list after dropping the top-level `folder` before or after `target` (a top-level folder,
 * or a separator's row: then at its end); null when nothing would change or it cannot go there.
 */
export function dropFolder(
  arranged: TreeNode,
  folder: VaultPath,
  target: string,
  where: 'before' | 'after',
): FolderPlace | null {
  if (!isTopFolder(folder) || pathKey(folder) === pathKey(target)) return null
  const section = arranged.children.find((node) => node.path === target)
  let place: FolderPlace | null
  let at: number
  if (section?.group?.type === 'section') {
    place = { section: section.group.id, folders: section.children.map((child) => child.path) }
    at = place.folders.length
  } else {
    place = placeOfFolder(arranged, target)
    if (place === null) return null
    at = place.folders.findIndex((path) => pathKey(path) === pathKey(target))
    if (where === 'after') at++
  }
  const key = pathKey(folder)
  const before = place.folders.slice(0, at).filter((path) => pathKey(path) !== key)
  const after = place.folders.slice(at).filter((path) => pathKey(path) !== key)
  const folders = [...before, folder, ...after]
  if (
    folders.every((path, index) => path === place.folders[index]) &&
    folders.length === place.folders.length
  ) {
    return null
  }
  return { section: place.section, folders }
}
