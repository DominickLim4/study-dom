import type { JSONContent } from '@tiptap/core'
import {
  isVaultFsError,
  type Stat,
  type VaultFS,
  type VaultFsErrorCode,
  type VaultPath,
} from '@/platform/types'
import {
  applyFrontmatterEdits,
  keepBoth as writeCopy,
  readNote,
  saveNoteBody,
  frontmatterYamlOf,
  setFrontmatterKey,
  setFrontmatterYaml,
  type FrontmatterEditResult,
  type FrontmatterValue,
  type FrontmatterEdits,
  type NoteFile,
  type TextEdit,
} from '@/vault'
import { parseMarkdown } from '@/features/notes/markdown/codec'
import { noteSchema } from '@/features/notes/markdown/semantic'
import {
  openNote,
  saveNote,
  saveWithReport,
  type NoteSnapshot,
  type OpenedNote,
  type SaveReport,
} from '@/features/notes/markdown/preserve'
import { parseDraft, type DraftStore } from './drafts'

// The save pipeline of one open note, kept apart from the editor and from React so that its
// guarantees can be tested on their own:
// - nothing is written unless the document changed and its text differs from the file
//   (opening, scrolling or selecting never writes);
// - one write at a time; edits made during a write are saved after it, from the latest document;
// - every write is conditional on the file being as it was read (saveNoteBody, ifUnchanged), so
//   a change made elsewhere is never overwritten: it stops automatic saving at a conflict;
// - storage errors keep the text unsaved and visible, and saving is tried again later;
// - while text is unsaved, a copy of it sits in the device's recovery store (see drafts.ts);
// - an answer from the disk is applied only to the buffer it was asked for: the path and the
//   generation (which moves whenever the file this buffer stands on is replaced or decided) are
//   compared when the answer arrives, not when it was asked;
// - typing is never refused: in a conflict or with the file gone, edits are kept and copied to
//   the device, and only saving waits for the person's choice;
// - a change of one frontmatter key (setFrontmatterKey) is an edit like typing: it is pending
//   until saved, goes to the device copy, waits at a conflict, and is written with the body in
//   the same conditional write, touching only that key's line.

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
  /**
   * The note's frontmatter as it reads with the pending key changes: the file's block with them
   * applied, or null when there is none.
   */
  frontmatter: string | null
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

/** The editor document of a note body, as the codec reads it. */
export function docFromBody(body: string): JSONContent {
  return parseMarkdown(sourceOf(body))
}

/** A note body opened for editing: its document, and the snapshot its next save starts from. */
function openBody(body: string): OpenedNote {
  return openNote(sourceOf(body))
}

/** Whether `edits` would change the frontmatter of `note`. */
function changesFrontmatter(note: NoteFile, edits: FrontmatterEdits): boolean {
  if (edits.size === 0) return false
  const raw = note.frontmatterRaw ?? ''
  return applyFrontmatterEdits(raw, edits).text !== raw
}

/** The change of the file text that applies `edits`; none without edits. */
function editing(edits: FrontmatterEdits): TextEdit | undefined {
  if (edits.size === 0) return undefined
  return (text) => applyFrontmatterEdits(text, edits).text
}

/** The body to hand the vault: the file's own bytes when the document reads as the file does. */
function bodyOver(base: NoteFile, body: string): string {
  return body === sourceOf(base.body) ? base.body : body
}

/** What an awaited call was asked about. */
interface Asked {
  path: VaultPath
  generation: number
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
  /**
   * Moves whenever the file this buffer stands on changes (a save landing, a reload, a rename, a
   * conflict or a missing file found, a choice applied). An answer asked under another generation
   * is stale.
   */
  private generation = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  private wantSave = false
  private disposed = false
  /**
   * Snapshots of the texts this buffer last opened or wrote, newest first: a save starts from the
   * one of the file it writes over, and the next save from the one of what it wrote, instead of
   * reading the whole note again (a second for a long note).
   */
  private snapshots: { source: string; value: NoteSnapshot }[] = []
  /** Frontmatter keys changed and not saved yet, in the order they were last changed. */
  private readonly edits = new Map<string, string | null>()
  private view: BufferView
  private readonly listeners = new Set<() => void>()
  private readonly now: () => Date
  private readonly delay: number

