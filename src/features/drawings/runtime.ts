import type { RecoveryStore, VaultFS, VaultPath } from '@/platform/types'
import { createDrawing, pathKey, readDrawing, type DrawingFile } from '@/vault'
import {
  createDrawingDrafts,
  drawingDraftKey,
  parseDrawingDraft,
  type DrawingDraft,
  type DrawingDrafts,
} from './buffer/drafts'
import { DrawingBuffer, recoverDrawingBuffer } from './buffer/drawing-buffer'

// The drawings open in this page: one buffer per drawing, shared by nothing else (a drawing shows
// in one pane at a time). Keeps them in step with the vault (changes made elsewhere), saves them
// when the page hides, registers them with the session so other writers flush them first, and
// recovers changes a closed page left on the device. Nothing here loads Excalidraw.

export interface DrawingsRuntimeOptions {
  fs: VaultFS
  /** This page's recovery store for the vault; null where there is none. */
  recovery: RecoveryStore | null
  registerPendingWrite: (path: VaultPath, flush: () => Promise<boolean>) => () => void
  now?: () => Date
}

export type DrawingNotice =
  /** A change left by a closed page was saved. */
  | { kind: 'recovered'; path: VaultPath }
  /** A change left by a closed page met a changed or missing file: it waits in the drawing. */
  | { kind: 'recovery-needs-you'; path: VaultPath }

interface Entry {
  buffer: DrawingBuffer
  /** The screen showing it; another screen asking for it is told where it is. */
  holder: symbol | null
  stopPending: () => void
}

export type OpenResult =
  | { kind: 'open'; buffer: DrawingBuffer }
  /** Another pane of this page shows the drawing. */
  | { kind: 'elsewhere' }

export class DrawingsRuntime {
  private readonly entries = new Map<string, Entry>()
  private readonly drafts: DrawingDrafts | null
  private readonly stopWatching: () => void
  private readonly stopPage: () => void
  private readonly listeners = new Set<(notice: DrawingNotice) => void>()
  private disposed = false

  constructor(private readonly options: DrawingsRuntimeOptions) {
    this.drafts = options.recovery === null ? null : createDrawingDrafts(options.recovery)
    this.stopWatching = options.fs.watch((paths) => {
      this.onVaultChange(paths)
    })
    this.stopPage = this.watchPage()
  }

