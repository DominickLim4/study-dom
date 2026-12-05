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

/** The group of tabs the notes area has when nobody names one (the first pane's). */
export const DEFAULT_GROUP = 'p1'
const GROUP_ID = /^[A-Za-z0-9_-]{1,32}$/

/** One group of tabs: what one view of the notes area has open, and which tab it shows. */
export interface TabGroup {
  tabs: readonly VaultPath[]
  active: VaultPath | null
}

const EMPTY_GROUP: TabGroup = { tabs: [], active: null }

interface Group {
  tabs: VaultPath[]
  active: VaultPath | null
}

export type BufferEntry =
  | { kind: 'loading' }
  | { kind: 'ready'; buffer: NoteBuffer }
  | { kind: 'failed'; code: SaveErrorCode }

export interface WorkspaceSnapshot {
  /** Every open note, group by group, in tab order. */
  tabs: readonly VaultPath[]
  /** The tab shown by the group used last. */
  active: VaultPath | null
  /** The groups of tabs by id; a note is in one group at most. */
  groups: ReadonlyMap<string, TabGroup>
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
  /**
   * This page deleted something; these tabs closed. Each group shows its next tab instead;
   * `next` is the one of the group used last.
   */
  | { kind: 'closed'; paths: VaultPath[]; next: VaultPath | null }
  /**
   * A note written outside the tabs (attach) was left with text that could not be saved (a
   * conflict, a missing file, a storage error): it stays open, now in a tab, for a decision.
   */
  | { kind: 'kept'; path: VaultPath }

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

function isClean(buffer: NoteBuffer): boolean {
  const view = buffer.getView()
  const kind = view.status.kind
  return !view.unsaved && kind !== 'conflict' && kind !== 'missing' && kind !== 'error'
}

/**
 * The notes open in this page: their tabs, in groups (remembered on the device), and their save
 * pipelines, one per note whichever group shows it. A note is in one group at most. Watches the
 * vault so an open note follows changes made elsewhere, flushes everything when the page is
 * hidden or closed, and recovers edits a closed page left unsaved.
 */
export class NotesWorkspace {
  private groups = new Map<string, Group>()
  /** The group opened into last: where tabs without a group of their own go. */
  private last = DEFAULT_GROUP
  /** The group each tab closed by closeWithin was in, to put it back on undo. */
  private readonly closedFrom = new Map<VaultPath, string>()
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
  /** Views writing a note outside the tabs, by path, in the order they attached. */
  private readonly writers = new Map<VaultPath, object[]>()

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
    let saved: unknown
    try {
      saved = await this.options.local.get<unknown>(TABS_KEY(this.options.vaultId))
    } catch {
      saved = undefined
    }
    if (this.isDisposed()) return { attention: null }
    for (const [id, stored] of storedGroups(saved)) this.restoreGroup(id, stored)
    const last = isRecord(saved) ? saved['last'] : undefined
    if (typeof last === 'string' && this.groups.has(last)) this.last = last
    this.restored = true
    this.changed(false)
    return { attention: await this.recover() }
  }