  constructor(
    private readonly fs: VaultFS,
    note: NoteFile,
    opened: OpenedNote,
    private readonly drafts: DraftStore | null,
    options: NoteBufferOptions,
  ) {
    this.note = note
    this.doc = opened.doc
    this.keepSnapshot(note.body, opened.snapshot)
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
   * Sets one key of the note's frontmatter (null removes it), as an edit: saved with the body by
   * the same pipeline, touching only that key's line. Refused, changing nothing, when the
   * frontmatter cannot be edited line by line (see setFrontmatterKey in the vault).
   */
  setFrontmatterKey(key: string, value: string | null): FrontmatterEditResult {
    return this.setFrontmatterWritten(
      key,
      value,
      setFrontmatterKey(this.frontmatterText(), key, value),
    )
  }

  /**
   * Like setFrontmatterKey, for any text, yes or no, or list of texts (written as one-line YAML by
   * frontmatterYamlOf in the vault).
   */
  setFrontmatterValue(key: string, value: FrontmatterValue | null): FrontmatterEditResult {
    const written = value === null ? null : frontmatterYamlOf(value)
    return this.setFrontmatterWritten(
      key,
      written,
      setFrontmatterYaml(this.frontmatterText(), key, written),
    )
  }

  private setFrontmatterWritten(
    key: string,
    value: string | null,
    result: FrontmatterEditResult,
  ): FrontmatterEditResult {
    if (!result.ok || !result.changed || this.isDisposed()) return result
    // The latest change of a key is applied last.
    this.edits.delete(key)
    this.edits.set(key, value)
    this.version++
    this.keepDraft()
    if (this.status.kind === 'conflict' || this.status.kind === 'missing') {
      this.notify()
      return result
    }
    if (this.status.kind === 'saved') this.status = { kind: 'dirty' }
    this.schedule()
    this.notify()
    return result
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
    // An answer that arrives after the buffer moved on is dropped and the disk is asked again,
    // about the file the buffer stands on now.
    for (;;) {
      if (this.running) await this.idle()
      if (this.isDisposed()) return
      const asked = this.ask()
      const known = this.status.kind === 'conflict' ? this.status.theirs.stat : this.note.stat
      let stat: Stat | null
      try {
        stat = await this.fs.stat(asked.path)
      } catch {
        return
      }
      if (this.isStale(asked)) continue
      if (stat !== null && sameStat(stat, known)) return
      let current: NoteFile | null = null
      if (stat !== null) {
        try {
          current = await readNote(this.fs, asked.path)
        } catch (error) {
          if (!isVaultFsError(error, 'not-found')) return
        }
      }
      if (this.isStale(asked)) continue
      if (current === null) {
        this.clearTimer()
        this.generation++
        this.status = { kind: 'missing' }
        this.notify()
        return
      }
      // Evaluated now: an edit made while the disk answered turns a reload into a comparison.
      if (!this.unsaved && this.status.kind !== 'conflict') {
        this.reload(current)
        return
      }
      this.compareWithDisk(current)
      return
    }
  }

  /**
   * Conflict: write my version, as it is now, over the current file (keeping its frontmatter).
   * Runs as the buffer's one write, so a disk check waits for it.
   */
  async keepMine(): Promise<void> {
    if (this.running) await this.idle()
    if (this.isDisposed() || this.status.kind !== 'conflict') return
    const run = this.writeMine(this.status.theirs)
    this.running = run
    try {
      await run
    } finally {
      if (this.running === run) this.running = null
    }
  }

  /** Conflict: drop my edits, as they are now, and show the current file. */
  takeTheirs(): Promise<void> {
    if (this.status.kind === 'conflict') this.reload(this.status.theirs)
    return Promise.resolve()
  }

  /**
   * Conflict: my version as it is now goes to a dated copy beside the note ('Nome (conflito
   * …).md'), which is returned; this buffer then shows the current file, unless it was edited
   * while the copy was written (those edits stay, at the conflict). Missing file: the copy is
   * written and this buffer follows it. Throws if the copy cannot be written, leaving everything
   * as it was.
   */
  async keepBoth(): Promise<NoteFile | null> {
    const status = this.status
    if (status.kind !== 'conflict' && status.kind !== 'missing') return null
    const asked = this.ask()
    const version = this.version
    const edits = new Map(this.edits)
    const copy = await writeCopy(this.fs, this.note, this.mine(), this.now(), editing(edits))
    // The copy exists either way; the buffer follows the choice only if it is where it was.
    if (this.isStale(asked)) return copy
    if (status.kind === 'conflict') {
      if (this.version !== version) return copy
      this.dropDraft()
      this.reload(status.theirs)
    } else {
      this.dropDraft()
      this.forgetEdits(edits)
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
    this.edits.clear()
    this.generation++
    this.savedVersion = this.version
    this.notify()
  }

  /**
   * The note was renamed or moved elsewhere and `note` is it at its new place, holding what this
   * buffer was based on. Unsaved edits are saved there.
   */
  async retarget(note: NoteFile): Promise<void> {
    if (this.running) await this.idle()
    if (this.isDisposed()) return
    const unsaved = this.unsaved
    this.dropDraft()
    this.note = note
    this.generation++
    this.snapshots = []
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

  private ask(): Asked {
    return { path: this.note.path, generation: this.generation }
  }

  /** The buffer moved on since `asked`: its answer must not be applied. */
  private isStale(asked: Asked): boolean {
    return (
      this.isDisposed() || this.generation !== asked.generation || this.note.path !== asked.path
    )
  }

  /** Waits until no write of the note runs. */
  private async idle(): Promise<void> {
    while (this.running) await this.running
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
    const edits = new Map(this.edits)
    let report: SaveReport
    try {
      report = saveWithReport(this.doc, this.snapshotOf(base.body))
    } catch {
      this.status = { kind: 'error', code: 'unexpected' }
      this.notify()
      return
    }
    const body = report.markdown
    // The next save writes over this text: it starts from the snapshot this one read back.
    if (report.snapshot !== null) this.keepSnapshot(body, report.snapshot)
    // The document reads as the file does: nothing to write (a CRLF note stays CRLF).
    if (body === sourceOf(base.body) && !changesFrontmatter(base, edits)) {
      this.forgetEdits(edits)
      this.saved(base, version)
      this.notify()
      return
    }
    this.status = { kind: 'saving' }
    this.notify()
    await this.write(base, bodyOver(base, body), version, edits)
  }

  /** Conflict: my version over `theirs`; the body is taken now, at the moment of choosing. */
  private async writeMine(theirs: NoteFile): Promise<void> {
    const version = this.version
    const body = this.mine()
    const edits = new Map(this.edits)
    this.status = { kind: 'saving' }
    this.notify()
    await this.write(theirs, bodyOver(theirs, body), version, edits)
  }

  /**
   * Writes `body` over `base` and applies the outcome, unless the buffer moved on meanwhile (a
   * disk check already found what the outcome would tell, or the note went elsewhere).
   */
  private async write(
    base: NoteFile,
    body: string,
    version: number,
    edits: FrontmatterEdits,
  ): Promise<void> {
    const asked = this.ask()
    let result
    try {
      result = await saveNoteBody(this.fs, base, body, editing(edits))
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
        this.forgetEdits(edits)
        this.saved(result.note, version)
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

  /** The file now holds the document as it was at `version`. */
  private saved(note: NoteFile, version: number): void {
    if (note !== this.note) this.generation++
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

  /** The file now holds `written`: those changes are no longer pending, later ones still are. */
  private forgetEdits(written: FrontmatterEdits): void {
    for (const [key, value] of written) {
      if (this.edits.has(key) && this.edits.get(key) === value) this.edits.delete(key)
    }
  }

  /** The frontmatter of the file this buffer stands on, with the pending key changes applied. */
  private frontmatterText(): string {
    const raw = this.note.frontmatterRaw ?? ''
    return this.edits.size === 0 ? raw : applyFrontmatterEdits(raw, this.edits).text
  }

  private reload(note: NoteFile): void {
    this.clearTimer()
    this.generation++
    this.edits.clear()
    this.note = note
    const opened = openBody(note.body)
    this.doc = opened.doc
    this.keepSnapshot(note.body, opened.snapshot)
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
    if (
      mine !== null &&
      sourceOf(mine) === sourceOf(current.body) &&
      !changesFrontmatter(current, this.edits)
    ) {
      this.edits.clear()
      this.saved(current, this.version)
    } else {
      this.clearTimer()
      this.generation++
      this.status = { kind: 'conflict', theirs: current }
    }
    this.notify()
  }

  private snapshotOf(body: string): NoteSnapshot {
    const source = sourceOf(body)
    const kept = this.snapshots.find((entry) => entry.source === source)
    if (kept) return kept.value
    const value = openNote(source).snapshot
    this.keepSnapshot(source, value)
    return value
  }

  /** Remembers the snapshot of a body, keeping the one before it (the file a save writes over). */
  private keepSnapshot(body: string, value: NoteSnapshot): void {
    const source = sourceOf(body)
    const others = this.snapshots.filter((entry) => entry.source !== source)
    this.snapshots = [{ source, value }, ...others.slice(0, 1)]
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
        ...(this.edits.size === 0 ? {} : { frontmatter: [...this.edits] }),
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

  /** Frontmatter changes found in a device copy: pending again, on top of the edit just made. */
  adoptFrontmatterEdits(entries: readonly (readonly [string, string | null])[]): void {
    if (entries.length === 0 || this.isDisposed()) return
    for (const [key, value] of entries) {
      this.edits.delete(key)
      this.edits.set(key, value)
    }
    this.keepDraft()
    this.notify()
  }

  private makeView(): BufferView {
    const frontmatter = this.frontmatterText()
    return {
      path: this.note.path,
      status: this.status,
      unsaved: this.unsaved,
      draft: this.draft,
      revision: this.revision,
      savedAt: this.savedAt,
      frontmatter: frontmatter === '' ? null : frontmatter,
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
      previous.frontmatter === next.frontmatter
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
  return new NoteBuffer(fs, note, openBody(note.body), options.drafts, options)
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
    const buffer = new NoteBuffer(fs, current, openBody(current.body), options.drafts, options)
    buffer.edit(draft.doc)
    buffer.adoptFrontmatterEdits(draft.frontmatter ?? [])
    return buffer
  }
  const base: NoteFile = {
    path: draft.path,
    frontmatterRaw: draft.frontmatterRaw,
    // The closest text to compare against; the original is not kept in the draft.
    body: current?.body ?? '',
    stat: draft.base,
  }
  const buffer = new NoteBuffer(fs, base, openBody(base.body), options.drafts, options)
  buffer.edit(draft.doc)
  buffer.adoptFrontmatterEdits(draft.frontmatter ?? [])
  await buffer.checkDisk()
  return buffer
}
