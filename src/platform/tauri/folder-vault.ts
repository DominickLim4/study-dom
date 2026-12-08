import { ChangeListeners } from '@/platform/change-listeners'
import { decodeText, encodeData } from '@/platform/text'
import {
  VaultFsError,
  type Entry,
  type Stat,
  type VaultFS,
  type VaultPath,
  type WriteOptions,
} from '@/platform/types'
import { isValidName, normalizeNewPath, normalizePath, pathKey } from '@/vault/paths'
import { isDiskError, type Disk, type DiskStat } from './disk'
import { isSystemClutter, toSystemPath } from './disk-paths'
import { isTemporaryName, replaceFile, whileBusy } from './folder-write'
import { FolderResolver, childPath, type Resolved } from './folder-resolve'
import { FolderWatch } from './folder-watch'
import { OwnChanges, type Observed } from './own-changes'

export interface FolderVaultOptions {
  now?: () => number
}

/** A vault in a folder of the computer; `retire` when the app stops using that folder. */
export interface FolderVaultFS extends VaultFS {
  readonly root: string
  retire(): void
  /**
   * Removes the temporary files of writes that never finished (the app closed, the computer
   * turned off) and are older than `olderThanMs`. Only names this adapter gives its own
   * temporary files are touched.
   */
  removeStaleTemporaries(olderThanMs?: number): Promise<void>
}

const directoryStat: Stat = { size: 0, mtime: 0 }
/** Reads that keep meeting a file being replaced give up after this many tries. */
const READ_ATTEMPTS = 4
/** Files stated at once while listing. */
const LIST_CONCURRENCY = 16
/** A temporary file this old belongs to no write still running. */
const STALE_TEMPORARY_MS = 3_600_000

/** A checked path; `fresh` for something new (a write, a move's target), which takes fewer names. */
function toPath(input: VaultPath, allowRoot: boolean, fresh = false): VaultPath {
  const path = fresh ? normalizeNewPath(input) : normalizePath(input)
  if (path === '' && !allowRoot) {
    throw new VaultFsError('invalid-path', input, { detail: 'the vault root itself' })
  }
  return path
}

function sameStat(a: Stat, b: Stat): boolean {
  return a.size === b.size && a.mtime === b.mtime
}

