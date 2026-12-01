export { basename, dirname, isValidName, joinPath, normalizePath, pathKey } from './paths'
export {
  META_DIR,
  SCHEMA_VERSION,
  createVault,
  openVault,
  type OpenResult,
  type Vault,
  type VaultInfo,
} from './vault'
export {
  FOLDER_PLACEHOLDER,
  MAX_NAME_BYTES,
  attachmentFileName,
  folderName,
  isFolderPlaceholder,
  isInMetaDir,
  isLinkableName,
  noteFileName,
} from './names'
export {
  createNote,
  dailyNotePath,
  frontmatterYaml,
  joinFrontmatter,
  keepBoth,
  openDailyNote,
  readNote,
  saveNoteBody,
  splitFrontmatter,
  type NoteFile,
  type SaveResult,
} from './notes'
export { isCalendarDate, localDate } from './dates'
export {
  TASK_PRIORITIES,
  TaskCaptureError,
  captureTask,
  formatTask,
  parseTasks,
  setTaskChecked,
  setTaskMeta,
  toggleTask,
  updateTaskMeta,
  type ParsedTask,
  type TaskMeta,
  type TaskMetaPatch,
  type TaskPriority,
  type TaskRef,
  type TaskWriteResult,
} from './tasks'
export {
  createLinkResolver,
  extractWikiLinks,
  isLinkTarget,
  rewriteWikiLinks,
  type LinkResolver,
  type ResolvedLink,
  type WikiLink,
} from './links'
export {
  ATTACHMENTS_DIR,
  addAttachment,
  createFolder,
  renameEntry,
  type RenameResult,
  type RenameSkipReason,
} from './files'
export {
  TRASH_DIR,
  emptyTrash,
  listTrash,
  moveToTrash,
  restoreFromTrash,
  type TrashItem,
} from './trash'
export {
  ARCHIVE_LIMITS,
  ArchiveError,
  exportFileName,
  exportVault,
  importVault,
  inspectArchive,
  replaceVault,
  type ArchiveLimits,
  type ArchiveProblem,
  type ArchiveReport,
} from './archive'
export {
  MAX_INDEXED_BYTES,
  READ_CONCURRENCY,
  createIndex,
  whenIdle,
  type IndexOptions,
} from './indexer/core'
export { CONTEXT_MAX_LENGTH } from './indexer/markdown'
export { createMemoryIndexCache } from './indexer/memory-cache'
export { INDEX_VERSION, MAX_TASKS } from './indexer/record'
export { foldText } from './indexer/search'
export { matchTitles, type TitleMatch } from './indexer/titles'
export type {
  Backlink,
  IndexCache,
  IndexErrorCode,
  IndexEvent,
  IndexStatus,
  IndexedTask,
  NoteHeading,
  NoteIssue,
  NoteLink,
  NoteMeta,
  SearchHit,
  StoredIndex,
  TaskIndex,
  TextRange,
  TreeEntry,
  VaultIndex,
  VaultIndexHandle,
} from './indexer/types'
