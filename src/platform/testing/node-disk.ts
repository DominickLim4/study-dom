import { watch as watchFolder } from 'node:fs'
import {
  link,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { basename, join, sep } from 'node:path'
import {
  DiskError,
  type Disk,
  type DiskErrorCode,
  type DiskEvent,
  type DiskKind,
} from '@/platform/tauri/disk'

const codes: Record<string, DiskErrorCode> = {
  ENOENT: 'not-found',
  ENOTDIR: 'not-found',
  EEXIST: 'exists',
  ENOTEMPTY: 'exists',
  EACCES: 'denied',
  EPERM: 'denied',
  EBUSY: 'busy',
  ENOSPC: 'no-space',
}

function toDiskError(error: unknown): DiskError {
  const code = (error as { code?: unknown } | null)?.code
  const message = error instanceof Error ? error.message : String(error)
  return new DiskError(typeof code === 'string' ? (codes[code] ?? 'other') : 'other', message, {
    cause: error,
  })
}

async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw toDiskError(error)
  }
}

function kindOf(entry: {
  isSymbolicLink(): boolean
  isFile(): boolean
  isDirectory(): boolean
}): DiskKind {
  if (entry.isSymbolicLink()) return 'link'
  if (entry.isFile()) return 'file'
  return entry.isDirectory() ? 'dir' : 'other'
}

/**
 * The Disk port over Node's file system: the same system calls the desktop app makes through
 * Tauri (on Windows both end in the same Win32 functions, on macOS in the same POSIX ones), so the
 * folder vault can be tested on a real folder. Watching batches what Node reports for 30 ms, as
 * the desktop watcher batches.
 */
export function createNodeDisk(): Disk {
  return {
    separator: sep === '\\' ? '\\' : '/',
    async lstat(path) {
      try {
        const stat = await lstat(path)
        return { kind: kindOf(stat), size: stat.size, mtime: Math.floor(stat.mtimeMs) }
      } catch (error) {
        const failure = toDiskError(error)
        if (failure.code === 'not-found') return null
        throw failure
      }
    },
    readDir: (path) =>
      guarded(async () =>
        (await readdir(path, { withFileTypes: true })).map((entry) => ({
          name: entry.name,
          kind: kindOf(entry),
        })),
      ),
    readFile: (path) => guarded(async () => new Uint8Array(await readFile(path))),
    writeFile: (path, bytes) => guarded(() => writeFile(path, bytes)),
    mkdir: (path) => guarded(() => mkdir(path)),
    rename: (from, to) => guarded(() => rename(from, to)),
    move: (from, to) =>
      guarded(async () => {
        // The same name in other letter case is the same file on Windows: the system renames it.
        if ((await lstat(from)).isDirectory() || from.toLowerCase() === to.toLowerCase()) {
          // Node has no move that refuses to replace a folder; checking first is enough for tests.
          const there =
            from.toLowerCase() !== to.toLowerCase() &&
            (await lstat(to).then(
              () => true,
              () => false,
            ))
          if (there) throw Object.assign(new Error(`EEXIST: ${to}`), { code: 'EEXIST' })
          await rename(from, to)
          return
        }
        // A new link fails when something is there already: a move that never replaces.
        await link(from, to)
        await unlink(from)
      }),
    remove: (path, { recursive }) =>
      guarded(async () => {
        const stat = await lstat(path)
        await rm(path, { recursive: recursive && stat.isDirectory(), force: false })
      }),
    watch(path, onEvents) {
      let batch: DiskEvent[] = []
      let timer: ReturnType<typeof setTimeout> | undefined
      const watcher = watchFolder(path, { recursive: true }, (type, name) => {
        if (name === null) return
        // On macOS Node reports the watched folder's own changes under the folder's own name (as
        // if it were inside itself); the shell's watcher reports nothing of the kind.
        if (process.platform === 'darwin' && name === basename(path)) return
        batch.push({ kind: type === 'change' ? 'modify' : 'other', paths: [join(path, name)] })
        timer ??= setTimeout(() => {
          timer = undefined
          const events = batch
          batch = []
          onEvents(events)
        }, 30)
      })
      watcher.on('error', () => undefined)
      return Promise.resolve(() => {
        if (timer !== undefined) clearTimeout(timer)
        watcher.close()
      })
    },
  }
}
