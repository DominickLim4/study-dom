import type { VaultPath } from '@/platform/types'
import {
  createLinkResolver,
  isLinkTarget,
  matchTitles,
  trackIndexChanges,
  type LinkResolver,
  type NoteListItem,
  type ResolvedLink,
  type VaultIndex,
} from '@/vault'

export interface LinkSuggestion {
  path: VaultPath
  title: string
  /** The folder the note is in, '' at the root. */
  folder: string
  /** What the link will say: the name when it is unique, the path when it is not. */
  text: string
}

export interface LinkDirectoryOptions {
  index: () => VaultIndex | null
  subscribeIndex: (listener: () => void) => () => void
}

function withoutExtension(path: VaultPath): string {
  return path.replace(/\.md$/i, '')
}

function folderOf(path: VaultPath): string {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

/**
 * The vault's files as links see them, kept current from the index: which file a link points to
 * (by the vault's one link rule) and the notes a new link can point to.
 */
export class LinkDirectory {
  private resolver: LinkResolver = createLinkResolver([])
  private files = new Set<VaultPath>()
  private notes: NoteListItem[] = []
  private ready = false
  private version = 0
  private readonly listeners = new Set<() => void>()
  private stopEvents: () => void = () => undefined
  private readonly stopIndex: () => void

  constructor(private readonly options: LinkDirectoryOptions) {
    this.stopIndex = options.subscribeIndex(() => {
      this.follow()
    })
    this.follow()
  }

  /** True once the index answered at least once. */
  get loaded(): boolean {
    return this.ready
  }

  /** Resolves when the index first answers, or after `timeoutMs` if it does not. */
  whenLoaded(timeoutMs = 4000): Promise<void> {
    if (this.ready) return Promise.resolve()
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        stop()
        resolve()
      }
      const timer = setTimeout(done, timeoutMs)
      const stop = this.subscribe(done)
    })
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  resolve(target: string, from: VaultPath): ResolvedLink | null {
    return this.resolver.resolve(target, from)
  }

  /**
   * The text a link to `path`, written in the note at `from`, needs to point to it: the name when
   * the vault's rule finds exactly that note by name, otherwise its path (without '.md').
   */
  linkTextFor(path: VaultPath, from: VaultPath): string {
    const name = withoutExtension(path.slice(path.lastIndexOf('/') + 1))
    // A file written a moment ago (a pasted image) may not have reached the index yet.
    const resolver = this.files.has(path)
      ? this.resolver
      : createLinkResolver([...this.files, path])
    const byName = resolver.resolve(name, from)
    if (isLinkTarget(name) && byName?.path === path && !byName.ambiguous) return name
    return withoutExtension(path)
  }

  /** Notes for a link being typed: by title, or the most recently changed for an empty query. */
  suggest(query: string, from: VaultPath, limit = 8): LinkSuggestion[] {
    const candidates = this.notes.filter((note) => note.path !== from)
    const byPath = new Map(candidates.map((note) => [note.path, note]))
    const chosen =
      query.trim() === ''
        ? [...candidates].sort((a, b) => b.mtime - a.mtime).slice(0, limit)
        : matchTitles(query, candidates, limit).flatMap((match) => {
            const note = byPath.get(match.path)
            return note === undefined ? [] : [note]
          })
    return chosen.map((note) => ({
      path: note.path,
      title: note.title,
      folder: folderOf(note.path),
      text: this.linkTextFor(note.path, from),
    }))
  }

  dispose(): void {
    this.stopIndex()
    this.stopEvents()
    this.listeners.clear()
  }

  private follow(): void {
    this.stopEvents()
    const index = this.options.index()
    if (index === null) {
      this.stopEvents = () => undefined
      return
    }
    // The progress of a scan changes no file nor note: only changes, and the end of a scan, count.
    const changes = trackIndexChanges()
    this.stopEvents = index.subscribe((event) => {
      if (changes(event)) void this.refresh(index)
    })
    void this.refresh(index)
  }

  private async refresh(index: VaultIndex): Promise<void> {
    const mine = ++this.version
    let tree
    let notes
    try {
      ;[tree, notes] = await Promise.all([index.tree(), index.noteList()])
    } catch {
      return
    }
    if (mine !== this.version) return
    this.files = new Set(tree.filter((entry) => entry.kind === 'file').map((entry) => entry.path))
    this.resolver = createLinkResolver(this.files)
    this.notes = notes
    this.ready = true
    for (const listener of [...this.listeners]) listener()
  }
}
