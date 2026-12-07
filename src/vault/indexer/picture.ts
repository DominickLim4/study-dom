import type { VaultPath } from '@/platform/types'
import { createLinkResolver, type LinkResolver, type ResolvedLink } from '@/vault/links'
import type { LogEvent } from '@/vault/log/events'
import type { ReviewKey } from '@/vault/review-format'
import type { CourseProgress } from '@/vault/log/course-progress'
import type { ProblemProgress } from '@/vault/log/progress'
import { basename } from '@/vault/paths'
import { isDefaultFolderAppearance, type FolderAppearance } from '@/vault/folder-appearance'
import type { AnalyzedLink } from './markdown'
import type { NoteRecord } from './record'
import { NoteSearch, type Searchable } from './search'
import type { Backlink, NoteIssue, NoteListItem, NoteMeta, TreeEntry } from './types'

/** What the index holds for one note. */
export interface NoteEntry {
  size: number
  mtime: number
  /** Absent when the note could not be read or is too large; `issue` says which. */
  record?: NoteRecord
  issue?: NoteIssue
}

export function isNotePath(path: VaultPath): boolean {
  return path.toLowerCase().endsWith('.md')
}

export function titleOf(path: VaultPath): string {
  const name = basename(path)
  return isNotePath(name) ? name.slice(0, -'.md'.length) : name
}

export function byPath(a: VaultPath, b: VaultPath): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** The events of one log file, read when it had this stat. */
export interface LogFile {
  size: number
  mtime: number
  events: LogEvent[]
}

/** Resolution of every note's links against the current set of files, and the reverse map. */
export class LinkTable {
  private resolver: LinkResolver = createLinkResolver([])
  private readonly resolved = new Map<VaultPath, (ResolvedLink | null)[]>()
  private readonly incoming = new Map<VaultPath, Set<VaultPath>>()

  resolve(target: string, from: VaultPath): ResolvedLink | null {
    // '[[#Heading]]' points into the note itself.
    if (target.trim() === '') return { path: from, ambiguous: false }
    return this.resolver.resolve(target, from)
  }

  resolutions(path: VaultPath): readonly (ResolvedLink | null)[] {
    return this.resolved.get(path) ?? []
  }

  /** Re-resolves every note against a new set of files. */
  reset(
    files: Iterable<VaultPath>,
    notes: ReadonlyMap<VaultPath, NoteEntry>,
    contentChanged: ReadonlySet<VaultPath>,
    changed: Set<VaultPath>,
  ): void {
    this.resolver = createLinkResolver(files)
    for (const [path, note] of notes) {
      this.set(path, note.record?.links ?? [], contentChanged.has(path), changed)
    }
  }

  /**
   * Resolves one note's links. Its backlinks' targets count as changed when its text changed
   * (contexts may differ) or when a link now points elsewhere.
   */
  set(
    path: VaultPath,
    links: readonly AnalyzedLink[],
    contentChanged: boolean,
    changed: Set<VaultPath>,
  ): void {
    const before = this.resolved.get(path) ?? []
    const after = links.map((link) => this.resolve(link.target, path))
    this.resolved.set(path, after)
    const oldTargets = new Set(before.flatMap((link) => (link === null ? [] : [link.path])))
    const newTargets = new Set(after.flatMap((link) => (link === null ? [] : [link.path])))
    for (const target of oldTargets) {
      if (!newTargets.has(target)) this.incoming.get(target)?.delete(path)
    }
    for (const target of newTargets) {
      const sources = this.incoming.get(target)
      if (sources === undefined) this.incoming.set(target, new Set([path]))
      else sources.add(path)
    }
    if (contentChanged) {
      changed.add(path)
      for (const target of [...oldTargets, ...newTargets]) changed.add(target)
      return
    }
    for (let index = 0; index < Math.max(before.length, after.length); index++) {
      const was = before[index] ?? null
      const now = after[index] ?? null
      if (was?.path !== now?.path) {
        changed.add(path)
        if (was !== null) changed.add(was.path)
        if (now !== null) changed.add(now.path)
      } else if (was?.ambiguous !== now?.ambiguous) {
        changed.add(path)
      }
    }
  }

  delete(path: VaultPath, changed: Set<VaultPath>): void {
    for (const link of this.resolved.get(path) ?? []) {
      if (link === null) continue
      this.incoming.get(link.path)?.delete(path)
      changed.add(link.path)
    }
    this.resolved.delete(path)
  }

  sources(target: VaultPath): VaultPath[] {
    return [...(this.incoming.get(target) ?? [])].sort(byPath)
  }
}

