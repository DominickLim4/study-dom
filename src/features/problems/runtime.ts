import { VaultFsError, type RecoveryStore, type VaultFS, type VaultPath } from '@/platform/types'
import { TESTS_FILE, pathKey, type AttemptInput, type RecordResult } from '@/vault'
import {
  createFileDrafts,
  fileDraftKey,
  parseFileDraft,
  type FileDraft,
  type FileDrafts,
} from './buffer/drafts'
import { FileBuffer, recoverFileBuffer, type FileBufferOptions } from './buffer/file-buffer'
import { testsFileStore, textFileStore, type TextFileStore } from './buffer/stores'

// The problem files open in this page: one buffer per file (a solution, a tests.json), shared by
// whoever shows it. Keeps them in step with the vault, saves them when the page hides, registers
// them with the session so other writers flush them first, and takes up changes a closed page left
// on the device. Also the one place that records attempts, through what the app hands in.

export interface ProblemsRuntimeOptions {
  fs: VaultFS
  /** This page's recovery store for the vault; null where there is none. */
  recovery: RecoveryStore | null
  registerPendingWrite: (path: VaultPath, flush: () => Promise<boolean>) => () => void
  /** Writes an attempt to the event log (through the device's outbox); the app owns both. */
  recordAttempt: (input: AttemptInput) => Promise<RecordResult>
  now?: () => Date
}

export type ProblemsNotice =
  /** A change left by a closed page was saved. */
  | { kind: 'recovered'; path: VaultPath }
  /** A change left by a closed page met a changed or missing file: it waits in the file. */
  | { kind: 'recovery-needs-you'; path: VaultPath }

interface Entry {
  buffer: FileBuffer
  users: number
  stopPending: () => void
}

/** 'problems/<slug>/tests.json' → 'problems/<slug>'; null for any other path. */
function testsDirOf(path: VaultPath): VaultPath | null {
  const parts = path.split('/')
  if (parts.length !== 3 || pathKey(parts[2] ?? '') !== pathKey(TESTS_FILE)) return null
  return parts.slice(0, 2).join('/')
}

export class ProblemsRuntime {
  readonly fs: VaultFS
  readonly recordAttempt: (input: AttemptInput) => Promise<RecordResult>
  private readonly entries = new Map<string, Entry>()
  private readonly opening = new Map<string, Promise<FileBuffer>>()
  private readonly holders = new Map<string, symbol>()
  private readonly drafts: FileDrafts | null
  private readonly listeners = new Set<(notice: ProblemsNotice) => void>()
  private readonly stopWatching: () => void
  private readonly stopPage: () => void
  private disposed = false

  constructor(private readonly options: ProblemsRuntimeOptions) {
    this.fs = options.fs
    this.recordAttempt = options.recordAttempt
    this.drafts = options.recovery === null ? null : createFileDrafts(options.recovery)
    this.stopWatching = options.fs.watch((paths) => {
      this.onVaultChange(paths)
    })
    this.stopPage = this.watchPage()
  }

