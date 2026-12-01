import {
  isVaultFsError,
  type Stat,
  type VaultFS,
  type VaultFsErrorCode,
  type VaultPath,
} from '@/platform/types'
import {
  keepBothDrawings,
  readCurrentDrawing,
  saveDrawing,
  sceneKey,
  type DrawingFile,
  type DrawingOnDisk,
  type DrawingProblem,
  type DrawingScene,
} from '@/vault'
import { parseDrawingDraft, type DrawingDraft, type DrawingDrafts } from './drafts'

// The save pipeline of one open drawing, kept apart from Excalidraw and from React so that its
// guarantees can be tested on their own. It follows the notes' pipeline:
// - nothing is written unless the scene differs from what the file holds, compared by what is
//   drawn (sceneKey: elements and images, never the view), so opening, panning, zooming,
//   selecting and closing never write;
// - the editor's own reading of the file (Excalidraw fills in defaults when it loads a file of
//   another version) is not a change: `rebase` takes it as the file's scene;
// - one write at a time; changes made during a write are saved after it, from the latest scene;
// - every write is conditional on the file being as it was read (ifUnchanged): a change made
//   elsewhere stops automatic saving at a conflict, with three ways out and no merging;
// - storage errors keep the scene unsaved and visible, and saving is tried again later;
// - while a change is unsaved, a copy of the scene sits in the device's recovery store (when it
//   fits; see drafts.ts), written a moment after each change and at once when the page hides;
// - an answer from the disk is applied only to the buffer it was asked for (path and
//   generation, as in the notes' pipeline);
// - drawing is never refused: in a conflict or with the file gone, changes are kept and copied
//   to the device, and only saving waits for the person's choice.

/** Saves wait this long after the last change: a stroke is many changes in a row. */
export const SAVE_DELAY_MS = 1000
/** The device copy is written at most this often while drawing (and at once on page hide). */
export const DRAFT_DELAY_MS = 300

export type SaveErrorCode = VaultFsErrorCode | 'unexpected'

export type SaveStatus =
  | { kind: 'saved' }
  | { kind: 'dirty' }
  | { kind: 'saving' }
  /** The file changed elsewhere; automatic saving stops until one of the three choices. */
  | { kind: 'conflict'; theirs: DrawingOnDisk }
  /** The file is gone (deleted, or moved elsewhere). */
  | { kind: 'missing' }
  /** The file now holds something this app cannot open, and nothing here is unsaved. Read-only. */
  | { kind: 'unreadable'; problem: DrawingProblem }
  | { kind: 'error'; code: SaveErrorCode }

export type DraftState =
  | { kind: 'none' }
  | { kind: 'kept' }
  /** The scene is larger than the device copy takes: it depends on the save at page hide. */
  | { kind: 'too-large' }
  /** The device refused the copy: unsaved changes are only in this page until they are saved. */
  | { kind: 'failed'; code: 'quota' | 'unavailable' }

/** What the screen shows; changes only when one of these does, not on every stroke. */
export interface BufferView {
  path: VaultPath
  status: SaveStatus
  /** The scene holds changes the file does not have. */
  unsaved: boolean
  draft: DraftState
  /** Increases whenever the scene is replaced from the file: the editor shows the new one. */
  revision: number
  savedAt: Date | null
  /** Size of the file in bytes, as last read or written. */
  size: number
}

export interface DrawingBufferOptions {
  drafts: DrawingDrafts | null
  now?: () => Date
  saveDelayMs?: number
  draftDelayMs?: number
}

function sameStat(a: Stat, b: Stat): boolean {
  return a.size === b.size && a.mtime === b.mtime
}

function errorCode(error: unknown): SaveErrorCode {
  return isVaultFsError(error) ? error.code : 'unexpected'
}

interface Asked {
  path: VaultPath
  generation: number
}

export class DrawingBuffer {
  private file: DrawingFile
  private scene: DrawingScene
  /** sceneKey of the scene the file stands for, as the editor holds it (see rebase). */
  private baseKey: string
  private status: SaveStatus = { kind: 'saved' }
  private draft: DraftState = { kind: 'none' }
  private revision = 0
  private savedAt: Date | null = null
  private version = 0
  private savedVersion = 0
  private generation = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private draftTimer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  private wantSave = false
  private disposed = false
  private view: BufferView
  private readonly listeners = new Set<() => void>()
  private readonly now: () => Date
  private readonly delay: number
  private readonly draftDelay: number
  private readonly drafts: DrawingDrafts | null

  constructor(
    private readonly fs: VaultFS,
    file: DrawingFile,
    options: DrawingBufferOptions,
  ) {
    this.file = file
    this.scene = file.scene
    this.baseKey = sceneKey(file.scene)
    this.drafts = options.drafts
    this.now = options.now ?? (() => new Date())
    this.delay = options.saveDelayMs ?? SAVE_DELAY_MS
    this.draftDelay = options.draftDelayMs ?? DRAFT_DELAY_MS
    this.view = this.makeView()
  }

