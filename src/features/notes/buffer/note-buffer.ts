import type { JSONContent } from '@tiptap/core'
import {
  isVaultFsError,
  type Stat,
  type VaultFS,
  type VaultFsErrorCode,
  type VaultPath,
} from '@/platform/types'
import { keepBoth as writeCopy, readNote, saveNoteBody, type NoteFile } from '@/vault'
import { noteSchema } from '@/features/notes/markdown/semantic'
import { openNote, saveNote, type NoteSnapshot } from '@/features/notes/markdown/preserve'
import { parseDraft, type DraftStore } from './drafts'

// The save pipeline of one open note, kept apart from the editor and from React so that its
// guarantees can be tested on their own:
// - nothing is written unless the document changed and its text differs from the file
//   (opening, scrolling or selecting never writes);
// - one write at a time; edits made during a write are saved after it, from the latest document;
// - every write is conditional on the file being as it was read (saveNoteBody, ifUnchanged), so
//   a change made elsewhere is never overwritten: it stops automatic saving at a conflict;
// - storage errors keep the text unsaved and visible, and saving is tried again later;
// - while text is unsaved, a copy of it sits in the device's recovery store (see drafts.ts).

export const SAVE_DELAY_MS = 600

export type SaveErrorCode = VaultFsErrorCode | 'unexpected'

export type SaveStatus =
  /** The file holds the document. */
  | { kind: 'saved' }
  /** Edited; a save is scheduled. */
  | { kind: 'dirty' }
  | { kind: 'saving' }
  /** The file changed elsewhere; automatic saving stops until one of the three choices. */
  | { kind: 'conflict'; theirs: NoteFile }
  /** The file is gone (deleted or moved elsewhere). */
  | { kind: 'missing' }
  /** The last save failed; the text is kept and saving is tried again on the next edit or flush. */
  | { kind: 'error'; code: SaveErrorCode }

export type DraftState =
  | { kind: 'none' }
  | { kind: 'kept' }
  /** The device refused the copy: unsaved text is only in this page until it is saved. */
  | { kind: 'failed'; code: 'quota' | 'unavailable' }

/** What the screen shows; changes only when one of these does, not on every keystroke. */
export interface BufferView {
  path: VaultPath
  status: SaveStatus
  /** The document holds edits the file does not have. */
  unsaved: boolean
  draft: DraftState
  /** Increases whenever the document is replaced from the file: the editor shows the new one. */
  revision: number
  savedAt: Date | null
}

export interface BufferState extends BufferView {
  /** The file as last read or written; for a conflict, the version the edits started from. */
  note: NoteFile
  doc: JSONContent
}

export interface NoteBufferOptions {
  drafts: DraftStore | null
  now?: () => Date
  saveDelayMs?: number
}

function sameStat(a: Stat, b: Stat): boolean {
  return a.size === b.size && a.mtime === b.mtime
}

function errorCode(error: unknown): SaveErrorCode {
  return isVaultFsError(error) ? error.code : 'unexpected'
}

/** The body as the codec reads it: line breaks are LF (the vault writes LF anyway). */
function sourceOf(body: string): string {
  return body.replace(/\r\n?/g, '\n')
}

function docFromBody(body: string): JSONContent {
  return openNote(sourceOf(body)).doc
}

export class NoteBuffer {
  private note: NoteFile
  private doc: JSONContent
  private status: SaveStatus = { kind: 'saved' }
  private draft: DraftState = { kind: 'none' }
  private revision = 0
  private savedAt: Date | null = null
  /** Increases on every edit; `savedVersion` is the version the file is known to hold. */
  private version = 0
  private savedVersion = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  private wantSave = false
  private disposed = false
  private snapshot: { source: string; value: NoteSnapshot } | null = null
  private view: BufferView
  private readonly listeners = new Set<() => void>()
  private readonly now: () => Date
  private readonly delay: number

  constructor(
    private readonly fs: VaultFS,
    note: NoteFile,
    doc: JSONContent,
    private readonly drafts: DraftStore | null,
    options: NoteBufferOptions,
  ) {
    this.note = note
    this.doc = doc
    this.now = options.now ?? (() => new Date())
    this.delay = options.saveDelayMs ?? SAVE_DELAY_MS
    this.view = this.makeView()
  }

  get path(): VaultPath {
    return this.note.path
  }

  getState(): BufferState {
    return { ...this.view, note: this.note, doc: this.doc }
  }

  /** Stable between changes, for useSyncExternalStore. */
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
   * A real change of the document, from the editor. Returns at once: saving happens later, and
   * never blocks typing.
   */
  edit(doc: JSONContent): void {
    if (this.isDisposed()) return
    this.doc = doc
    this.version++
    this.keepDraft()
    if (this.status.kind === 'conflict' || this.status.kind === 'missing') {
      this.notify()
      return
    }
    if (this.status.kind === 'saved') this.status = { kind: 'dirty' }
    this.schedule()
    this.notify()
  }

