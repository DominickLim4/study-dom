import { createStore, del, get, set, type UseStore } from 'idb-keyval'
import { assertPlainFileName } from '@/platform/folder-names'
import {
  VaultFsError,
  type BackupFolder,
  type BackupFolders,
  type FolderAccess,
} from '@/platform/types'

// The File System Access API (Chrome, Edge): a real folder of the computer, chosen by the person
// in the system's picker. Its handle cannot be written as text, so it is kept as it is in an
// IndexedDB database of its own, one record per vault, on this device only.

type Permission = 'granted' | 'prompt' | 'denied'

/** The parts of the API that the DOM typings do not have yet. */
interface PermissionHandle {
  queryPermission?: (options: { mode: 'readwrite' }) => Promise<Permission>
  requestPermission?: (options: { mode: 'readwrite' }) => Promise<Permission>
}
interface RenamableFile {
  move?: (name: string) => Promise<void>
}
type DirectoryPicker = (options: {
  id: string
  mode: 'readwrite'
  startIn: 'documents'
}) => Promise<FileSystemDirectoryHandle>

const WRITE_SLICE = 1024 * 1024
/** The suffix of the file a copy is written to before it gets its name. */
const TEMPORARY = '.tmp'

function errorName(error: unknown): string {
  return error instanceof Error || error instanceof DOMException ? error.name : ''
}

function toFolderError(error: unknown, name?: string): VaultFsError {
  if (error instanceof VaultFsError) return error
  const options = { cause: error, ...(name === undefined ? {} : { detail: name }) }
  switch (errorName(error)) {
    case 'NotFoundError':
      return new VaultFsError('not-found', undefined, options)
    case 'QuotaExceededError':
      return new VaultFsError('quota', undefined, options)
    case 'NotAllowedError':
    case 'SecurityError':
      return new VaultFsError('unavailable', undefined, options)
    case 'TypeMismatchError':
      return new VaultFsError('invalid-path', undefined, options)
    default:
      return new VaultFsError('io', undefined, options)
  }
}

async function guarded<T>(operation: () => Promise<T>, name?: string): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw toFolderError(error, name)
  }
}

async function writeAll(file: FileSystemFileHandle, bytes: Uint8Array): Promise<void> {
  // Nothing reaches the file until close(); abort() drops what was written.
  const writable = await file.createWritable()
  try {
    // Bounded slices, each a copy: a full disk then shows as QuotaExceededError.
    for (let offset = 0; offset < bytes.length; offset += WRITE_SLICE) {
      await writable.write(bytes.slice(offset, offset + WRITE_SLICE))
    }
    await writable.close()
  } catch (error) {
    await writable.abort().catch(() => undefined)
    throw error
  }
}

/**
 * The file `name` in `dir`, or null when nothing there has that name. A folder of that name fails
 * with TypeMismatchError (invalid-path), and any other failure to look (a permission taken back) is
 * passed on: "cannot tell" is never read as "not there".
 */
async function lookUp(
  dir: FileSystemDirectoryHandle,
  name: string,
): Promise<FileSystemFileHandle | null> {
  try {
    return await dir.getFileHandle(name)
  } catch (error) {
    if (errorName(error) === 'NotFoundError') return null
    throw error
  }
}

/**
 * Removes a file this code created a moment ago (and only such a file: callers make sure), after
 * checking it is still a file; a failure is left alone, as the file would be.
 */
async function removeCreated(dir: FileSystemDirectoryHandle, name: string): Promise<void> {
  try {
    await dir.getFileHandle(name)
    await dir.removeEntry(name)
  } catch {
    // Left where it is.
  }
}

/** Whether the folder is still there; reading one entry fails once it was moved or deleted. */
async function present(dir: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    await dir.keys().next()
    return true
  } catch (error) {
    if (errorName(error) === 'NotFoundError') return false
    throw error
  }
}

async function accessOf(
  dir: FileSystemDirectoryHandle,
  ask: (handle: PermissionHandle) => Promise<Permission> | undefined,
): Promise<FolderAccess> {
  // A handle without permissions (a folder of the origin's own storage) is always usable.
  const permission = (await ask(dir as PermissionHandle)) ?? 'granted'
  if (permission !== 'granted') return permission
  return (await present(dir)) ? 'granted' : 'missing'
}

/** Gives the whole temporary file its name; fails where the browser cannot rename. */
async function rename(file: FileSystemFileHandle, name: string): Promise<void> {
  const move = (file as RenamableFile).move
  if (move === undefined) throw new DOMException('no rename here', 'NotSupportedError')
  await move.call(file, name)
}

/**
 * Written straight under its name (where the browser cannot rename, or will not rename over the
 * copy of the day). The browser swaps the content in only on close(), so an older copy of the day
 * stays whole until then and is never removed; a file this call created and could not fill is
 * removed, so no partial copy keeps the name. A folder of that name is refused (invalid-path).
 */
async function writeInPlace(
  dir: FileSystemDirectoryHandle,
  name: string,
  bytes: Uint8Array,
): Promise<void> {
  const existing = await lookUp(dir, name)
  const file = existing ?? (await dir.getFileHandle(name, { create: true }))
  try {
    await writeAll(file, bytes)
  } catch (error) {
    if (existing === null) await removeCreated(dir, name)
    throw error
  }
}