async function mapLimit<T, R>(items: T[], limit: number, map: (item: T) => Promise<R>) {
  const results: R[] = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await map(items[index] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

class FolderVault implements FolderVaultFS {
  private readonly listeners = new ChangeListeners()
  private readonly resolver: FolderResolver
  private readonly own: OwnChanges
  private readonly watcher: FolderWatch
  private queue: Promise<unknown> = Promise.resolve()
  /** Changes of the app's own queued or running, and how many ever started. */
  private running = 0
  private started = 0
  private retired = false

  constructor(
    private readonly disk: Disk,
    readonly root: string,
    private readonly now: () => number,
  ) {
    this.resolver = new FolderResolver(disk, root)
    this.own = new OwnChanges(now)
    this.watcher = new FolderWatch({
      disk,
      rootSys: root,
      own: this.own,
      observe: (path) => this.observe(path),
      busy: () => this.running > 0,
      epoch: () => this.started,
      emit: (paths) => {
        this.listeners.emit(paths)
      },
    })
  }

  retire(): void {
    if (this.retired) return
    this.retired = true
    this.watcher.stop()
    this.listeners.emit([''])
  }

  // ---- reading --------------------------------------------------------------------------

  async list(dir: VaultPath, opts?: { recursive?: boolean }): Promise<Entry[]> {
    const start = toPath(dir, true)
    return this.guard(start, 'read', async () => {
      const startSys = await this.locate(start, 'dir')
      const entries: Entry[] = []
      const visit = async (dirSys: string, dirPath: VaultPath): Promise<void> => {
        const files: { path: VaultPath; sys: string }[] = []
        const folders: { path: VaultPath; sys: string }[] = []
        for (const entry of await this.disk.readDir(dirSys)) {
          const name = entry.name.normalize('NFC')
          // Temporary files of writes, names the vault never makes, the files Windows keeps in
          // folders (desktop.ini, Thumbs.db), links: not part of it.
          if (!isValidName(name) || isSystemClutter(name)) continue
          const item = {
            path: childPath(dirPath, name),
            sys: this.resolver.join(dirSys, entry.name),
          }
          if (entry.kind === 'file') files.push(item)
          else if (entry.kind === 'dir') folders.push(item)
        }
        const stats = await mapLimit(files, LIST_CONCURRENCY, (file) => this.disk.lstat(file.sys))
        for (const [index, file] of files.entries()) {
          const stat = stats[index]
          // Removed between listing and stating: no longer part of the vault.
          if (stat?.kind === 'file')
            entries.push({ path: file.path, kind: 'file', ...statOf(stat) })
        }
        for (const folder of folders) {
          entries.push({ path: folder.path, kind: 'dir', ...directoryStat })
          if (opts?.recursive === true) await visit(folder.sys, folder.path)
        }
      }
      await visit(startSys, start)
      return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    })
  }

  async stat(path: VaultPath): Promise<Stat | null> {
    const target = toPath(path, true)
    return this.guard(target, 'read', async () => {
      if (target === '') {
        await this.locate('', 'dir')
        return directoryStat
      }
      const found = await this.find(target)
      if (found === null) return null
      return found.stat.kind === 'dir' ? directoryStat : statOf(found.stat)
    })
  }

  async readText(path: VaultPath): Promise<{ text: string; stat: Stat }> {
    const { bytes, stat } = await this.readBytes(path)
    return { text: decodeText(bytes, normalizePath(path)), stat }
  }

  async readBytes(path: VaultPath): Promise<{ bytes: Uint8Array; stat: Stat }> {
    const target = toPath(path, false)
    return this.guard(target, 'read', async () => {
      const found = await this.find(target)
      if (found?.stat.kind !== 'file') throw new VaultFsError('not-found', target)
      // The app replaces files whole (a new file renamed over the old), so a read that saw one
      // stat before and after got the content of that version. A change meanwhile: read again.
      let before = found.stat
      for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
        const bytes = await this.disk.readFile(found.sys)
        const after = await this.disk.lstat(found.sys)
        if (after?.kind !== 'file') throw new VaultFsError('not-found', target)
        if (sameStat(before, after) && bytes.length === after.size) {
          return { bytes, stat: statOf(after) }
        }
        before = after
      }
      throw new VaultFsError('io', target, { detail: 'the file kept changing while it was read' })
    })
  }

  // ---- changing -------------------------------------------------------------------------

  async write(path: VaultPath, data: string | Uint8Array, opts?: WriteOptions): Promise<Stat> {
    const target = toPath(path, false, true)
    const bytes = encodeData(data)
    const stat = await this.mutate(target, async () => {
      const at = await this.resolver.resolve(target, 'create')
      if (at.existing !== undefined && at.existing.kind !== 'file') {
        throw new VaultFsError('exists', target, { detail: 'something else is in the way' })
      }
      const targetSys = this.resolver.systemPath(at)
      const found = at.existing === undefined ? null : await this.disk.lstat(targetSys)
      const before = found?.kind === 'file' ? statOf(found) : null
      const expected = opts?.ifUnchanged
      if (expected === null && before !== null) throw new VaultFsError('exists', target)
      if (expected != null && (before === null || !sameStat(before, expected))) {
        throw new VaultFsError('changed', target)
      }
      const dirSys = await this.createFolders(at)
      const written = await replaceFile(this.disk, {
        path: target,
        dirSys,
        targetSys,
        bytes,
        before,
        // Checked once more right before the swap: another program may have written meanwhile.
        expectUnchanged: expected !== undefined,
        now: this.now,
      })
      if (written.landed) this.own.wrote(target, written.stat)
      return written.stat
    })
    this.listeners.emit([target])
    return stat
  }

  async rename(from: VaultPath, to: VaultPath): Promise<void> {
    const source = toPath(from, false)
    const target = toPath(to, false, true)
    const changed = await this.mutate(target, async () => {
      const at = await this.resolver.resolve(source, 'existing')
      if (source === target) return false
      if (pathKey(target).startsWith(`${pathKey(source)}/`)) {
        throw new VaultFsError('invalid-path', target, {
          detail: 'a folder cannot move into itself',
        })
      }
      const destination = await this.resolver.resolve(target, 'create', source)
      if (destination.existing !== undefined) throw new VaultFsError('exists', target)
      const dirSys = await this.createFolders(destination)
      const fromSys = this.resolver.systemPath(at)
      const toSys = this.resolver.join(dirSys, destination.name)
      const moving = await this.disk.lstat(fromSys)
      // A move that never replaces: something another program put there meanwhile is kept.
      await whileBusy(() => this.disk.move(fromSys, toSys))
      if (moving?.kind === 'dir') {
        this.own.movedFolder(source, target)
      } else {
        const landed = await this.disk.lstat(toSys)
        const same = moving !== null && landed !== null && sameStat(statOf(moving), statOf(landed))
        this.own.movedFile(source, target, same && landed.kind === 'file' ? statOf(landed) : null)
      }
      return true
    })
    if (changed) this.listeners.emit([source, target])
  }

  async remove(path: VaultPath): Promise<void> {
    const target = toPath(path, false)
    await this.mutate(target, async () => {
      const at = await this.resolver.resolve(target, 'existing')
      await this.disk.remove(this.resolver.systemPath(at), {
        recursive: at.existing?.kind === 'dir',
      })
      this.own.removed(target)
    })
    this.listeners.emit([target])
  }

  async removeStaleTemporaries(olderThanMs = STALE_TEMPORARY_MS): Promise<void> {
    this.assertLive()
    const oldest = this.now() - olderThanMs
    const visit = async (dirSys: string): Promise<void> => {
      for (const entry of await this.disk.readDir(dirSys)) {
        const sys = this.resolver.join(dirSys, entry.name)
        if (entry.kind === 'dir' && isValidName(entry.name.normalize('NFC'))) {
          await visit(sys)
        } else if (entry.kind === 'file' && isTemporaryName(entry.name)) {
          const stat = await this.disk.lstat(sys)
          if (stat?.kind === 'file' && stat.mtime < oldest) {
            await this.disk.remove(sys, { recursive: false }).catch(() => undefined)
          }
        }
      }
    }
    await visit(this.root)
  }

  watch(onChange: (paths: VaultPath[]) => void): () => void {
    const unsubscribe = this.listeners.add(onChange)
    if (!this.retired) this.watcher.start()
    return () => {
      unsubscribe()
      if (this.listeners.size === 0) this.watcher.stop()
    }
  }

  // ---- internals ------------------------------------------------------------------------

  /** The app's own changes run one at a time, in order; reads never wait for them. */
  private mutate<T>(path: VaultPath, task: () => Promise<T>): Promise<T> {
    this.running++
    this.started++
    const run = this.queue.then(() => this.guard(path, 'write', task))
    this.queue = run.catch(() => undefined)
    return run.finally(() => {
      this.running--
      if (this.running === 0) void this.watcher.flush()
    })
  }

  private async guard<T>(
    path: VaultPath,
    operation: 'read' | 'write',
    task: () => Promise<T>,
  ): Promise<T> {
    this.assertLive()
    try {
      return await task()
    } catch (error) {
      throw await this.failure(error, path, operation)
    }
  }

  private assertLive(): void {
    if (this.retired) {
      throw new VaultFsError('unavailable', undefined, {
        detail: 'the app no longer uses this folder',
      })
    }
  }

  private async failure(
    error: unknown,
    path: VaultPath,
    operation: 'read' | 'write',
  ): Promise<VaultFsError> {
    if (error instanceof VaultFsError) {
      return error.code === 'not-found' && (await this.rootGone()) ? this.gone(error) : error
    }
    if (!isDiskError(error)) return new VaultFsError('io', path, { cause: error })
    if ((error.code === 'not-found' || error.code === 'denied') && (await this.rootGone())) {
      return this.gone(error)
    }
    switch (error.code) {
      case 'not-found':
        return new VaultFsError(operation === 'read' ? 'not-found' : 'io', path, { cause: error })
      case 'exists':
        return new VaultFsError('exists', path, { cause: error })
      case 'no-space':
        return new VaultFsError('quota', path, { detail: 'the disk is full', cause: error })
      case 'unsupported':
        return new VaultFsError('io', path, {
          detail: 'the disk of the vault folder does not support this',
          cause: error,
        })
      default:
        return new VaultFsError('io', path, { detail: error.message, cause: error })
    }
  }

  private gone(cause: unknown): VaultFsError {
    return new VaultFsError('unavailable', undefined, {
      detail: 'the vault folder cannot be reached',
      cause,
    })
  }

  private async rootGone(): Promise<boolean> {
    try {
      return (await this.disk.lstat(this.root))?.kind !== 'dir'
    } catch {
      return true
    }
  }

  /**
   * A path for reading: the plain system path when it is there (the common case, one call),
   * otherwise found by listing, which also finds a name kept in another Unicode form.
   */
  private async find(path: VaultPath): Promise<{ sys: string; stat: DiskStat } | null> {
    const direct = toSystemPath(this.root, path, this.disk.separator)
    const stat = await this.disk.lstat(direct)
    if (stat !== null)
      return stat.kind === 'file' || stat.kind === 'dir' ? { sys: direct, stat } : null
    let at: Resolved
    try {
      at = await this.resolver.resolve(path, 'existing')
    } catch (error) {
      if (error instanceof VaultFsError && error.code === 'not-found') return null
      throw error
    }
    const sys = this.resolver.systemPath(at)
    const found = await this.disk.lstat(sys)
    return found?.kind === 'file' || found?.kind === 'dir' ? { sys, stat: found } : null
  }

  private async locate(path: VaultPath, kind: 'dir'): Promise<string> {
    if (path === '') {
      if ((await this.disk.lstat(this.root))?.kind !== 'dir') throw this.gone(undefined)
      return this.root
    }
    const found = await this.find(path)
    if (found?.stat.kind !== kind) throw new VaultFsError('not-found', path)
    return found.sys
  }

  private async observe(path: VaultPath): Promise<Observed> {
    const found = await this.find(path)
    if (found === null) return null
    return found.stat.kind === 'dir' ? { kind: 'dir' } : { kind: 'file', ...statOf(found.stat) }
  }

  /** Creates the folders a resolved path still lacks; returns the system path of its parent. */
  private async createFolders(at: Resolved): Promise<string> {
    let dirSys = at.dirSys
    let dirPath = at.dirPath
    for (const name of at.missing) {
      dirSys = this.resolver.join(dirSys, name)
      dirPath = childPath(dirPath, name)
      try {
        await this.disk.mkdir(dirSys)
      } catch (error) {
        if (!isDiskError(error, 'exists') || (await this.disk.lstat(dirSys))?.kind !== 'dir') {
          throw error
        }
      }
      this.own.createdFolder(dirPath)
    }
    return dirSys
  }
}

function statOf(stat: DiskStat): Stat {
  return { size: stat.size, mtime: stat.mtime }
}

export function createFolderVaultFS(
  disk: Disk,
  root: string,
  options: FolderVaultOptions = {},
): FolderVaultFS {
  return new FolderVault(disk, root, options.now ?? Date.now)
}
