import {
  isVaultFsError,
  type LocalStore,
  type RecoveryStore,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import {
  createNote,
  dirname,
  joinFrontmatter,
  normalizePath,
  pathKey,
  readNote,
  type NoteFile,
  type VaultIndex,
} from '@/vault'
import {
  createDraftStore,
  draftKey,
  parseDraft,
  type DraftStore,
} from '@/features/notes/buffer/drafts'
import {
  openNoteBuffer,
  recoverNoteBuffer,
  type NoteBuffer,
  type SaveErrorCode,
} from '@/features/notes/buffer/note-buffer'

export const NOTES_DIR = 'notes'
const TABS_KEY = (vaultId: string) => `note-tabs:${vaultId}`

export type BufferEntry =
  | { kind: 'loading' }
  | { kind: 'ready'; buffer: NoteBuffer }
  | { kind: 'failed'; code: SaveErrorCode }

export interface WorkspaceSnapshot {
  /** Open notes, in tab order. */
  tabs: readonly VaultPath[]
  active: VaultPath | null
  entries: ReadonlyMap<VaultPath, BufferEntry>
  /** The tabs saved on this device have been read. */
  restored: boolean
}

export type WorkspaceNotice =
  /** An edit left unsaved by a page that closed was saved now. */
  | { kind: 'recovered'; path: VaultPath }
  /** Such an edit needs a decision: its note changed or is gone. */
  | { kind: 'recovery-needs-you'; path: VaultPath }
  /** A note open in a tab was deleted elsewhere; its tab closed (nothing was unsaved). */
  | { kind: 'closed-gone'; path: VaultPath }
  /** A note open in a tab was renamed or moved elsewhere; the tab followed it. */
  | { kind: 'followed'; from: VaultPath; to: VaultPath }
  /** This page renamed or moved `from` (a note or a folder); the tabs under it followed. */
  | { kind: 'moved'; from: VaultPath; to: VaultPath }
  /** This page deleted something; these tabs closed and `next` is shown instead. */
  | { kind: 'closed'; paths: VaultPath[]; next: VaultPath | null }

export interface NotesWorkspaceOptions {
  vaultId: string
  fs: VaultFS
  /** Device state: the open tabs are remembered per vault. */
  local: LocalStore
  /** This page's recovery store for the vault; null where there is none. */
  recovery: RecoveryStore | null
  index: () => VaultIndex | null
  subscribeIndex: (listener: () => void) => () => void
  registerPendingWrite: (path: VaultPath, flush: () => Promise<boolean>) => () => void
  now?: () => Date
  saveDelayMs?: number
  /** How long to wait for the index to show where a vanished note went. */
  followWaitMs?: number
}

interface Open {
  buffer: NoteBuffer
  /** The frontmatter id, as the index read it, to follow the note if it is renamed elsewhere. */
  id: string | null
  stop: () => void
}

function isWithin(path: VaultPath, changed: VaultPath): boolean {
  if (changed === '') return true
  const key = pathKey(path)
  const target = pathKey(changed)
  return key === target || key.startsWith(`${target}/`)
}

function fileText(note: NoteFile): string {
  return joinFrontmatter(note.frontmatterRaw, note.body)
}

/**
 * The notes open in this page: their tabs (remembered on the device) and their save pipelines.
 * Watches the vault so an open note follows changes made elsewhere, flushes everything when the
 * page is hidden or closed, and recovers edits a closed page left unsaved.
 */
export class NotesWorkspace {
  private tabs: VaultPath[] = []
  private active: VaultPath | null = null
  private entries = new Map<VaultPath, BufferEntry>()
  private readonly open = new Map<VaultPath, Open>()
  private restored = false
  private snapshot: WorkspaceSnapshot
  private readonly listeners = new Set<() => void>()
  private readonly noticeListeners = new Set<(notice: WorkspaceNotice) => void>()
  private readonly drafts: DraftStore | null
  private readonly stopWatching: () => void
  private readonly stopPage: () => void
  private disposed = false
  /** Paths this page is renaming, moving or deleting: their change notices are not checked. */
  private readonly held: VaultPath[] = []

  constructor(private readonly options: NotesWorkspaceOptions) {
    this.drafts = options.recovery === null ? null : createDraftStore(options.recovery)
    this.snapshot = this.makeSnapshot()
    this.stopWatching = options.fs.watch((paths) => {
      this.onVaultChange(paths)
    })
    this.stopPage = this.watchPage()
  }

  // ---- state for the screen -----------------------------------------------------------------

  getSnapshot = (): WorkspaceSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  onNotice(listener: (notice: WorkspaceNotice) => void): () => void {
    this.noticeListeners.add(listener)
    return () => {
      this.noticeListeners.delete(listener)
    }
  }

  // ---- starting -----------------------------------------------------------------------------

  /**
   * Reads the remembered tabs and recovers unsaved edits left by pages that closed. Returns the
   * note that needs a decision first (a recovered edit that met a change), if any.
   */
  async start(): Promise<{ attention: VaultPath | null }> {
    let saved: { tabs?: unknown; active?: unknown } | undefined
    try {
      saved = await this.options.local.get<{ tabs?: unknown; active?: unknown }>(
        TABS_KEY(this.options.vaultId),
      )
    } catch {
      saved = undefined
    }
    if (this.isDisposed()) return { attention: null }
    const tabs = Array.isArray(saved?.tabs) ? saved.tabs : []
    for (const tab of tabs) {
      if (typeof tab !== 'string') continue
      try {
        const path = normalizePath(tab)
        if (!this.tabs.includes(path)) this.tabs.push(path)
      } catch {
        // A path this version cannot read is dropped from the tabs.
      }
    }
    if (typeof saved?.active === 'string' && this.tabs.includes(saved.active)) {
      this.active ??= saved.active
    }
    this.restored = true
    this.changed(false)
    return { attention: await this.recover() }
  }

  /**
   * Adopts unsaved edits of pages that closed and saves them, or opens them at their conflict.
   * Safe to call again later (a page that just reloaded may still hold its lock for a moment).
   */
  async recover(): Promise<VaultPath | null> {
    if (this.drafts === null || this.options.recovery === null) return null
    try {
      await this.options.recovery.adoptOrphans()
    } catch {
      // Leftovers stay on the device for the next try.
    }
    let attention: VaultPath | null = null
    for (const entry of this.drafts.list()) {
      if (this.isDisposed()) break
      let path: VaultPath
      try {
        path = parseDraft(entry.value).path
      } catch {
        continue // unreadable: left on the device, never deleted
      }
      // A note already open here takes the leftover edit only if nothing of its own is unsaved
      // (its own draft, or edits that would meet the leftover); otherwise it waits for the
      // next start, kept on the device.
      const live = this.open.get(path)
      const entryState = this.entries.get(path)
      if (entryState !== undefined && (live === undefined || live.buffer.unsaved)) continue
      let buffer: NoteBuffer
      try {
        buffer = await recoverNoteBuffer(this.options.fs, entry.value, this.bufferOptions())
      } catch {
        continue
      }
      if (this.isDisposed()) {
        buffer.dispose()
        break
      }
      // Judged against the tab as it is now: it may have opened, closed or reloaded while the
      // leftover was read. Then the leftover stays on the device for the next start.
      if (this.open.get(path) !== live || this.entries.get(path) !== entryState) {
        buffer.dispose()
        continue
      }
      const state = buffer.getState()
      const protectedHere = !state.unsaved || state.draft.kind === 'kept'
      if (entry.key !== draftKey(buffer.path) && protectedHere) this.drafts.forget(entry.key)
      if (!state.unsaved) {
        buffer.dispose()
        continue
      }
      if (live !== undefined) {
        if (live.buffer.unsaved) {
          // Edited meanwhile: the recovered buffer's draft stays for the next start.
          buffer.dispose()
          continue
        }
        live.stop()
        live.buffer.dispose()
        this.open.delete(path)
      }
      this.adoptBuffer(buffer)
      if (!this.tabs.includes(buffer.path)) this.tabs.push(buffer.path)
      this.changed()
      const status = buffer.getState().status.kind
      if (status === 'conflict' || status === 'missing') {
        attention ??= buffer.path
        this.notice({ kind: 'recovery-needs-you', path: buffer.path })
      } else if (await buffer.flush()) {
        this.notice({ kind: 'recovered', path: buffer.path })
      } else {
        attention ??= buffer.path
        this.notice({ kind: 'recovery-needs-you', path: buffer.path })
      }
    }
    return attention
  }

  // ---- tabs ---------------------------------------------------------------------------------

  /** Shows `path` (opening its tab and its buffer) or no note; saves the note that was shown. */
  show(path: VaultPath | null): void {
    const previous = this.active
    if (path !== null && !this.tabs.includes(path)) {
      const at = previous === null ? -1 : this.tabs.indexOf(previous)
      this.tabs.splice(at === -1 ? this.tabs.length : at + 1, 0, path)
    }
    this.active = path
    if (previous !== null && previous !== path) void this.flush(previous)
    if (path !== null) void this.ensure(path)
    this.changed()
  }

  /**
   * Closes a tab after saving it. Unsaved text that cannot be saved (a conflict, a missing file,
   * a storage error) keeps the tab open: the result says so, and `discard` closes it anyway.
   */
  async close(path: VaultPath): Promise<{ closed: boolean; next: VaultPath | null }> {
    const ok = await this.flush(path)
    if (!ok) return { closed: false, next: this.active }
    return { closed: true, next: this.remove(path) }
  }

  /** Closes a tab, dropping whatever it could not save. */
  discard(path: VaultPath): VaultPath | null {
    const open = this.open.get(path)
    open?.buffer.discard()
    return this.remove(path)
  }

  move(path: VaultPath, to: number): void {
    const from = this.tabs.indexOf(path)
    if (from === -1) return
    const target = Math.max(0, Math.min(this.tabs.length - 1, to))
    if (target === from) return
    this.tabs.splice(from, 1)
    this.tabs.splice(target, 0, path)
    this.changed()
  }

  /** Adds a tab for `path` after the active one without showing it. */
  addTab(path: VaultPath): void {
    if (this.tabs.includes(path)) return
    const at = this.active === null ? -1 : this.tabs.indexOf(this.active)
    this.tabs.splice(at === -1 ? this.tabs.length : at + 1, 0, path)
    this.changed()
  }

  // ---- this page renaming, moving and deleting files -----------------------------------------

  /** The open tabs at `path` or under it (a folder), in tab order. */
  tabsWithin(path: VaultPath): VaultPath[] {
    return this.tabs.filter((tab) => isWithin(tab, path))
  }

  /**
   * While held, changes reported under `path` do not make its open notes look at the disk: this
   * page is moving them and makes the tabs follow itself (see relocate and closeWithin), instead
   * of letting a note that vanished from its old path look deleted.
   */
  hold(path: VaultPath): () => void {
    this.held.push(path)
    let released = false
    return () => {
      if (released) return
      released = true
      const at = this.held.indexOf(path)
      if (at !== -1) this.held.splice(at, 1)
    }
  }

  /**
   * `from` (a note or a folder) is now at `to`: every open note under it follows, keeping its
   * buffer, and tabs not loaded yet are renamed. Call it after the rename, while holding `from`.
   */
  async relocate(from: VaultPath, to: VaultPath): Promise<void> {
    const fromKey = pathKey(from)
    const moved = (path: VaultPath) =>
      pathKey(path) === fromKey ? to : `${to}${path.slice(from.length)}`
    for (const [path, open] of [...this.open]) {
      if (!isWithin(path, from)) continue
      try {
        const note = await readNote(this.options.fs, moved(path))
        // The buffer's subscription renames the tab and its pending-write registration.
        await open.buffer.retarget(note)
      } catch {
        // Not where it should be: the disk decides (missing, then the usual follow).
        void open.buffer.checkDisk()
      }
      if (this.isDisposed()) return
    }
    let changed = false
    for (const tab of [...this.tabs]) {
      if (!isWithin(tab, from) || this.open.has(tab)) continue
      const next = moved(tab)
      this.tabs = this.tabs.map((other) => (other === tab ? next : other))
      this.entries.delete(tab)
      if (this.active === tab) {
        this.active = next
        void this.ensure(next)
      }
      changed = true
    }
    if (changed) this.changed()
    this.notice({ kind: 'moved', from, to })
  }

  /**
   * Closes every tab at `path` or under it without saving (the caller saved them before deleting
   * the file). Returns the closed tabs, in order, and which of them was shown.
   */
  closeWithin(path: VaultPath): { closed: VaultPath[]; active: VaultPath | null } {
    const closed = this.tabsWithin(path)
    if (closed.length === 0) return { closed, active: null }
    const wasActive = this.active !== null && closed.includes(this.active) ? this.active : null
    const at = wasActive === null ? -1 : this.tabs.indexOf(wasActive)
    for (const tab of closed) {
      const open = this.open.get(tab)
      if (open !== undefined) {
        open.stop()
        open.buffer.dispose()
        this.open.delete(tab)
      }
      this.entries.delete(tab)
    }
    const remaining = this.tabs.filter((tab) => !closed.includes(tab))
    if (wasActive !== null) {
      const after = this.tabs.slice(at + 1).find((tab) => !closed.includes(tab))
      const before = this.tabs
        .slice(0, at)
        .reverse()
        .find((tab) => !closed.includes(tab))
      this.active = after ?? before ?? null
      if (this.active !== null) void this.ensure(this.active)
    }
    this.tabs = remaining
    this.changed()
    this.notice({ kind: 'closed', paths: closed, next: this.active })
    return { closed, active: wasActive }
  }

  /** Puts back tabs closed by closeWithin (after an undo), at the end, without showing them. */
  reopen(paths: readonly VaultPath[]): void {
    let changed = false
    for (const path of paths) {
      if (this.tabs.includes(path)) continue
      this.tabs.push(path)
      changed = true
    }
    if (changed) this.changed()
  }

  /** The tab `delta` places from the active one, wrapping around; null without tabs. */
  neighbor(delta: number): VaultPath | null {
    if (this.tabs.length === 0) return null
    const at = this.active === null ? -1 : this.tabs.indexOf(this.active)
    const start = at === -1 ? (delta > 0 ? -1 : 0) : at
    const index = (((start + delta) % this.tabs.length) + this.tabs.length) % this.tabs.length
    return this.tabs[index] ?? null
  }

  // ---- notes --------------------------------------------------------------------------------

  /** Opens the note's buffer ahead of showing it, so its editor is there at once. */
  prepare(path: VaultPath): Promise<void> {
    return this.ensure(path)
  }

  /** Creates an untitled note in the notes folder; the caller shows it. */
  async createNote(dir: VaultPath = NOTES_DIR, title = ''): Promise<VaultPath> {
    const note = await createNote(
      this.options.fs,
      dir,
      title,
      (this.options.now ?? (() => new Date()))(),
    )
    return note.path
  }

  /** Creates the note a link names, beside the note it was written in (or at its path). */
  async createLinkedNote(target: string, from: VaultPath): Promise<VaultPath> {
    const slash = target.lastIndexOf('/')
    const dir = slash === -1 ? dirname(from) : target.slice(0, slash).replace(/^\/+/, '')
    const title = slash === -1 ? target : target.slice(slash + 1)
    return this.createNote(dir, title)
  }

  /** Saves every open note now. True when nothing is left unsaved. */
  async flushAll(): Promise<boolean> {
    const results = await Promise.all([...this.open.keys()].map((path) => this.flush(path)))
    return results.every(Boolean)
  }

  /** Read through a method: a dispose can happen during any await. */
  private isDisposed(): boolean {
    return this.disposed
  }

  dispose(): void {
    this.disposed = true
    this.stopWatching()
    this.stopPage()
    for (const open of this.open.values()) {
      open.stop()
      open.buffer.dispose()
    }
    this.open.clear()
    this.listeners.clear()
    this.noticeListeners.clear()
  }

  // ---- buffers ------------------------------------------------------------------------------

  private bufferOptions() {
    return {
      drafts: this.drafts,
      ...(this.options.now === undefined ? {} : { now: this.options.now }),
      ...(this.options.saveDelayMs === undefined ? {} : { saveDelayMs: this.options.saveDelayMs }),
    }
  }

  private async ensure(path: VaultPath): Promise<void> {
    const entry = this.entries.get(path)
    if (entry !== undefined && entry.kind !== 'failed') return
    this.entries.set(path, { kind: 'loading' })
    this.changed(false)
    let buffer: NoteBuffer
    try {
      buffer = await openNoteBuffer(this.options.fs, path, this.bufferOptions())
    } catch (error) {
      if (this.isDisposed() || this.entries.get(path)?.kind !== 'loading') return
      this.entries.set(path, {
        kind: 'failed',
        code: isVaultFsError(error) ? error.code : 'unexpected',
      })
      this.changed(false)
      return
    }
    if (this.isDisposed() || this.entries.get(path)?.kind !== 'loading') {
      buffer.dispose()
      return
    }
    this.adoptBuffer(buffer)
    this.changed(false)
  }

  private adoptBuffer(buffer: NoteBuffer): void {
    const path = buffer.path
    let unregister = this.options.registerPendingWrite(path, () => buffer.flush())
    let lastPath = path
    let lastStatus = buffer.getView().status.kind
    const stopBuffer = buffer.subscribe(() => {
      const view = buffer.getView()
      if (view.path !== lastPath) {
        unregister()
        unregister = this.options.registerPendingWrite(view.path, () => buffer.flush())
        this.renamed(lastPath, view.path)
        lastPath = view.path
      }
      if (view.status.kind === 'missing' && lastStatus !== 'missing') void this.follow(view.path)
      lastStatus = view.status.kind
    })
    const open: Open = {
      buffer,
      id: null,
      stop: () => {
        stopBuffer()
        unregister()
      },
    }
    this.open.set(path, open)
    this.entries.set(path, { kind: 'ready', buffer })
    this.options
      .index()
      ?.note(path)
      .then(
        (meta) => {
          if (meta?.id !== undefined) open.id = meta.id
        },
        () => undefined,
      )
  }

  private async flush(path: VaultPath): Promise<boolean> {
    const open = this.open.get(path)
    return open === undefined ? true : open.buffer.flush()
  }

  /** Removes a tab and its buffer; returns the tab shown instead when it was the active one. */
  private remove(path: VaultPath): VaultPath | null {
    const index = this.tabs.indexOf(path)
    if (index !== -1) this.tabs.splice(index, 1)
    const open = this.open.get(path)
    if (open !== undefined) {
      open.stop()
      open.buffer.dispose()
      this.open.delete(path)
    }
    this.entries.delete(path)
    if (this.active === path) {
      this.active = this.tabs[Math.min(index, this.tabs.length - 1)] ?? null
      if (this.active !== null) void this.ensure(this.active)
    }
    this.changed()
    return this.active
  }

  private renamed(from: VaultPath, to: VaultPath): void {
    const open = this.open.get(from)
    const entry = this.entries.get(from)
    if (open !== undefined) {
      this.open.delete(from)
      this.open.set(to, open)
    }
    if (entry !== undefined) {
      this.entries.delete(from)
      this.entries.set(to, entry)
    }
    this.tabs = this.tabs.map((tab) => (tab === from ? to : tab))
    if (this.active === from) this.active = to
    this.changed()
  }

  // ---- changes made elsewhere ---------------------------------------------------------------

  private onVaultChange(paths: VaultPath[]): void {
    for (const [path, open] of this.open) {
      if (!paths.some((changed) => isWithin(path, changed))) continue
      if (this.held.some((held) => isWithin(path, held))) continue
      void open.buffer.checkDisk()
    }
  }

  /**
   * An open note vanished: if the index shows a note with the same id holding the text this
   * buffer was based on, the note was renamed or moved, and the tab follows it. Otherwise a tab
   * with nothing unsaved closes; one with unsaved text stays at the missing flow.
   */
  private async follow(path: VaultPath): Promise<void> {
    const open = this.open.get(path)
    if (open === undefined) return
    const deadline = Date.now() + (this.options.followWaitMs ?? 3000)
    const base = fileText(open.buffer.getState().note)
    // Conflict copies share the id; only a file holding exactly the base text counts.
    const id = open.id
    for (;;) {
      if (this.isDisposed() || this.open.get(path) !== open) return
      if (open.buffer.getView().status.kind !== 'missing') return
      const found = id === null ? null : await this.findMoved(id, path, base)
      if (this.isDisposed() || this.open.get(path) !== open) return
      if (found !== null) {
        await open.buffer.retarget(found)
        this.notice({ kind: 'followed', from: path, to: found.path })
        return
      }
      if (Date.now() >= deadline) break
      await this.nextIndexChange(deadline - Date.now())
    }
    if (!open.buffer.getView().unsaved && open.buffer.getView().status.kind === 'missing') {
      this.remove(path)
      this.notice({ kind: 'closed-gone', path })
    }
  }

  private async findMoved(id: string, from: VaultPath, base: string): Promise<NoteFile | null> {
    const index = this.options.index()
    if (index === null) return null
    let candidates
    try {
      candidates = await index.byId(id)
    } catch {
      return null
    }
    for (const candidate of candidates) {
      if (pathKey(candidate.path) === pathKey(from) || this.open.has(candidate.path)) continue
      try {
        const note = await readNote(this.options.fs, candidate.path)
        if (fileText(note) === base) return note
      } catch {
        // Gone again, or unreadable: not this one.
      }
    }
    return null
  }

  /** Resolves at the next index event (or replacement), or after `ms`. */
  private nextIndexChange(ms: number): Promise<void> {
    return new Promise((resolve) => {
      let stopEvents: () => void = () => undefined
      const done = () => {
        clearTimeout(timer)
        stopEvents()
        stopIndex()
        resolve()
      }
      const timer = setTimeout(done, Math.max(0, ms))
      const stopIndex = this.options.subscribeIndex(done)
      const index = this.options.index()
      if (index !== null) stopEvents = index.subscribe(done)
    })
  }

  // ---- the page going away ------------------------------------------------------------------

  private watchPage(): () => void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined
    const onHidden = () => {
      if (document.visibilityState === 'hidden') void this.flushAll()
    }
    // The device copy of unsaved text is already written; these start the saves themselves.
    const onPageHide = () => {
      void this.flushAll()
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onPageHide)
    }
  }

  // ---- notifying ----------------------------------------------------------------------------

  private makeSnapshot(): WorkspaceSnapshot {
    return {
      tabs: [...this.tabs],
      active: this.active,
      entries: new Map(this.entries),
      restored: this.restored,
    }
  }

  private changed(persist = true): void {
    if (this.isDisposed()) return
    this.snapshot = this.makeSnapshot()
    if (persist && this.restored) {
      this.options.local
        .set(TABS_KEY(this.options.vaultId), { tabs: this.tabs, active: this.active })
        .catch(() => undefined)
    }
    for (const listener of [...this.listeners]) listener()
  }

  private notice(notice: WorkspaceNotice): void {
    for (const listener of [...this.noticeListeners]) listener(notice)
  }
}

export function createNotesWorkspace(options: NotesWorkspaceOptions): NotesWorkspace {
  return new NotesWorkspace(options)
}
