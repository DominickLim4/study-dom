import type { VaultPath } from '@/platform/types'
import { compareMarked, isImportant, type NoteListItem } from '@/vault'
import {
  countWithin,
  isHiddenIn,
  isWithin,
  parentPath,
  type TreeKind,
  type TreeNode,
} from '@/features/notes/files/tree-model'
import { notesStrings } from '@/features/notes/strings'

// What the Notas entry shows, read from the arranged notes tree (folders, separators, counts) and
// the index's notes (titles, changes, markers). Pure: the screen only lays it out.

export interface Shelf {
  /** The separator these folders are under; null for the folders under none. */
  section: { id: string; name: string } | null
  folders: TreeNode[]
}

/**
 * The folders of the notes view as shelves of cards: first those under no separator (the fixed
 * folders, then the rest in their order), then each separator with its folders. Empty shelves go.
 */
export function folderShelves(arranged: TreeNode): Shelf[] {
  const loose: TreeNode[] = []
  const sections: Shelf[] = []
  for (const node of arranged.children) {
    if (node.kind !== 'dir' || node.group?.type === 'pinned') continue
    if (node.group?.type === 'section') {
      const folders = node.children.filter((child) => child.kind === 'dir')
      if (folders.length > 0) {
        sections.push({ section: { id: node.group.id, name: node.name }, folders })
      }
      continue
    }
    loose.push(node)
  }
  return [...(loose.length === 0 ? [] : [{ section: null, folders: loose }]), ...sections]
}

export interface FolderContents {
  folder: TreeNode
  /** The folders above it, outermost first (separators left out). */
  trail: TreeNode[]
  folders: TreeNode[]
  /** Its own notes, the latest changed first. */
  notes: TreeNode[]
}

/** One folder opened on the entry: its subfolders and notes; null when it is not there anymore. */
export function folderContents(arranged: TreeNode, path: VaultPath): FolderContents | null {
  const walk = (node: TreeNode, trail: TreeNode[]): FolderContents | null => {
    for (const child of node.children) {
      if (child.kind !== 'dir' || child.group?.type === 'pinned') continue
      if (child.group === undefined && child.path === path) {
        return {
          folder: child,
          trail,
          folders: child.children.filter((entry) => entry.kind === 'dir'),
          notes: child.children
            .filter((entry) => entry.kind === 'note')
            .sort((a, b) => b.mtime - a.mtime),
        }
      }
      const inside = child.group === undefined ? isWithin(path, child.path) : true
      if (!inside) continue
      const found = walk(child, child.group === undefined ? [...trail, child] : trail)
      if (found !== null) return found
    }
    return null
  }
  return walk(arranged, [])
}

/**
 * Whether a note is one of the person's, as Minhas notas shows them: not a lesson, a statement, a
 * topic of questions or anything else that lives in an area of its own (see isHiddenIn).
 */
const isMine = (note: NoteListItem) => !isHiddenIn('notes', note.path)

/** The person's notes with a marker: the pinned first, then by importance, then by title. */
export function markedNotes(notes: readonly NoteListItem[], limit: number): NoteListItem[] {
  return notes
    .filter((note) => isMine(note) && note.marker !== undefined && isImportant(note.marker))
    .map((note) => ({ note, marker: note.marker ?? { importance: null, pinned: false } }))
    .sort((a, b) =>
      compareMarked(
        { marker: a.marker, title: a.note.title },
        { marker: b.marker, title: b.note.title },
      ),
    )
    .slice(0, limit)
    .map(({ note }) => note)
}

/** The person's notes changed last. */
export function recentNotes(notes: readonly NoteListItem[], limit: number): NoteListItem[] {
  return notes
    .filter(isMine)
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit)
}

/** Whether an entry dragged onto a folder's card can move there (not where it is, not into itself). */
export function canDropInto(
  entry: { path: VaultPath; kind: TreeKind },
  folder: VaultPath,
): boolean {
  if (parentPath(entry.path) === folder) return false
  if (entry.kind === 'dir' && isWithin(folder, entry.path)) return false
  return true
}

/** What a folder's card says it holds: everything the tree shows inside it, at any depth. */
export function folderSummary(folder: TreeNode): string {
  return notesStrings.entry.contents(countWithin(folder))
}