  onNotice(listener: (notice: ProblemsNotice) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * One screen per problem at a time: true when `holder` may show the problem in `dir` (it is
   * free, or already held by `holder`).
   */
  claim(dir: VaultPath, holder: symbol): boolean {
    const key = pathKey(dir)
    const current = this.holders.get(key)
    if (current !== undefined && current !== holder) return false
    this.holders.set(key, holder)
    return true
  }

  unclaim(dir: VaultPath, holder: symbol): void {
    const key = pathKey(dir)
    if (this.holders.get(key) === holder) this.holders.delete(key)
  }

  /**
   * The buffer of `path`, a solution file or a tests.json, for one more user (pair with
   * `release`). A draft this page holds for the file (left by a page that closed) is taken up.
   * Throws what reading throws; VaultFsError('not-found') when the file is gone.
   */
  async open(path: VaultPath): Promise<FileBuffer> {
    const key = pathKey(path)
    const existing = this.entries.get(key)
    if (existing !== undefined) {
      existing.users++
      return existing.buffer
    }
    let pending = this.opening.get(key)
    if (pending === undefined) {
      pending = this.load(path)
      this.opening.set(key, pending)
      void pending.then(
        () => this.opening.delete(key),
        () => this.opening.delete(key),
      )
    }
    const buffer = await pending
    const entry = this.entries.get(key)
    if (entry === undefined) throw new Error('the problems of this vault were closed')
    entry.users++
    return buffer
  }

  /**
   * One user less for `buffer`. Its changes are saved; a buffer nobody uses and nothing left to
   * save is forgotten. One that cannot be saved (conflict, missing file, storage error) stays,
   * with its device copy, for when the file is opened again.
   */
  async release(buffer: FileBuffer): Promise<void> {
    const key = pathKey(buffer.path)
    const entry = this.entries.get(key)
    if (entry?.buffer !== buffer) return
    entry.users = Math.max(0, entry.users - 1)
    const clean = await buffer.flush()
    if (clean && this.entries.get(key) === entry && entry.users === 0) this.forget(key, entry)
  }

  /** Saves every open file; resolves false when something stays unsaved. */
  async flushAll(): Promise<boolean> {
    const results = await Promise.all(
      [...this.entries.values()].map((entry) => entry.buffer.flush()),
    )
    return results.every(Boolean)
  }

  /**
   * Takes up the drafts of pages that closed: saved when their file is as they found it,
   * otherwise kept for when the file is opened (and announced). Safe to call again.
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
      let draft: FileDraft
      try {
        draft = parseFileDraft(entry.value)
      } catch {
        continue // unreadable: left on the device, never deleted
      }
      const key = pathKey(draft.path)
      const open = this.entries.get(key)
      let buffer: FileBuffer
      if (open !== undefined) {
        if (!(await open.buffer.takeDraft(draft))) continue
        buffer = open.buffer
      } else {
        try {
          buffer = await recoverFileBuffer(this.storeFor(draft.path), draft, this.bufferOptions())
        } catch {
          continue
        }
        if (this.isDisposed() || this.entries.has(key)) {
          buffer.dispose()
          continue
        }
        this.adopt(buffer, 0)
      }
      if (entry.key !== fileDraftKey(buffer.path) && buffer.getView().draft.kind !== 'failed') {
        this.drafts.forget(entry.key)
      }
      const kind = buffer.getView().status.kind
      if (kind !== 'conflict' && kind !== 'missing' && (await buffer.flush())) {
        this.notice({ kind: 'recovered', path: buffer.path })
        const adopted = this.entries.get(key)
        if (adopted?.users === 0) this.forget(key, adopted)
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

  private storeFor(path: VaultPath): TextFileStore {
    const dir = testsDirOf(path)
    return dir === null ? textFileStore(this.fs, path) : testsFileStore(this.fs, dir)
  }

  private bufferOptions(): FileBufferOptions {
    return {
      drafts: this.drafts,
      ...(this.options.now === undefined ? {} : { now: this.options.now }),
    }
  }

  private async load(path: VaultPath): Promise<FileBuffer> {
    const store = this.storeFor(path)
    const draft = this.draftFor(path)
    let buffer: FileBuffer
    if (draft !== null) {
      buffer = await recoverFileBuffer(store, draft.draft, this.bufferOptions())
      if (draft.key !== fileDraftKey(buffer.path)) this.drafts?.forget(draft.key)
    } else {
      const file = await store.read()
      if (file === null) {
        throw new VaultFsError('not-found', path)
      }
      buffer = new FileBuffer(store, file, this.bufferOptions())
    }
    if (this.isDisposed()) {
      buffer.dispose()
      throw new Error('the problems of this vault were closed')
    }
    this.adopt(buffer, 0)
    return buffer
  }

  private draftFor(path: VaultPath): { key: string; draft: FileDraft } | null {
    if (this.drafts === null) return null
    const key = pathKey(path)
    for (const entry of this.drafts.list()) {
      try {
        const draft = parseFileDraft(entry.value)
        if (pathKey(draft.path) === key) return { key: entry.key, draft }
      } catch {
        // Not readable: left alone.
      }
    }
    return null
  }

  private adopt(buffer: FileBuffer, users: number): void {
    const stopPending = this.options.registerPendingWrite(buffer.path, () => buffer.flush())
    this.entries.set(pathKey(buffer.path), { buffer, users, stopPending })
  }

  private forget(key: string, entry: Entry): void {
    entry.stopPending()
    entry.buffer.dispose()
    this.entries.delete(key)
  }

  private notice(notice: ProblemsNotice): void {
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

  /** Copies unsaved text to the device and saves it when the page hides or closes. */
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

export function createProblemsRuntime(options: ProblemsRuntimeOptions): ProblemsRuntime {
  return new ProblemsRuntime(options)
}