/** A folder's appearance file as last read (see folder-appearance.ts). */
export interface FolderLook {
  /** The file: '<folder>/.folder.json'. */
  path: VaultPath
  size: number
  mtime: number
  appearance: FolderAppearance
}

/** Everything the index knows about the vault at one moment. */
export class Picture {
  readonly entries = new Map<VaultPath, TreeEntry>()
  /** The appearance of each folder that has an appearance file, by the folder's path. */
  readonly looks = new Map<VaultPath, FolderLook>()
  readonly notes = new Map<VaultPath, NoteEntry>()
  search = new NoteSearch()
  readonly links = new LinkTable()
  /** Every readable log file under '.studydom/log', by path. */
  logs = new Map<VaultPath, LogFile>()
  /** What the log says about each problem id. */
  progress = new Map<string, ProblemProgress>()
  /** Every event of the log, merged: de-duplicated and ordered by (at, id). */
  events: LogEvent[] = []
  /** For each reviewed item, the ids of its review events: tells which items a log change moved. */
  reviewDigest = new Map<ReviewKey, string>()
  /** What the log says about lessons and activities. */
  courseProgress: CourseProgress = { lessonsDone: new Map(), activities: new Map() }
  private sortedTree: TreeEntry[] | null = null
  /**
   * What a batch of changes still owes when it stops halfway (a storage error): links to
   * re-resolve, notes whose links to resolve, paths to report. The next batch pays it.
   */
  filesChanged = false
  readonly contentChanged = new Set<VaultPath>()
  readonly changed = new Set<VaultPath>()

  files(): VaultPath[] {
    const files: VaultPath[] = []
    for (const entry of this.entries.values()) if (entry.kind === 'file') files.push(entry.path)
    return files
  }

  searchable(path: VaultPath): Searchable | undefined {
    const note = this.notes.get(path)
    return note === undefined ? undefined : { title: titleOf(path), record: note.record }
  }

  treeChanged(): void {
    this.sortedTree = null
  }

  tree(): TreeEntry[] {
    this.sortedTree ??= [...this.entries.values()]
      .map((entry) => {
        const look = entry.kind === 'dir' ? this.looks.get(entry.path) : undefined
        return look === undefined || isDefaultFolderAppearance(look.appearance)
          ? entry
          : { ...entry, appearance: look.appearance }
      })
      .sort((a, b) => byPath(a.path, b.path))
    return this.sortedTree.map((entry) =>
      entry.appearance === undefined
        ? { ...entry }
        : { ...entry, appearance: { ...entry.appearance } },
    )
  }

  meta(path: VaultPath): NoteMeta | null {
    const note = this.notes.get(path)
    if (note === undefined) return null
    const record = note.record
    const resolutions = this.links.resolutions(path)
    const meta: NoteMeta = {
      path,
      title: titleOf(path),
      mtime: note.mtime,
      size: note.size,
      tags: [...(record?.tags ?? [])],
      headings: (record?.headings ?? []).map((heading) => ({ ...heading })),
      links: (record?.links ?? []).map((link, index) => {
        const resolved = resolutions[index] ?? null
        const result: NoteMeta['links'][number] = {
          target: link.target,
          embed: link.embed,
          resolved: resolved?.path ?? null,
          ambiguous: resolved?.ambiguous ?? false,
        }
        if (link.heading !== undefined) result.heading = link.heading
        return result
      }),
    }
    if (record?.id !== undefined) meta.id = record.id
    if (record?.marker !== undefined) meta.marker = { ...record.marker }
    if (record?.created !== undefined) meta.created = record.created
    const issue = note.issue ?? record?.issue
    if (issue !== undefined) meta.issue = { ...issue }
    return meta
  }

  /** The note at `path` as a list shows it (see NoteListItem); null when there is none. */
  listItem(path: VaultPath): NoteListItem | null {
    const note = this.notes.get(path)
    if (note === undefined) return null
    const item: NoteListItem = { path, title: titleOf(path), mtime: note.mtime }
    const marker = note.record?.marker
    if (marker !== undefined) item.marker = { ...marker }
    const issue = note.issue ?? note.record?.issue
    if (issue !== undefined) item.issue = { ...issue }
    return item
  }

  backlinks(target: VaultPath): Backlink[] {
    const result: Backlink[] = []
    for (const source of this.links.sources(target)) {
      if (source === target) continue
      const links = this.notes.get(source)?.record?.links ?? []
      const resolutions = this.links.resolutions(source)
      links.forEach((link, index) => {
        if (resolutions[index]?.path !== target) return
        result.push({
          from: source,
          title: titleOf(source),
          context: link.context,
          mention: { ...link.mention },
        })
      })
    }
    return result
  }
}