  /**
   * Saves now whatever is unsaved and waits for it. Resolves true when the text present at the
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

  /** The Markdown body my version would be saved as. */
  mine(): string {
    return saveNote(this.doc, this.snapshotOf(this.note.body))
  }

  /**
   * The file may have changed elsewhere: a buffer with nothing unsaved shows the new version, one
   * with unsaved text goes to the conflict. The notice of this page's own write is ignored.
   */
  async checkDisk(): Promise<void> {
    if (this.running) await this.running
    if (this.isDisposed()) return
    const known = this.status.kind === 'conflict' ? this.status.theirs.stat : this.note.stat
    let stat: Stat | null
    try {
      stat = await this.fs.stat(this.note.path)
    } catch {
      return
    }
    if (this.isDisposed() || (stat !== null && sameStat(stat, known))) return
    let current: NoteFile | null = null
    if (stat !== null) {
      try {
        current = await readNote(this.fs, this.note.path)
      } catch (error) {
        if (!isVaultFsError(error, 'not-found')) return
      }
    }
    if (this.isDisposed()) return
    if (current === null) {
      this.clearTimer()
      this.status = { kind: 'missing' }
      this.notify()
      return
    }
    if (!this.unsaved && this.status.kind !== 'conflict') {
      this.reload(current)
      return
    }
    this.compareWithDisk(current)
  }

  /** Conflict: write my version over the current file (keeping its frontmatter). */
  async keepMine(): Promise<void> {
    if (this.status.kind !== 'conflict') return
    const theirs = this.status.theirs
    const version = this.version
    const body = this.mine()
    this.status = { kind: 'saving' }
    this.notify()
    let result
    try {
      result = await saveNoteBody(this.fs, theirs, body)
    } catch (error) {
      if (this.isDisposed()) return
      this.status = { kind: 'error', code: errorCode(error) }
      this.notify()
      return
    }
    if (this.isDisposed()) return
    if (result.status === 'saved') this.saved(result.note, version)
    else if (result.status === 'conflict')
      this.status = { kind: 'conflict', theirs: result.current }
    else this.status = { kind: 'missing' }
    this.notify()
  }

  /** Conflict: drop my edits and show the current file. */
  takeTheirs(): Promise<void> {
    if (this.status.kind === 'conflict') this.reload(this.status.theirs)
    return Promise.resolve()
  }

  /**
   * Conflict: my version goes to a dated copy beside the note ('Nome (conflito …).md'), which is
   * returned; this buffer then shows the current file. Missing file: the copy is written and this
   * buffer follows it. Throws if the copy cannot be written, leaving everything as it was.
   */
  async keepBoth(): Promise<NoteFile | null> {
    const status = this.status
    if (status.kind !== 'conflict' && status.kind !== 'missing') return null
    const version = this.version
    const copy = await writeCopy(this.fs, this.note, this.mine(), this.now())
    if (this.isDisposed()) return copy
    if (status.kind === 'conflict') {
      this.dropDraft()
      this.reload(status.theirs)
    } else {
      this.dropDraft()
      this.note = copy
      this.saved(copy, version)
      this.notify()
    }
    return copy
  }

  /** Missing file: writes my text as a copy beside where the note was and follows it. */
  saveCopy(): Promise<NoteFile | null> {
    return this.keepBoth()
  }

  /** Missing file: forgets the unsaved text. The buffer has nothing left to save. */
  discard(): void {
    this.clearTimer()
    this.dropDraft()
    this.savedVersion = this.version
    this.notify()
  }

  /**
   * The note was renamed or moved elsewhere and `note` is it at its new place, holding what this
   * buffer was based on. Unsaved edits are saved there.
   */
  async retarget(note: NoteFile): Promise<void> {
    if (this.running) await this.running
    if (this.isDisposed()) return
    const unsaved = this.unsaved
    this.dropDraft()
    this.note = note
    this.snapshot = null
    if (unsaved) {
      this.keepDraft()
      this.status = { kind: 'dirty' }
      this.schedule()
    } else {
      this.status = { kind: 'saved' }
    }
    this.notify()
  }

  /** Read through a method: a dispose can happen during any await. */
  private isDisposed(): boolean {
    return this.disposed
  }

  dispose(): void {
    this.disposed = true
    this.clearTimer()
    this.listeners.clear()
  }

  // ---- saving -------------------------------------------------------------------------------

