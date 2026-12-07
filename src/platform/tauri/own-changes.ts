import type { Stat, VaultPath } from '@/platform/types'
import { pathKey } from '@/vault/paths'

/** What is at a path now, as the disk says. */
export type Observed = { kind: 'file'; size: number; mtime: number } | { kind: 'dir' } | null

type Mark =
  /** This file, with this stat, is what the app left. */
  | { kind: 'file'; stat: Stat; at: number }
  /** The app removed or moved away this path and everything below it. */
  | { kind: 'gone'; at: number }
  /** The app created this folder (on the way to a file), or moved one here. */
  | { kind: 'dir'; at: number }

function parentOf(key: string): string | null {
  const slash = key.lastIndexOf('/')
  return slash === -1 ? (key === '' ? null : '') : key.slice(0, slash)
}

/**
 * What the app itself last did to each path, so the system watcher's report of it is not taken
 * for a change from outside. A path counts as the app's own only while it is still exactly as the
 * app left it: an outside change after that (an editor, the Drive) gives it another stat and is
 * reported. Marks expire after `ttlMs`, so a change is never kept quiet for long; and keeping one
 * quiet by mistake would only delay a refresh, because writes are conditional and never overwrite
 * a file that changed.
 */
export class OwnChanges {
  private readonly marks = new Map<string, Mark>()

  constructor(
    private readonly now: () => number,
    private readonly ttlMs = 30_000,
  ) {}

  wrote(path: VaultPath, stat: Stat): void {
    this.mark(path, { kind: 'file', stat: { size: stat.size, mtime: stat.mtime }, at: this.now() })
  }

  removed(path: VaultPath): void {
    this.mark(path, { kind: 'gone', at: this.now() })
  }

  /**
   * A file the app moved, with the stat it had right after the move, or null when that could not
   * be told (something else was there already): then nothing at `to` counts as the app's own.
   */
  movedFile(from: VaultPath, to: VaultPath, landed: Stat | null): void {
    this.removed(from)
    if (landed === null) this.forget(to)
    else this.wrote(to, landed)
  }

  /**
   * A folder the app moved: the folder itself at its new place. What the watcher reports below it
   * is reported on (the system reports a move of a folder as the folder alone): an outside change
   * there must never pass for the move.
   */
  movedFolder(from: VaultPath, to: VaultPath): void {
    this.removed(from)
    this.createdFolder(to)
  }

  createdFolder(path: VaultPath): void {
    this.mark(path, { kind: 'dir', at: this.now() })
  }

  /** Whether `observed`, now at `path`, is what the app left there. */
  isOwn(path: VaultPath, observed: Observed): boolean {
    this.prune()
    const key = pathKey(path)
    const exact = this.marks.get(key)
    if (exact !== undefined) return matches(exact, observed)
    for (let at = parentOf(key); at !== null; at = parentOf(at)) {
      const mark = this.marks.get(at)
      if (mark === undefined) continue
      if (mark.kind === 'gone') return observed === null
      return false
    }
    return false
  }

  private forget(path: VaultPath): void {
    const key = pathKey(path)
    for (const other of this.marks.keys()) {
      if (other === key || other.startsWith(`${key}/`)) this.marks.delete(other)
    }
  }

  private mark(path: VaultPath, mark: Mark): void {
    const key = pathKey(path)
    // A later change to a folder settles everything the app did below it.
    for (const other of this.marks.keys()) {
      if (other.startsWith(`${key}/`)) this.marks.delete(other)
    }
    this.marks.delete(key)
    this.marks.set(key, mark)
  }

  private prune(): void {
    const oldest = this.now() - this.ttlMs
    for (const [key, mark] of this.marks) {
      if (mark.at < oldest) this.marks.delete(key)
    }
  }
}

function matches(mark: Mark, observed: Observed): boolean {
  switch (mark.kind) {
    case 'file':
      return (
        observed?.kind === 'file' &&
        observed.size === mark.stat.size &&
        observed.mtime === mark.stat.mtime
      )
    case 'gone':
      return observed === null
    case 'dir':
      return observed?.kind === 'dir'
  }
}