  onNotice(listener: (notice: DrawingNotice) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * The buffer of `path` for the screen `holder`. A draft this page holds for the drawing (left by
   * a page that closed) is taken up. Throws what reading throws (VaultFsError, DrawingFormatError).
   */
  async open(path: VaultPath, holder: symbol): Promise<OpenResult> {
    const key = pathKey(path)
    const existing = this.entries.get(key)
    if (existing !== undefined) {
      if (existing.holder !== null && existing.holder !== holder) return { kind: 'elsewhere' }
      existing.holder = holder
      return { kind: 'open', buffer: existing.buffer }
    }
    const draft = this.draftFor(path)
    let buffer: DrawingBuffer
    if (draft !== null) {
      buffer = await recoverDrawingBuffer(this.options.fs, draft.value, this.bufferOptions())
      if (draft.key !== drawingDraftKey(buffer.path) && buffer.getView().draft.kind !== 'failed') {
        this.drafts?.forget(draft.key)
      }
    } else {
      const file: DrawingFile = await readDrawing(this.options.fs, path)
      buffer = new DrawingBuffer(this.options.fs, file, this.bufferOptions())
    }
    if (this.isDisposed()) {
      buffer.dispose()
      throw new Error('the drawings of this vault were closed')
    }
    // Opened twice at once: the first one wins.
    const raced = this.entries.get(key)
    if (raced !== undefined) {
      buffer.dispose()
      return this.open(path, holder)
    }
    this.adopt(buffer, holder)
    return { kind: 'open', buffer }
  }

  /**
   * The screen `holder` no longer shows `path`. Its changes are saved; a buffer that cannot be
   * saved (conflict, missing file, storage error) stays here, with its device copy, for when the
   * drawing is opened again.
   */
  async release(path: VaultPath, holder: symbol): Promise<void> {
    const key = pathKey(path)
    const entry = this.entries.get(key)
    if (entry?.holder !== holder) return
    entry.holder = null
    const clean = await entry.buffer.flush()
    // Read again: another screen may have taken the drawing while it was saved.
    if (clean && this.unheld(key, entry)) this.forget(key, entry)
  }

  /** Creates an empty drawing in `dir` (drawings/ by default) and returns its path. */
  async create(dir?: VaultPath): Promise<VaultPath> {
    return (await createDrawing(this.options.fs, dir)).path
  }

  /** Saves every open drawing; resolves false when something stays unsaved. */
  async flushAll(): Promise<boolean> {
    const results = await Promise.all(
      [...this.entries.values()].map((entry) => entry.buffer.flush()),
    )
    return results.every(Boolean)
  }

  /**
   * Takes up the drawing drafts of pages that closed: saved when their file is as they found it,
   * otherwise kept for when the drawing is opened (and announced). Safe to call again.
   */
  async recover(): Promise<void> {
    if (this.drafts === null || this.options.recovery === null) return
    try {
      await this.options.recovery.adoptOrphans()
    } catch {
      // Leftovers stay on the device for the next try.
    }
    for (const entry of this.drafts.list()) {
      if (this.isDisposed()) return
      let draft: DrawingDraft
      try {
        draft = parseDrawingDraft(entry.value)
      } catch {
        continue // unreadable: left on the device, never deleted
      }
      const key = pathKey(draft.path)
      const open = this.entries.get(key)
      let buffer: DrawingBuffer
      if (open !== undefined) {
        // Shown here already (a pane restored on it): it takes the change only if it has none of
        // its own; otherwise the draft waits on the device.
        if (!(await open.buffer.takeDraft(draft))) continue
        buffer = open.buffer
      } else {
        try {
          buffer = await recoverDrawingBuffer(this.options.fs, entry.value, this.bufferOptions())
        } catch {
          continue
        }
        if (this.isDisposed() || this.entries.has(key)) {
          buffer.dispose()
          continue
        }
        this.adopt(buffer, null)
      }
      if (entry.key !== drawingDraftKey(buffer.path) && buffer.getView().draft.kind !== 'failed') {
        this.drafts.forget(entry.key)
      }
      const kind = buffer.getView().status.kind
      if (kind !== 'conflict' && kind !== 'missing' && (await buffer.flush())) {
        this.notice({ kind: 'recovered', path: buffer.path })
        const adopted = this.entries.get(key)
        if (adopted !== undefined && this.unheld(key, adopted)) this.forget(key, adopted)
      } else {
        this.notice({ kind: 'recovery-needs-you', path: buffer.path })
      }
    }
  }

  dispose(): void {
    this.disposed = true
    this.stopWatching()
    this.stopPage()
    for (const [key, entry] of this.entries) this.forget(key, entry)
    this.listeners.clear()
  }

  /** Read through a method: a dispose can happen during any await. */
  private isDisposed(): boolean {
    return this.disposed
  }

  /** The entry is still the one for `key` and no screen shows it. */
  private unheld(key: string, entry: Entry): boolean {
    return this.entries.get(key) === entry && entry.holder === null
  }

  private bufferOptions() {
    return {
      drafts: this.drafts,
      ...(this.options.now === undefined ? {} : { now: this.options.now }),
    }
  }

  private draftFor(path: VaultPath): { key: string; value: string } | null {
    if (this.drafts === null) return null
    const key = pathKey(path)
    for (const entry of this.drafts.list()) {
      try {
        if (pathKey(parseDrawingDraft(entry.value).path) === key) return entry
      } catch {
        // Not readable: left alone.
      }
    }
    return null
  }

  private adopt(buffer: DrawingBuffer, holder: symbol | null): void {
    const stopPending = this.options.registerPendingWrite(buffer.path, () => buffer.flush())
    this.entries.set(pathKey(buffer.path), { buffer, holder, stopPending })
  }

  private forget(key: string, entry: Entry): void {
    entry.stopPending()
    entry.buffer.dispose()
    this.entries.delete(key)
  }

  private notice(notice: DrawingNotice): void {
    for (const listener of [...this.listeners]) listener(notice)
  }

  private onVaultChange(paths: VaultPath[]): void {
    for (const entry of this.entries.values()) {
      const key = pathKey(entry.buffer.path)
      const touched = paths.some((path) => {
        const changed = pathKey(path)
        return changed === '' || changed === key || key.startsWith(`${changed}/`)
      })
      if (touched) void entry.buffer.checkDisk()
    }
  }

  /** Copies unsaved scenes to the device and saves them when the page hides or closes. */
  private watchPage(): () => void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined
    // The device copy is written synchronously first: a save started while the page closes
    // never finishes (measured for the notes), the copy does.
    const hide = () => {
      for (const entry of this.entries.values()) {
        entry.buffer.keepDraftNow()
        void entry.buffer.flush()
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hide()
    }
    window.addEventListener('pagehide', hide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', hide)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }
}

export function createDrawingsRuntime(options: DrawingsRuntimeOptions): DrawingsRuntime {
  return new DrawingsRuntime(options)
}