  get path(): VaultPath {
    return this.file.path
  }

  /** The scene to show: the file's, or the latest change. */
  getScene(): DrawingScene {
    return this.scene
  }

  /** The file as last read or written (for a conflict, the version the changes started from). */
  getFile(): DrawingFile {
    return this.file
  }

  getView = (): BufferView => this.view

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  get unsaved(): boolean {
    return this.version !== this.savedVersion
  }

  /**
   * A change made by the person in the editor. Returns at once: saving happens later and never
   * blocks drawing. Cheap, because the editor calls it on every step of a stroke.
   */
  edit(scene: DrawingScene): void {
    if (this.isDisposed() || this.status.kind === 'unreadable') return
    this.scene = scene
    this.version++
    this.scheduleDraft()
    if (this.status.kind === 'conflict' || this.status.kind === 'missing') {
      this.notify()
      return
    }
    if (this.status.kind === 'saved') this.status = { kind: 'dirty' }
    this.schedule()
    this.notify()
  }

  /**
   * The editor's own reading of the file, with nothing done by the person: Excalidraw restores a
   * file when it loads it (filling in fields of its version) and may adjust text once its fonts
   * load. That is the file's scene, not a change. With changes unsaved, it is one more change.
   */
  rebase(scene: DrawingScene): void {
    if (this.isDisposed()) return
    if (this.unsaved) {
      this.edit(scene)
      return
    }
    this.scene = scene
    this.baseKey = sceneKey(scene)
  }

  /**
   * Saves now whatever is unsaved and waits for it. Resolves true when the scene present at the
   * call is on disk; false when it could not be saved (conflict, missing file, storage error).
   */
  async flush(): Promise<boolean> {
    if (this.isDisposed()) return !this.unsaved
    this.clearTimer()
    const target = this.version
    while (this.savedVersion < target && this.canSave()) {
      await this.kick()
      if (this.status.kind === 'error') break
    }
    return this.savedVersion >= target
  }

  /**
   * The file may have changed elsewhere: a buffer with nothing unsaved shows the new version, one
   * with unsaved changes goes to the conflict. The notice of this page's own write is ignored
   * (the stat is the one the write returned).
   */
  async checkDisk(): Promise<void> {
    for (;;) {
      if (this.running) await this.idle()
      if (this.isDisposed()) return
      const asked = this.ask()
      const known =
        this.status.kind === 'conflict'
          ? this.status.theirs.kind === 'drawing'
            ? this.status.theirs.file.stat
            : this.status.theirs.stat
          : this.file.stat
      let stat: Stat | null
      try {
        stat = await this.fs.stat(asked.path)
      } catch {
        return
      }
      if (this.isStale(asked)) continue
      if (stat !== null && sameStat(stat, known) && this.status.kind !== 'missing') return
      let current: DrawingOnDisk | null = null
      if (stat !== null) {
        try {
          current = await readCurrentDrawing(this.fs, asked.path)
        } catch {
          return
        }
      }
      if (this.isStale(asked)) continue
      if (current === null) {
        if (this.status.kind === 'missing') return
        this.clearTimer()
        this.generation++
        this.status = { kind: 'missing' }
        this.notify()
        return
      }
      if (!this.unsaved && this.status.kind !== 'conflict') {
        this.reloadFrom(current)
        return
      }
      this.compareWithDisk(current)
      return
    }
  }

  /** Conflict: write my scene, as it is now, over the current file. */
  async keepMine(): Promise<void> {
    if (this.running) await this.idle()
    if (this.isDisposed() || this.status.kind !== 'conflict') return
    const theirs = this.status.theirs
    const base: DrawingFile =
      theirs.kind === 'drawing' ? theirs.file : { ...this.file, stat: theirs.stat }
    const run = this.write(base, this.scene, this.version)
    this.running = run
    try {
      await run
    } finally {
      if (this.running === run) this.running = null
    }
  }

  /** Conflict: drop my changes, as they are now, and show the current file. */
  takeTheirs(): Promise<void> {
    if (this.status.kind === 'conflict') this.reloadFrom(this.status.theirs)
    return Promise.resolve()
  }

