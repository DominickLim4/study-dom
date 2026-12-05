// The light part of the notes area, loaded with the app shell: the file tree of the sidebar, the
// file operations and their folder picker. Nothing here loads the editor.
export {
  FileActions,
  createFileActions,
  relocationFeedback,
  type Feedback,
  type FileActionsDeps,
  type FileRequest,
  type FollowingWorkspace,
  type Outcome,
} from './actions'
export { EntryMenu, type EntryMenuProps } from './EntryMenu'
export {
  DEFAULT_NOTE_DIR,
  DRAG_KIND_TYPE,
  DRAG_TYPE,
  FileTree,
  type FileTreeProps,
} from './FileTree'
export { FolderGlyph } from './FolderGlyph'
export { ImportanceShape, MarkerSign, PinShape, markerLabel } from './MarkerSign'
export { MoveDialogHost } from './MoveDialog'
export { NameField } from './NameField'
export { checkName } from './names'
export {
  buildTree,
  displayName,
  isHiddenIn,
  isNotePath,
  isWithin,
  notesViewFolderName,
  parentPath,
  viewTree,
  type TreeKind,
  type TreeNode,
  type TreeView,
} from './tree-model'