  /**
   * Adds a group read from the device to what this page has open. Paths this version cannot
   * read are dropped, and a note already in a group stays there (one group per note).
   */
  private restoreGroup(id: string, stored: { tabs: unknown[]; active: unknown }): void {
    const group = this.groups.get(id) ?? { tabs: [], active: null }
    for (const tab of stored.tabs) {
      if (typeof tab !== 'string') continue
      try {
        const path = normalizePath(tab)
        if (this.groupOf(path) === null && !group.tabs.includes(path)) group.tabs.push(path)
      } catch {
        // A path this version cannot read is dropped from the tabs.
      }
    }
    if (typeof stored.active === 'string' && group.tabs.includes(stored.active)) {
      group.active ??= stored.active
    }
    if (group.tabs.length > 0 || this.groups.has(id)) this.groups.set(id, group)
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
      if (this.groupOf(buffer.path) === null) this.ensureGroup(this.home()).tabs.push(buffer.path)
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

  // ---- tabs -------------------------------------------------------------------------------

  /** The group a note's tab is in; null when it is not open. */
  groupOf(path: VaultPath): string | null {
    for (const [id, group] of this.groups) if (group.tabs.includes(path)) return id
    return null
  }

  /** A group's tabs and the one it shows (an unknown group has none). */
  group(id: string): TabGroup {
    return this.snapshot.groups.get(id) ?? EMPTY_GROUP
  }

  /**
   * Shows `path` in the group `group` (opening its tab and its buffer), or no note for null, and
   * saves the note the group showed before. A note open in another group stays there: nothing
   * changes and the result names that group, for the caller to show it where it is.
   */
  openIn(group: string, path: VaultPath | null): { group: string } {
    if (path !== null) {
      const owner = this.groupOf(path)
      if (owner !== null && owner !== group) return { group: owner }
    }
    const target = this.ensureGroup(group)
    const previous = target.active
    if (path !== null && !target.tabs.includes(path)) {
      const at = previous === null ? -1 : target.tabs.indexOf(previous)
      target.tabs.splice(at === -1 ? target.tabs.length : at + 1, 0, path)
    }
    target.active = path
    this.last = group
    if (previous !== null && previous !== path) void this.flush(previous)
    if (path !== null) void this.ensure(path)
    this.changed()
    return { group }
  }

  /** Shows `path` (or no note) in a group; see openIn. */
  show(path: VaultPath | null, group: string = DEFAULT_GROUP): void {
    this.openIn(group, path)
  }

  /**
   * Closes a tab after saving it. Unsaved text that cannot be saved (a conflict, a missing file,
   * a storage error) keeps the tab open: the result says so, and `discard` closes it anyway.
   * `next` is what the tab's group shows now.
   */
  async close(path: VaultPath): Promise<{ closed: boolean; next: VaultPath | null }> {
    const ok = await this.flush(path)
    if (!ok) {
      const group = this.groupOf(path)
      return {
        closed: false,
        next: group === null ? null : (this.groups.get(group)?.active ?? null),
      }
    }
    return { closed: true, next: this.remove(path) }
  }

  /** Closes a tab, dropping whatever it could not save. */
  discard(path: VaultPath): VaultPath | null {
    const open = this.open.get(path)
    open?.buffer.discard()
    return this.remove(path)
  }

  /** Moves a tab to position `to` of its group. */
  move(path: VaultPath, to: number): void {
    const id = this.groupOf(path)
    const group = id === null ? undefined : this.groups.get(id)
    if (group === undefined) return
    const from = group.tabs.indexOf(path)
    const target = Math.max(0, Math.min(group.tabs.length - 1, to))
    if (target === from) return
    group.tabs.splice(from, 1)
    group.tabs.splice(target, 0, path)
    this.changed()
  }

  /**
   * Moves an open note's tab into another group, at `index` (after its active tab by default),
   * and shows it there. Its buffer, and whatever is unsaved in it, is untouched; the group it
   * left shows a neighbour if it was showing this note.
   */
  moveTab(path: VaultPath, to: string, index?: number): void {
    const from = this.groupOf(path)
    if (from === null) return
    if (from === to) {
      if (index !== undefined) this.move(path, index)
      return
    }
    this.takeOut(path)
    const target = this.ensureGroup(to)
    const after = target.active === null ? -1 : target.tabs.indexOf(target.active)
    const at = index ?? (after === -1 ? target.tabs.length : after + 1)
    target.tabs.splice(Math.max(0, Math.min(target.tabs.length, at)), 0, path)
    const previous = target.active
    target.active = path
    this.last = to
    if (previous !== null && previous !== path) void this.flush(previous)
    void this.ensure(path)
    this.changed()
  }

  /**
   * Closes a group of tabs (its view is going away). Every note in it is saved first; a note
   * whose text is not safely on disk afterwards (unsaved, in conflict, missing, or failing to
   * save) is moved to the group `into` with its buffer instead of being closed, and listed in
   * the result. Nothing unsaved is ever dropped here.
   */
  async closeGroup(id: string, into: string): Promise<{ moved: VaultPath[] }> {
    const group = this.groups.get(id)
    if (group === undefined || id === into) return { moved: [] }
    const tabs = [...group.tabs]
    const saved = await Promise.all(tabs.map((path) => this.flush(path)))
    if (this.isDisposed()) return { moved: [] }
    const moved: VaultPath[] = []
    // Read again: the group may have changed while the notes were saving.
    for (const path of [...(this.groups.get(id)?.tabs ?? [])]) {
      const at = tabs.indexOf(path)
      const open = this.open.get(path)
      const safe = at !== -1 && saved[at] === true && (open === undefined || isClean(open.buffer))
      if (safe) this.drop(path)
      else moved.push(path)
    }
    this.groups.delete(id)
    const target = this.ensureGroup(into)
    for (const path of moved) if (!target.tabs.includes(path)) target.tabs.push(path)
    if (this.last === id) this.last = into
    this.changed()
    return { moved }
  }

  /**
   * Keeps only the groups `ids`: the tabs of any other group (left by a view that no longer
   * exists) join the group `into`, buffers and all.
   */
  retainGroups(ids: readonly string[], into: string): void {
    let changed = false
    for (const [id, group] of [...this.groups]) {
      if (ids.includes(id)) continue
      const target = this.ensureGroup(into)
      if (target !== group) {
        for (const path of group.tabs) if (!target.tabs.includes(path)) target.tabs.push(path)
      }
      this.groups.delete(id)
      if (this.last === id) this.last = into
      changed = true
    }
    if (changed) this.changed()
  }

  /** Adds a tab for `path` after a group's active one without showing it. */
  addTab(path: VaultPath, group: string = this.last): void {
    if (this.groupOf(path) !== null) return
    const target = this.ensureGroup(group)
    const at = target.active === null ? -1 : target.tabs.indexOf(target.active)
    target.tabs.splice(at === -1 ? target.tabs.length : at + 1, 0, path)
    this.changed()
  }

  // ---- notes written outside the tabs -------------------------------------------------------

  /**
   * Opens `path`'s buffer for a view that shows an editor for it: a tab's view, or one that writes
   * the note outside the tabs (a lesson on its course's screen), with the same save pipeline as a
   * tab: registered for flushPending, saved when the page is hidden, recovered from the device
   * after a reload. Only the first view attached may show an editor (writerOf): two editors on one
   * buffer would each keep their own text.
   *
   * The returned release saves the note. Afterwards a note no other view writes and no tab shows
   * closes; one whose text could not be saved stays open, in a tab of the group used last, with a
   * `kept` notice, so nothing unsaved is ever dropped. Resolves true when the text is on disk.
   */
  attach(path: VaultPath, owner: object): () => Promise<boolean> {
    const writers = this.writers.get(path) ?? []
    writers.push(owner)
    this.writers.set(path, writers)
    void this.ensure(path)
    this.changed(false)
    let released = false
    return async () => {
      if (released) return true
      released = true
      // The note may have been followed to a new path meanwhile: it is found by its owner.
      const current = [...this.writers].find(([, list]) => list.includes(owner))?.[0] ?? path
      const list = this.writers.get(current) ?? []
      list.splice(list.indexOf(owner), 1)
      if (list.length === 0) this.writers.delete(current)
      this.changed(false)
      const saved = await this.flush(current)
      if (this.isDisposed()) return saved
      // Read again after the save: a tab or another writer may have taken the note meanwhile.
      if (this.writers.has(current) || this.groupOf(current) !== null) return saved
      const open = this.open.get(current)
      if (open === undefined) {
        this.entries.delete(current)
        this.changed(false)
        return saved
      }
      if (saved && isClean(open.buffer)) {
        this.drop(current)
        this.changed(false)
        return true
      }
      this.ensureGroup(this.home()).tabs.push(current)
      this.changed()
      this.notice({ kind: 'kept', path: current })
      return false
    }
  }

  /** The view that may show an editor for `path` outside the tabs; null when none writes it. */
  writerOf(path: VaultPath): object | null {
    return this.writers.get(path)?.[0] ?? null
  }

  // ---- this page renaming, moving and deleting files -----------------------------------------

  /** The open tabs at `path` or under it (a folder), in tab order. */
  tabsWithin(path: VaultPath): VaultPath[] {
    return this.allTabs().filter((tab) => isWithin(tab, path))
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
    for (const group of this.groups.values()) {
      for (const tab of [...group.tabs]) {
        if (!isWithin(tab, from) || this.open.has(tab)) continue
        const next = moved(tab)
        group.tabs = group.tabs.map((other) => (other === tab ? next : other))
        this.entries.delete(tab)
        if (group.active === tab) {
          group.active = next
          void this.ensure(next)
        }
        changed = true
      }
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
    const lastActive = this.groups.get(this.last)?.active ?? null
    const wasActive = lastActive !== null && closed.includes(lastActive) ? lastActive : null
    for (const [id, group] of this.groups) {
      const at = group.active === null ? -1 : group.tabs.indexOf(group.active)
      const showing = group.active !== null && closed.includes(group.active)
      for (const tab of group.tabs) if (closed.includes(tab)) this.closedFrom.set(tab, id)
      if (showing) {
        const after = group.tabs.slice(at + 1).find((tab) => !closed.includes(tab))
        const before = group.tabs
          .slice(0, at)
          .reverse()
          .find((tab) => !closed.includes(tab))
        group.active = after ?? before ?? null
        if (group.active !== null) void this.ensure(group.active)
      }
      group.tabs = group.tabs.filter((tab) => !closed.includes(tab))
    }
    for (const tab of closed) {
      const open = this.open.get(tab)
      if (open !== undefined) {
        open.stop()
        open.buffer.dispose()
        this.open.delete(tab)
      }
      this.entries.delete(tab)
    }
    this.changed()
    const next = this.groups.get(this.last)?.active ?? null
    this.notice({ kind: 'closed', paths: closed, next })
    return { closed, active: wasActive }
  }

  /**
   * Puts back tabs closed by closeWithin (after an undo), at the end of the group they were in
   * (or the group used last, if that one is gone), without showing them.
   */
  reopen(paths: readonly VaultPath[]): void {
    let changed = false
    for (const path of paths) {
      if (this.groupOf(path) !== null) continue
      const from = this.closedFrom.get(path)
      this.closedFrom.delete(path)
      const group = from !== undefined && this.groups.has(from) ? from : this.home()
      this.ensureGroup(group).tabs.push(path)
      changed = true
    }
    if (changed) this.changed()
  }

  /** The tab `delta` places from a group's active one, wrapping around; null without tabs. */
  neighbor(delta: number, group: string = DEFAULT_GROUP): VaultPath | null {
    const { tabs, active } = this.groups.get(group) ?? EMPTY_GROUP
    if (tabs.length === 0) return null
    const at = active === null ? -1 : tabs.indexOf(active)
    const start = at === -1 ? (delta > 0 ? -1 : 0) : at
    const index = (((start + delta) % tabs.length) + tabs.length) % tabs.length
    return tabs[index] ?? null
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

  /**
   * Removes a tab and its buffer; returns what its group shows now (the neighbour, when it was
   * the active one).
   */
  private remove(path: VaultPath): VaultPath | null {
    const id = this.groupOf(path)
    this.drop(path)
    this.changed()
    return id === null ? null : (this.groups.get(id)?.active ?? null)
  }

  /** Takes a tab out of its group (keeping its buffer); the group shows a neighbour if needed. */
  private takeOut(path: VaultPath): void {
    const id = this.groupOf(path)
    const group = id === null ? undefined : this.groups.get(id)
    if (group === undefined) return
    const index = group.tabs.indexOf(path)
    group.tabs.splice(index, 1)
    if (group.active === path) {
      group.active = group.tabs[Math.min(index, group.tabs.length - 1)] ?? null
      if (group.active !== null) void this.ensure(group.active)
    }
  }

  /** Takes a tab out of its group and closes its buffer, without notifying. */
  private drop(path: VaultPath): void {
    this.takeOut(path)
    const open = this.open.get(path)
    if (open !== undefined) {
      open.stop()
      open.buffer.dispose()
      this.open.delete(path)
    }
    this.entries.delete(path)
  }

  private ensureGroup(id: string): Group {
    let group = this.groups.get(id)
    if (group === undefined) {
      group = { tabs: [], active: null }
      this.groups.set(id, group)
    }
    return group
  }

  /** Where a tab that belongs to no group goes: the group used last, if it still exists. */
  private home(): string {
    if (this.groups.has(this.last)) return this.last
    return this.groups.keys().next().value ?? DEFAULT_GROUP
  }

  private allTabs(): VaultPath[] {
    return [...this.groups.values()].flatMap((group) => group.tabs)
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
    const writers = this.writers.get(from)
    if (writers !== undefined) {
      this.writers.delete(from)
      this.writers.set(to, writers)
    }
    const owner = this.groupOf(to)
    for (const group of this.groups.values()) {
      if (!group.tabs.includes(from)) continue
      if (owner !== null && this.groups.get(owner) !== group) {
        // The note's new path already has a tab elsewhere: one tab stays (one group per note).
        const index = group.tabs.indexOf(from)
        group.tabs.splice(index, 1)
        if (group.active === from)
          group.active = group.tabs[Math.min(index, group.tabs.length - 1)] ?? null
      } else {
        group.tabs = group.tabs.map((tab) => (tab === from ? to : tab))
        if (group.active === from) group.active = to
      }
    }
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
    const groups = new Map<string, TabGroup>()
    for (const [id, group] of this.groups) {
      groups.set(id, { tabs: [...group.tabs], active: group.active })
    }
    return {
      tabs: this.allTabs(),
      active: this.groups.get(this.last)?.active ?? null,
      groups,
      entries: new Map(this.entries),
      restored: this.restored,
    }
  }

  private changed(persist = true): void {
    if (this.isDisposed()) return
    this.snapshot = this.makeSnapshot()
    if (persist && this.restored) {
      const groups: Record<string, TabGroup> = {}
      for (const [id, group] of this.groups) {
        if (group.tabs.length > 0) groups[id] = { tabs: group.tabs, active: group.active }
      }
      this.options.local
        .set(TABS_KEY(this.options.vaultId), { groups, last: this.last })
        .catch(() => undefined)
    }
    for (const listener of [...this.listeners]) listener()
  }

  private notice(notice: WorkspaceNotice): void {
    for (const listener of [...this.noticeListeners]) listener(notice)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The groups stored on the device: `{ groups: { [id]: { tabs, active } }, last }`, or the
 * single list of tabs of earlier versions (`{ tabs, active }`), which becomes the default group.
 */
function storedGroups(saved: unknown): [string, { tabs: unknown[]; active: unknown }][] {
  if (!isRecord(saved)) return []
  const groups = saved['groups']
  if (isRecord(groups)) {
    const result: [string, { tabs: unknown[]; active: unknown }][] = []
    for (const [id, value] of Object.entries(groups)) {
      if (!GROUP_ID.test(id) || !isRecord(value)) continue
      const tabs = value['tabs']
      result.push([id, { tabs: Array.isArray(tabs) ? tabs : [], active: value['active'] }])
    }
    return result
  }
  const tabs = saved['tabs']
  return [[DEFAULT_GROUP, { tabs: Array.isArray(tabs) ? tabs : [], active: saved['active'] }]]
}

export function createNotesWorkspace(options: NotesWorkspaceOptions): NotesWorkspace {
  return new NotesWorkspace(options)
}
