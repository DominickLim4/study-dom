import type { VaultPath } from '@/platform/types'
import type { Disk, DiskEvent } from './disk'
import { fromSystemPath } from './disk-paths'
import type { Observed, OwnChanges } from './own-changes'

export interface FolderWatchDeps {
  disk: Disk
  rootSys: string
  own: OwnChanges
  /** What is at a vault path now. */
  observe: (path: VaultPath) => Promise<Observed>
  /** Whether a change of the app's own is under way: its paths may be half done. */
  busy: () => boolean
  /** Counts the app's own changes as they start, to tell when one began meanwhile. */
  epoch: () => number
  emit: (paths: VaultPath[]) => void
}

/**
 * The system watcher of a vault folder, reporting only changes from outside the app. Paths it
 * reports wait while the app changes files itself, and are judged once the app is done: what is
 * still exactly as the app left it is the app's own and kept quiet (see OwnChanges); a folder's
 * own metadata ('modify' on a folder) is never a change inside it.
 */
export class FolderWatch {
  private watcher: Promise<(() => void) | null> | null = null
  /** Reported paths still to judge; true when some event for it was more than a modify. */
  private readonly pending = new Map<VaultPath, boolean>()
  private flushing = false

  constructor(private readonly deps: FolderWatchDeps) {}

  start(): void {
    if (this.watcher !== null) return
    this.watcher = this.deps.disk
      .watch(this.deps.rootSys, (events) => {
        this.receive(events)
      })
      // Without a watcher the vault still works; only outside changes go unseen until reopened.
      .catch(() => null)
  }

  stop(): void {
    const watcher = this.watcher
    this.watcher = null
    this.pending.clear()
    void watcher?.then((unwatch) => {
      unwatch?.()
    })
  }

  private receive(events: DiskEvent[]): void {
    if (this.watcher === null) return
    const { rootSys, disk } = this.deps
    for (const event of events) {
      for (const systemPath of event.paths) {
        const path = fromSystemPath(rootSys, systemPath, disk.separator)
        if (path === null || path === '') continue
        this.pending.set(path, (this.pending.get(path) ?? false) || event.kind !== 'modify')
      }
    }
    void this.flush()
  }

  /** Judges what waits; called again by the vault whenever its own changes are done. */
  async flush(): Promise<void> {
    if (this.flushing) return
    this.flushing = true
    try {
      while (this.pending.size > 0 && !this.deps.busy()) {
        const batch = [...this.pending]
        this.pending.clear()
        const epoch = this.deps.epoch()
        const observed = await Promise.all(
          batch.map(([path]) => this.deps.observe(path).catch(() => undefined)),
        )
        if (this.deps.epoch() !== epoch || this.deps.busy()) {
          // The app started changing files meanwhile: judge again once it is done.
          for (const [path, structural] of batch) {
            this.pending.set(path, (this.pending.get(path) ?? false) || structural)
          }
          break
        }
        const outside = batch.filter(([path, structural], index) => {
          const seen = observed[index]
          // Could not look: say it changed, and let the reader find out.
          if (seen === undefined) return true
          if (!structural && seen?.kind === 'dir') return false
          return !this.deps.own.isOwn(path, seen)
        })
        if (outside.length > 0 && this.watcher !== null) {
          this.deps.emit(outside.map(([path]) => path))
        }
      }
    } finally {
      this.flushing = false
    }
  }
}
