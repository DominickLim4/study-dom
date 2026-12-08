import { watch as watchFolder } from 'node:fs'
import {
  link,
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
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
  if (error instanceof DiskError) return error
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

function codeOf(error: unknown): unknown {
  return (error as { code?: unknown } | null)?.code
}

/** What a hard link fails with on a volume that has none (FAT32, exFAT, some network disks). */
const NO_HARD_LINKS = new Set(['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EPERM', 'EXDEV'])

/**
 * Moves the file `from` to `to` on the same volume, never replacing anything: fails with EEXIST
 * when something is at `to`. A new hard link fails in the same step when the name is taken; then
 * the old name goes. On a volume without hard links, the name is first taken by a new empty file
 * created exclusively (O_EXCL), then the file is moved over that placeholder, which only this move
 * made; if the move fails, the placeholder is removed while it still is the one made here. This is
 * the desktop app's own fallback for volumes without an exclusive rename (src-tauri vault_move.rs).
 */
export async function moveFileNoReplace(
  from: string,
  to: string,
  hardLink: (from: string, to: string) => Promise<void> = link,
): Promise<void> {
  try {
    await hardLink(from, to)
  } catch (error) {
    const code = codeOf(error)
    if (typeof code !== 'string' || !NO_HARD_LINKS.has(code)) throw error
    await moveOverPlaceholder(from, to)
    return
  }
  await unlink(from)
}

async function moveOverPlaceholder(from: string, to: string): Promise<void> {
  const handle = await open(to, 'wx')
  const placed = await handle.stat().finally(() => handle.close())
  try {
    await rename(from, to)
  } catch (error) {
    const now = await lstat(to).catch(() => null)
    if (now !== null && now.ino === placed.ino && now.dev === placed.dev && now.size === 0) {
      await unlink(to).catch(() => undefined)
    }
    throw error
  }
}

export interface NodeDiskOptions {
  /**
   * The real path (links resolved, as `realpath` gives it) of the only folder this disk may reach.
   * Every path is checked after resolving the links in it: a path that leads out of the folder,
   * through a link or otherwise, is refused ('denied'). Absent: no limit (tests on a temporary
   * folder).
   */
  scope?: string
  /** The hard link call; a test stands in for a volume without hard links. */
  hardLink?: (from: string, to: string) => Promise<void>
}

/**
 * The Disk port over Node's file system: the same system calls the desktop app makes through
 * Tauri (on Windows both end in the same Win32 functions, on macOS in the same POSIX ones). The
 * folder vault runs on it in the tests and in the MCP server. Watching batches what Node reports
 * for 30 ms, as the desktop watcher batches.
 */
export function createNodeDisk(options: NodeDiskOptions = {}): Disk {
  const { scope, hardLink = link } = options

  /** Throws 'denied' unless `path` (its folder, and itself when `self`) resolves inside scope. */
  async function inScope(path: string, self = false): Promise<void> {
    if (scope === undefined) return
    const inside = (real: string) => real === scope || real.startsWith(scope + sep)
    if (path === scope) return
    const parent = await realpath(dirname(path))
    if (!inside(parent)) throw new DiskError('denied', `outside the vault folder: ${path}`)
    if (self && !inside(await realpath(path))) {
      throw new DiskError('denied', `outside the vault folder: ${path}`)
    }
  }

  const scoped = <T>(paths: string[], operation: () => Promise<T>, self = false) =>
    guarded(async () => {
      for (const path of paths) await inScope(path, self)
      return operation()
    })

  return {
    separator: sep === '\\' ? '\\' : '/',
    async lstat(path) {
      try {
        await inScope(path)
        const stat = await lstat(path)
        return { kind: kindOf(stat), size: stat.size, mtime: Math.floor(stat.mtimeMs) }
      } catch (error) {
        const failure = toDiskError(error)
        if (failure.code === 'not-found') return null
        throw failure
      }
    },
    readDir: (path) =>
      scoped(
        [path],
        async () =>
          (await readdir(path, { withFileTypes: true })).map((entry) => ({
            name: entry.name,
            kind: kindOf(entry),
          })),
        true,
      ),
    readFile: (path) => scoped([path], async () => new Uint8Array(await readFile(path))),
    writeFile: (path, bytes) => scoped([path], () => writeFile(path, bytes)),
    mkdir: (path) => scoped([path], () => mkdir(path)),
    rename: (from, to) => scoped([from, to], () => rename(from, to)),
    move: (from, to) =>
      scoped([from, to], async () => {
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
        await moveFileNoReplace(from, to, hardLink)
      }),
    remove: (path, { recursive }) =>
      scoped([path], async () => {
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
