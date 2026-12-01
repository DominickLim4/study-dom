import { isVaultFsError, type Stat, type VaultFsErrorCode, type VaultPath } from '@/platform/types'
import type { FileDraft, FileDrafts } from './drafts'
import type { DiskText, TextFileStore } from './stores'

// The save pipeline of one open text file of a problem (a solution, or tests.json), kept apart
// from the editor and from React so its guarantees can be tested on their own. It follows the
// notes' and the drawings' pipelines:
// - nothing is written unless the text differs from what the file holds;
// - one write at a time; changes made during a write are saved after it, from the latest text;
// - every write is conditional on the file being as it was read (ifUnchanged): a change made
//   elsewhere stops automatic saving at a conflict, with three ways out and no merging;
// - storage errors keep the text unsaved and visible, and saving is tried again on the next edit;
// - while a change is unsaved, a copy sits in the device's recovery store, written a moment after
//   each change and at once when the page hides;
// - an answer from the disk is applied only to the buffer generation it was asked for;
// - editing is never refused: in a conflict or with the file gone, changes are kept and copied to
//   the device, and only saving waits for the person's choice.

/** Saves wait this long after the last change. */
export const SAVE_DELAY_MS = 600
/** The device copy is written at most this often while typing (and at once on page hide). */
export const DRAFT_DELAY_MS = 300

export type SaveErrorCode = VaultFsErrorCode | 'unexpected'

export type SaveStatus =
  | { kind: 'saved' }
  | { kind: 'dirty' }
  | { kind: 'saving' }
  /** The file changed elsewhere; automatic saving stops until one of the three choices. */
  | { kind: 'conflict'; theirs: DiskText }
  /** The file is gone (deleted, or moved elsewhere). */
  | { kind: 'missing' }
  | { kind: 'error'; code: SaveErrorCode }

export type DraftState =
  | { kind: 'none' }
  | { kind: 'kept' }
  /** The text is larger than the device copy takes: it depends on the save at page hide. */
  | { kind: 'too-large' }
  /** The device refused the copy: unsaved changes are only in this page until they are saved. */
  | { kind: 'failed'; code: 'quota' | 'unavailable' }

/** What the screen shows; changes only when one of these does, not on every key. */
export interface BufferView {
  path: VaultPath
  status: SaveStatus
  /** The text holds changes the file does not have. */
  unsaved: boolean
  draft: DraftState
  /** Increases whenever the text is replaced from the file: the editor shows the new one. */
  revision: number
  savedAt: Date | null
}

export interface FileBufferOptions {
  drafts: FileDrafts | null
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

export class FileBuffer {
  private file: DiskText
  private text: string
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
  private readonly drafts: FileDrafts | null

  constructor(
    private readonly store: TextFileStore,
    file: DiskText,
    options: FileBufferOptions,
  ) {
    this.file = file
    this.text = file.text
    this.drafts = options.drafts
    this.now = options.now ?? (() => new Date())
    this.delay = options.saveDelayMs ?? SAVE_DELAY_MS
    this.draftDelay = options.draftDelayMs ?? DRAFT_DELAY_MS
    this.view = this.makeView()
  }

  get path(): VaultPath {
    return this.store.path
  }

  /** The text to show: the file's, or the latest change. */
  getText(): string {
    return this.text
  }

