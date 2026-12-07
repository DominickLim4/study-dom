import type { VaultPath } from '@/platform/types'
import { isValidName } from '@/vault/paths'
import type { Disk, DiskEvent } from './disk'
import { fromSystemPath, isSystemClutter } from './disk-paths'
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
 *
 * When the system loses track of what changed (its buffer overflowed while a sync wrote many
 * files at once), every entry at the top of the vault is reported, those there now and those seen
 * before: readers then take a fresh look at all of it.
 */
export class FolderWatch {
  private watcher: Promise<(() => void) | null> | null = null
  /** Reported paths still to judge; true when some event for it was more than a modify. */
  private readonly pending = new Map<VaultPath, boolean>()
  /** Top-level names seen since the last full report; one gone since then is reported too. */
  private readonly topLevel = new Set<VaultPath>()
  private rescan = false
  private flushing = false

  constructor(private readonly deps: FolderWatchDeps) {}

  start(): void {
    if (this.watcher !== null) return
    this.watcher = this.deps.disk
      .watch(this.deps.rootSys, (events) => {
        this.receive(events)
      })
      .then(async (unwatch) => {
        for (const name of await this.topLevelNow().catch(() => [])) this.topLevel.add(name)
        return unwatch
      })
      // Without a watcher the vault still works; only outside changes go unseen until reopened.
      .catch(() => null)
  }

  stop(): void {
    const watcher = this.watcher
    this.watcher = null
    this.pending.clear()
    this.rescan = false
    void watcher?.then((unwatch) => {
      unwatch?.()
    })
  }

  private receive(events: DiskEvent[]): void {
    if (this.watcher === null) return
    const { rootSys, disk } = this.deps
    for (const event of events) {
      if (event.kind === 'rescan' || event.paths.length === 0) this.rescan = true
      for (const systemPath of event.paths) {
        const path = fromSystemPath(rootSys, systemPath, disk.separator)
        if (path === null || path === '') continue
        this.topLevel.add(path.split('/')[0] ?? path)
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
      while (this.rescan && !this.deps.busy()) await this.reportEverything()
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

  private async reportEverything(): Promise<void> {
    this.rescan = false
    const now = await this.topLevelNow().catch(() => [])
    const all = new Set([...this.topLevel, ...now])
    this.topLevel.clear()
    for (const name of now) this.topLevel.add(name)
    // The paths below are covered by their top-level entry.
    this.pending.clear()
    if (all.size > 0 && this.watcher !== null) this.deps.emit([...all].sort())
  }

  private async topLevelNow(): Promise<VaultPath[]> {
    const entries = await this.deps.disk.readDir(this.deps.rootSys)
    return entries
      .map((entry) => entry.name.normalize('NFC'))
      .filter((name) => isValidName(name) && !isSystemClutter(name))
  }
}