  /**
   * Conflict: my scene as it is now goes to a dated copy beside the drawing ('Nome (conflito
   * …).excalidraw'), which is returned; this buffer then shows the current file, unless it was
   * changed while the copy was written (those changes stay, at the conflict). Missing file: the
   * copy is written and this buffer has nothing left to save (the screen follows the copy).
   * Throws if the copy cannot be written, leaving everything as it was.
   */
  async keepBoth(): Promise<DrawingFile | null> {
    const status = this.status
    if (status.kind !== 'conflict' && status.kind !== 'missing') return null
    const asked = this.ask()
    const version = this.version
    const copy = await keepBothDrawings(this.fs, this.file, this.scene, this.now())
    if (this.isStale(asked)) return copy
    if (status.kind === 'conflict') {
      if (this.version !== version) return copy
      this.reloadFrom(status.theirs)
    } else {
      this.dropDraft()
      this.generation++
      this.savedVersion = Math.max(this.savedVersion, version)
      this.notify()
    }
    return copy
  }

  /** Missing file: forgets the unsaved changes. The buffer has nothing left to save. */
  discard(): void {
    this.clearTimer()
    this.dropDraft()
    this.generation++
    this.savedVersion = this.version
    this.notify()
  }

  /**
   * Takes up a change a page that closed left on the device for this drawing, when nothing here is
   * unsaved: it is shown (the editor is given it) and saved like a change made here; if the file
   * changed since the draft was made, it meets the conflict instead. False when this buffer has
   * changes of its own (the draft then waits on the device).
   */
  async takeDraft(draft: DrawingDraft): Promise<boolean> {
    if (this.running) await this.idle()
    if (this.isDisposed() || this.unsaved || this.status.kind === 'unreadable') return false
    const based = sameStat(draft.base, this.file.stat)
    this.revision++
    if (!based) {
      // Compared with the file as it is now, from the stat the draft was made on.
      this.file = { ...this.file, stat: draft.base }
      this.generation++
    }
    this.edit(draft.scene)
    if (!based) await this.checkDisk()
    return true
  }

  /** Writes the device copy now, synchronously: the page is being hidden or closed. */
  keepDraftNow(): void {
    if (this.isDisposed() || !this.unsaved) return
    this.clearDraftTimer()
    this.keepDraft()
    this.notify()
  }

  dispose(): void {
    this.disposed = true
    this.clearTimer()
    this.clearDraftTimer()
    this.listeners.clear()
  }

  private isDisposed(): boolean {
    return this.disposed
  }

  private ask(): Asked {
    return { path: this.file.path, generation: this.generation }
  }

  private isStale(asked: Asked): boolean {
    return (
      this.isDisposed() || this.generation !== asked.generation || this.file.path !== asked.path
    )
  }

  private async idle(): Promise<void> {
    while (this.running) await this.running
  }

  // ---- saving -------------------------------------------------------------------------------

  private canSave(): boolean {
    const kind = this.status.kind
    return !this.isDisposed() && kind !== 'conflict' && kind !== 'missing' && kind !== 'unreadable'
  }