  private canSave(): boolean {
    return !this.isDisposed() && this.status.kind !== 'conflict' && this.status.kind !== 'missing'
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

  /** Asks for a save; at most one runs, and a request during it makes it save once more. */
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
    const base = this.note
    let body: string
    try {
      body = saveNote(this.doc, this.snapshotOf(base.body))
    } catch {
      this.status = { kind: 'error', code: 'unexpected' }
      this.notify()
      return
    }
    // The document reads as the file does: nothing to write (a CRLF note stays CRLF).
    if (body === sourceOf(base.body)) {
      this.saved(base, version)
      this.notify()
      return
    }
    this.status = { kind: 'saving' }
    this.notify()
    let result
    try {
      result = await saveNoteBody(this.fs, base, body)
    } catch (error) {
      if (this.isDisposed()) return
      this.status = { kind: 'error', code: errorCode(error) }
      this.notify()
      return
    }
    if (this.isDisposed()) return
    switch (result.status) {
      case 'saved':
        this.savedAt = this.now()
        this.saved(result.note, version)
        break
      case 'conflict':
        this.clearTimer()
        this.status = { kind: 'conflict', theirs: result.current }
        break
      case 'missing':
        this.clearTimer()
        this.status = { kind: 'missing' }
        break
    }
    this.notify()
  }

  /** The file now holds the document as it was at `version`. */
  private saved(note: NoteFile, version: number): void {
    this.note = note
    this.savedVersion = Math.max(this.savedVersion, version)
    if (this.unsaved) {
      this.status = { kind: 'dirty' }
      // Edits continue on top of what was just written: the copy now starts from there.
      this.keepDraft()
      if (this.timer === null) this.schedule()
    } else {
      this.status = { kind: 'saved' }
      this.dropDraft()
    }
  }

  private reload(note: NoteFile): void {
    this.clearTimer()
    this.note = note
    this.doc = docFromBody(note.body)
    this.version++
    this.savedVersion = this.version
    this.revision++
    this.status = { kind: 'saved' }
    this.dropDraft()
    this.notify()
  }

  /** Unsaved text met a different file: the same text means it was saved after all. */
  private compareWithDisk(current: NoteFile): void {
    let mine: string | null = null
    try {
      mine = this.mine()
    } catch {
      // Compared as different below.
    }
    if (mine !== null && sourceOf(mine) === sourceOf(current.body)) {
      this.saved(current, this.version)
    } else {
      this.clearTimer()
      this.status = { kind: 'conflict', theirs: current }
    }
    this.notify()
  }

  private snapshotOf(body: string): NoteSnapshot {
    const source = sourceOf(body)
    if (this.snapshot?.source !== source) {
      this.snapshot = { source, value: openNote(source).snapshot }
    }
    return this.snapshot.value
  }

  // ---- device copy --------------------------------------------------------------------------

  private keepDraft(): void {
    if (this.drafts === null) return
    try {
      this.drafts.write({
        v: 1,
        path: this.note.path,
        base: this.note.stat,
        frontmatterRaw: this.note.frontmatterRaw,
        doc: this.doc,
        at: this.now().toISOString(),
      })
      this.draft = { kind: 'kept' }
    } catch (error) {
      this.draft = {
        kind: 'failed',
        code: isVaultFsError(error, 'quota') ? 'quota' : 'unavailable',
      }
    }
  }

  private dropDraft(): void {
    if (this.drafts !== null) this.drafts.remove(this.note.path)
    this.draft = { kind: 'none' }
  }

  // ---- notifying ----------------------------------------------------------------------------

  private makeView(): BufferView {
    return {
      path: this.note.path,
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
      previous.path === next.path &&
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

/** Opens the note at `path` for editing. Reads only; throws what reading throws. */
export async function openNoteBuffer(
  fs: VaultFS,
  path: VaultPath,
  options: NoteBufferOptions,
): Promise<NoteBuffer> {
  const note = await readNote(fs, path)
  return new NoteBuffer(fs, note, docFromBody(note.body), options.drafts, options)
}

/**
 * Opens a note from a draft left by a page that closed with unsaved text. When the file is as the
 * draft found it, the draft becomes a pending edit (saved by the normal pipeline); when the file
 * changed, the buffer starts at the conflict; when the file is gone, at the missing flow. Throws
 * if `value` is not a draft this version can read.
 */
export async function recoverNoteBuffer(
  fs: VaultFS,
  value: string,
  options: NoteBufferOptions,
): Promise<NoteBuffer> {
  const draft = parseDraft(value)
  // The document must fit the editor schema, or it could not be shown or saved.
  noteSchema().nodeFromJSON(draft.doc).check()
  let current: NoteFile | null = null
  try {
    current = await readNote(fs, draft.path)
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
  if (current !== null && sameStat(current.stat, draft.base)) {
    const buffer = new NoteBuffer(fs, current, docFromBody(current.body), options.drafts, options)
    buffer.edit(draft.doc)
    return buffer
  }
  const base: NoteFile = {
    path: draft.path,
    frontmatterRaw: draft.frontmatterRaw,
    // The closest text to compare against; the original is not kept in the draft.
    body: current?.body ?? '',
    stat: draft.base,
  }
  const buffer = new NoteBuffer(fs, base, docFromBody(base.body), options.drafts, options)
  buffer.edit(draft.doc)
  await buffer.checkDisk()
  return buffer
}