  /** The file as last read or written (for a conflict, the version the changes started from). */
  getFile(): DiskText {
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

  /** A change made by the person. Returns at once: saving happens later and never blocks typing. */
  edit(text: string): void {
    if (this.disposed || text === this.text) return
    this.text = text
    this.version++
    this.scheduleDraft()
    if (this.status.kind === 'conflict' || this.status.kind === 'missing') {
      this.notify()
      return
    }
    if (this.status.kind !== 'saving') this.status = { kind: 'dirty' }
    this.schedule()
    this.notify()
  }

  /**
   * Saves now whatever is unsaved and waits for it. Resolves true when the text present at the
   * call is on disk; false when it could not be saved (conflict, missing file, storage error).
   */
  async flush(): Promise<boolean> {
    if (this.disposed) return !this.unsaved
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
   * with unsaved changes goes to the conflict (unless the disk holds the same text). The notice
   * of this buffer's own write is ignored (the stat is the one the write returned).
   */
  async checkDisk(): Promise<void> {
    for (;;) {
      while (this.running) await this.running
      if (this.disposed) return
      const generation = this.generation
      const known = this.status.kind === 'conflict' ? this.status.theirs.stat : this.file.stat
      let current: DiskText | null
      try {
        current = await this.store.read()
      } catch {
        return
      }
      if (this.isDisposed()) return
      if (this.generation !== generation || this.isRunning()) continue
      if (current === null) {
        if (this.status.kind === 'missing') return
        this.clearTimer()
        this.generation++
        this.status = { kind: 'missing' }
        this.notify()
        return
      }
      if (sameStat(current.stat, known) && this.status.kind !== 'missing') return
      if (!this.unsaved && this.status.kind !== 'conflict') {
        this.reloadFrom(current)
        return
      }
      if (current.text === this.text) {
        this.saved(current, this.version)
      } else {
        this.clearTimer()
        this.generation++
        this.status = { kind: 'conflict', theirs: current }
      }
      this.notify()
      return
    }
  }

  /** Conflict: write my text, as it is now, over the current file. */
  async keepMine(): Promise<void> {
    while (this.running) await this.running
    if (this.disposed || this.status.kind !== 'conflict') return
    const run = this.write(this.status.theirs, this.text, this.version)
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
   * Conflict or missing file: my text as it is now goes to a dated copy beside the file, whose
   * path is returned. In a conflict this buffer then shows the current file, unless it was changed
   * while the copy was written (those changes stay, at the conflict). With the file missing, the
   * buffer has nothing left to save. Throws if the copy cannot be written, changing nothing.
   */
  async keepBoth(): Promise<VaultPath | null> {
    const status = this.status
    if (status.kind !== 'conflict' && status.kind !== 'missing') return null
    const generation = this.generation
    const version = this.version
    const copy = await this.store.copy(this.text, this.now())
    if (this.disposed || this.generation !== generation) return copy
    if (status.kind === 'conflict') {
      if (this.version === version) this.reloadFrom(status.theirs)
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
   * Takes up a change a page that closed left on the device for this file, when nothing here is
   * unsaved: it is shown and saved like a change made here; if the file changed since the draft
   * was made, it meets the conflict instead. False when this buffer has changes of its own.
   */
  async takeDraft(draft: FileDraft): Promise<boolean> {
    while (this.running) await this.running
    if (this.disposed || this.unsaved) return false
    const based = sameStat(draft.base, this.file.stat)
    if (!based) {
      this.file = { ...this.file, stat: draft.base }
      this.generation++
    }
    this.revision++
    this.edit(draft.text)
    if (!based) await this.checkDisk()
    return true
  }

  /** Writes the device copy now, synchronously: the page is being hidden or closed. */
  keepDraftNow(): void {
    if (this.disposed || !this.unsaved) return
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

  /** Read through methods: a dispose or a write can start during any await. */
  private isDisposed(): boolean {
    return this.disposed
  }

  private isRunning(): boolean {
    return this.running !== null
  }

  // ---- saving -------------------------------------------------------------------------------

  private canSave(): boolean {
    const kind = this.status.kind
    return !this.disposed && kind !== 'conflict' && kind !== 'missing'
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
    const text = this.text
    // The text is what the file holds (a change undone): nothing to write.
    if (text === this.file.text) {
      this.saved(this.file, version)
      this.notify()
      return
    }
    await this.write(this.file, text, version)
  }

  /** Writes `text` over `base` and applies the outcome, unless the buffer moved on meanwhile. */
  private async write(base: DiskText, text: string, version: number): Promise<void> {
    const generation = this.generation
    this.status = { kind: 'saving' }
    this.notify()
    let result
    try {
      result = await this.store.save(text, base)
    } catch (error) {
      if (this.disposed || this.generation !== generation) return
      this.status = { kind: 'error', code: errorCode(error) }
      this.notify()
      return
    }
    if (this.disposed || this.generation !== generation) return
    switch (result.status) {
      case 'saved':
        this.savedAt = this.now()
        this.saved(result.file, version)
        break
      case 'conflict':
        this.clearTimer()
        this.generation++
        this.status = { kind: 'conflict', theirs: result.theirs }
        break
      case 'missing':
        this.clearTimer()
        this.generation++
        this.status = { kind: 'missing' }
        break
    }
    this.notify()
  }

  /** The file now holds the text as it was at `version`. */
  private saved(file: DiskText, version: number): void {
    if (file !== this.file) this.generation++
    this.file = file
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
  private reloadFrom(current: DiskText): void {
    this.clearTimer()
    this.generation++
    this.version++
    this.savedVersion = this.version
    this.dropDraft()
    this.file = current
    this.text = current.text
    this.revision++
    this.status = { kind: 'saved' }
    this.notify()
  }

  // ---- device copy --------------------------------------------------------------------------

  private scheduleDraft(): void {
    if (this.drafts === null || this.draftTimer !== null) return
    this.draftTimer = setTimeout(() => {
      this.draftTimer = null
      if (this.disposed || !this.unsaved) return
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
        path: this.path,
        base: this.file.stat,
        text: this.text,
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
    if (this.drafts !== null) this.drafts.remove(this.path)
    this.draft = { kind: 'none' }
  }

  // ---- notifying ----------------------------------------------------------------------------

  private makeView(): BufferView {
    return {
      path: this.path,
      status: this.status,
      unsaved: this.unsaved,
      draft: this.draft,
      revision: this.revision,
      savedAt: this.savedAt,
    }
  }

  private notify(): void {
    const next = this.makeView()
    const previous = this.view
    const same =
      previous.status === next.status &&
      previous.unsaved === next.unsaved &&
      previous.draft.kind === next.draft.kind &&
      previous.revision === next.revision &&
      previous.savedAt === next.savedAt
    if (same) return
    this.view = next
    for (const listener of [...this.listeners]) listener()
  }
}

/**
 * Opens a file from a draft left by a page that closed with unsaved changes. When the file is as
 * the draft found it, the draft becomes a pending change; when the file changed, the buffer starts
 * at the conflict; when the file is gone, at the missing flow.
 */
export async function recoverFileBuffer(
  store: TextFileStore,
  draft: FileDraft,
  options: FileBufferOptions,
): Promise<FileBuffer> {
  const current = await store.read()
  if (current !== null && sameStat(current.stat, draft.base)) {
    const buffer = new FileBuffer(store, current, options)
    buffer.edit(draft.text)
    return buffer
  }
  // The closest file to compare against; the original text is not kept in the draft.
  const base: DiskText = { text: current?.text ?? '', stat: draft.base }
  const buffer = new FileBuffer(store, base, options)
  buffer.edit(draft.text)
  await buffer.checkDisk()
  return buffer
}
