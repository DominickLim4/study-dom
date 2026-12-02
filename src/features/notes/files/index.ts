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
export { DEFAULT_NOTE_DIR, FileTree, type FileTreeProps } from './FileTree'
export { MoveDialogHost } from './MoveDialog'
export { checkName } from './names'
export { displayName, isNotePath, isWithin, type TreeKind, type TreeView } from './tree-model'