/**
 * A copy is written whole under `<name>.tmp`, then renamed to `name`, so the name only ever holds
 * a whole copy. Where renaming fails, it is written in place (see writeInPlace).
 *
 * Nothing that was there before is ever removed: not the older copy of the day (a failed write
 * leaves it as it was), not a folder of either name (refused, invalid-path), not a temporary file
 * this call did not create (then the copy is written in place, the file left alone). Only the
 * temporary file this call created is removed when it cannot become the copy.
 */
async function writeCopy(
  dir: FileSystemDirectoryHandle,
  name: string,
  bytes: Uint8Array,
): Promise<void> {
  // Looked at first: a folder of that name is refused before anything is written (some browsers
  // rename a file over an empty folder), and a failure to look stops here.
  await lookUp(dir, name)
  const temporary = `${name}${TEMPORARY}`
  if ((await lookUp(dir, temporary)) !== null) {
    await writeInPlace(dir, name, bytes)
    return
  }
  const file = await dir.getFileHandle(temporary, { create: true })
  try {
    await writeAll(file, bytes)
  } catch (error) {
    await removeCreated(dir, temporary)
    throw error
  }
  try {
    await rename(file, name)
    return
  } catch {
    await removeCreated(dir, temporary)
  }
  await writeInPlace(dir, name, bytes)
}

/** A BackupFolder over a directory handle. */
export function wrapDirectoryHandle(dir: FileSystemDirectoryHandle): BackupFolder {
  const folder: BackupFolder = {
    name: dir.name,
    access: () =>
      guarded(() => accessOf(dir, (handle) => handle.queryPermission?.({ mode: 'readwrite' }))),
    requestAccess: () =>
      guarded(() => accessOf(dir, (handle) => handle.requestPermission?.({ mode: 'readwrite' }))),
    fileNames: () =>
      guarded(async () => {
        const names: string[] = []
        for await (const [name, handle] of dir.entries()) {
          if (handle.kind === 'file') names.push(name)
        }
        return names
      }),
    writeFile: (name, bytes) =>
      guarded(async () => {
        assertPlainFileName(name)
        try {
          await writeCopy(dir, name, bytes)
        } catch (error) {
          // Browsers differ in what a write into a folder that is gone throws.
          if (!(await present(dir).catch(() => true))) {
            throw new VaultFsError('not-found', undefined, { detail: name, cause: error })
          }
          throw error
        }
      }, name),
    removeFile: (name) =>
      guarded(async () => {
        assertPlainFileName(name)
        // Fails with TypeMismatchError on a folder, so a folder is never removed.
        await dir.getFileHandle(name)
        await dir.removeEntry(name)
      }, name),
  }
  handles.set(folder, dir)
  return folder
}

const handles = new WeakMap<BackupFolder, FileSystemDirectoryHandle>()

export interface FsAccessBackupFoldersOptions {
  /** Storage namespace: the database is `<namespace>-backup-folders`, the lock is under it too. */
  namespace?: string
  /** The system's folder picker; defaults to the page's showDirectoryPicker. Null: none. */
  picker?: (() => Promise<FileSystemDirectoryHandle>) | null
}

function pagePicker(): (() => Promise<FileSystemDirectoryHandle>) | null {
  const show = (globalThis as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker
  if (typeof show !== 'function') return null
  return () => show({ id: 'study-dom-copies', mode: 'readwrite', startIn: 'documents' })
}

/** Runs `task` under a lock nobody holds, else not at all; Web Locks reach every tab. */
async function ifFree(name: string, task: () => Promise<void>): Promise<boolean> {
  return navigator.locks.request(name, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
    if (lock === null) return false
    await task()
    return true
  })
}

/** Null where the browser has no folder picker (Firefox, Safari). */
export function createFsAccessBackupFolders(
  options: FsAccessBackupFoldersOptions = {},
): BackupFolders | null {
  const namespace = options.namespace ?? 'study-dom'
  const picker = options.picker === undefined ? pagePicker() : options.picker
  if (picker === null) return null
  let store: UseStore | undefined
  const database = () => (store ??= createStore(`${namespace}-backup-folders`, 'folders'))
  return {
    pick: async () => {
      try {
        return wrapDirectoryHandle(await picker())
      } catch (error) {
        if (errorName(error) === 'AbortError') return null
        throw toFolderError(error)
      }
    },
    load: (vaultId) =>
      guarded(async () => {
        const value: unknown = await get(vaultId, database())
        return typeof FileSystemDirectoryHandle !== 'undefined' &&
          value instanceof FileSystemDirectoryHandle
          ? wrapDirectoryHandle(value)
          : null
      }),
    remember: (vaultId, folder) =>
      guarded(async () => {
        const handle = handles.get(folder)
        if (handle === undefined) {
          throw new VaultFsError('invalid-path', undefined, {
            detail: 'not a folder of this device',
          })
        }
        await set(vaultId, handle, database())
      }),
    forget: (vaultId) => guarded(() => del(vaultId, database())),
    exclusive: (vaultId, task) => ifFree(`${namespace}:folder-copy:${vaultId}`, task),
  }
}