  private schedule(): void {
    this.clearTimer()
    this.timer = setTimeout(() => {
      this.timer = null
      void this.kick()
    }, this.delay)
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  private kick(): Promise<void> {
    this.wantSave = true
    this.running ??= this.loop()
    return this.running
  }

  private async loop(): Promise<void> {
    try {
      while (this.wantSave && this.canSave() && this.unsaved) {
        this.wantSave = false
        await this.saveOnce()
      }
    } finally {
      this.wantSave = false
      this.running = null
    }
  }

  private async saveOnce(): Promise<void> {
    const version = this.version
    const scene = this.scene
    let key: string
    try {
      key = sceneKey(scene)
    } catch {
      this.status = { kind: 'error', code: 'unexpected' }
      this.notify()
      return
    }
    // The scene draws what the file holds (a change undone, a selection, a pan): nothing to write.
    if (key === this.baseKey) {
      this.saved(this.file, version, key)
      this.notify()
      return
    }
    this.status = { kind: 'saving' }
    this.notify()
    await this.write(this.file, scene, version, key)
  }

  /**
   * Writes `scene` over `base` and applies the outcome, unless the buffer moved on meanwhile (a
   * disk check already found what the outcome would tell).
   */
  private async write(
    base: DrawingFile,
    scene: DrawingScene,
    version: number,
    key: string = sceneKey(scene),
  ): Promise<void> {
    const asked = this.ask()
    if (this.status.kind !== 'saving') {
      this.status = { kind: 'saving' }
      this.notify()
    }
    let result
    try {
      result = await saveDrawing(this.fs, base, scene)
    } catch (error) {
      if (this.isStale(asked)) return
      this.status = { kind: 'error', code: errorCode(error) }
      this.notify()
      return
    }
    if (this.isStale(asked)) return
    switch (result.status) {
      case 'saved':
        this.savedAt = this.now()
        this.saved(result.file, version, key)
        break
      case 'conflict':
        this.clearTimer()
        this.generation++
        this.status = { kind: 'conflict', theirs: result.current }
        break
      case 'missing':
        this.clearTimer()
        this.generation++
        this.status = { kind: 'missing' }
        break
    }
    this.notify()
  }

  /** The file now holds the scene as it was at `version` (whose key is `key`). */
  private saved(file: DrawingFile, version: number, key: string): void {
    if (file !== this.file) this.generation++
    this.file = file
    this.baseKey = key
    this.savedVersion = Math.max(this.savedVersion, version)
    if (this.unsaved) {
      this.status = { kind: 'dirty' }
      if (this.timer === null) this.schedule()
    } else {
      this.status = { kind: 'saved' }
      this.dropDraft()
    }
  }

  /** Shows what the disk holds now, dropping whatever was unsaved. */
  private reloadFrom(current: DrawingOnDisk): void {
    this.clearTimer()
    this.generation++
    this.version++
    this.savedVersion = this.version
    this.dropDraft()
    if (current.kind === 'unreadable') {
      this.file = { ...this.file, stat: current.stat }
      this.status = { kind: 'unreadable', problem: current.problem }
    } else {
      this.file = current.file
      this.scene = current.file.scene
      this.baseKey = sceneKey(current.file.scene)
      this.revision++
      this.status = { kind: 'saved' }
    }
    this.notify()
  }

  /** Unsaved changes met a different file: the same scene means it was saved after all. */
  private compareWithDisk(current: DrawingOnDisk): void {
    let key: string | null = null
    try {
      key = sceneKey(this.scene)
    } catch {
      // Compared as different below.
    }
    if (current.kind === 'drawing' && key !== null && key === sceneKey(current.file.scene)) {
      this.saved(current.file, this.version, key)
    } else {
      this.clearTimer()
      this.generation++
      this.status = { kind: 'conflict', theirs: current }
    }
    this.notify()
  }

  // ---- device copy --------------------------------------------------------------------------

  private scheduleDraft(): void {
    if (this.drafts === null || this.draftTimer !== null) return
    this.draftTimer = setTimeout(() => {
      this.draftTimer = null
      if (this.isDisposed() || !this.unsaved) return
      this.keepDraft()
      this.notify()
    }, this.draftDelay)
  }

  private clearDraftTimer(): void {
    if (this.draftTimer !== null) clearTimeout(this.draftTimer)
    this.draftTimer = null
  }

  private keepDraft(): void {
    if (this.drafts === null) return
    try {
      const kept = this.drafts.write({
        v: 1,
        path: this.file.path,
        base: this.file.stat,
        scene: this.scene,
        at: this.now().toISOString(),
      })
      this.draft = { kind: kept }
    } catch (error) {
      this.draft = {
        kind: 'failed',
        code: isVaultFsError(error, 'quota') ? 'quota' : 'unavailable',
      }
    }
  }

  private dropDraft(): void {
    this.clearDraftTimer()
    if (this.drafts !== null) this.drafts.remove(this.file.path)
    this.draft = { kind: 'none' }
  }

  // ---- notifying ----------------------------------------------------------------------------

  private makeView(): BufferView {
    return {
      path: this.file.path,
      status: this.status,
      unsaved: this.unsaved,
      draft: this.draft,
      revision: this.revision,
      savedAt: this.savedAt,
      size: this.file.stat.size,
    }
  }

  private notify(): void {
    const next = this.makeView()
    const previous = this.view
    const same =
      previous.path === next.path &&
      previous.status === next.status &&
      previous.unsaved === next.unsaved &&
      previous.draft.kind === next.draft.kind &&
      previous.revision === next.revision &&
      previous.savedAt === next.savedAt &&
      previous.size === next.size
    if (same) return
    this.view = next
    for (const listener of [...this.listeners]) listener()
  }
}

/**
 * Opens a drawing from a draft left by a page that closed with unsaved changes. When the file is
 * as the draft found it, the draft becomes a pending change (saved by the normal pipeline); when
 * the file changed, the buffer starts at the conflict; when the file is gone, at the missing flow.
 * Throws if `value` is not a draft this version can read.
 */
export async function recoverDrawingBuffer(
  fs: VaultFS,
  value: string,
  options: DrawingBufferOptions,
): Promise<DrawingBuffer> {
  const draft = parseDrawingDraft(value)
  const current = await readCurrentDrawing(fs, draft.path)
  if (current?.kind === 'drawing' && sameStat(current.file.stat, draft.base)) {
    const buffer = new DrawingBuffer(fs, current.file, options)
    buffer.edit(draft.scene)
    return buffer
  }
  // The closest file to compare against; the original is not kept in the draft.
  const base: DrawingFile =
    current?.kind === 'drawing'
      ? { ...current.file, stat: draft.base }
      : { path: draft.path, stat: draft.base, scene: { elements: [], files: {} }, document: {} }
  const buffer = new DrawingBuffer(fs, base, options)
  buffer.edit(draft.scene)
  await buffer.checkDisk()
  return buffer
}
