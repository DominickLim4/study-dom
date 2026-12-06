import type { VaultPath } from '@/platform/types'

// The excerpts the notes area has read this session, so a note read once is not read again. Kept
// by vault, path and change time (another vault can hold the same path), and only the most recent
// few hundred: a long session over a large vault does not keep every excerpt it ever showed.

/** Excerpts kept at most. */
export const EXCERPT_CACHE_LIMIT = 300

export class ExcerptCache {
  /** In the order last used: the first is the one to forget. */
  private readonly entries = new Map<string, string>()

  constructor(private readonly limit = EXCERPT_CACHE_LIMIT) {}

  get size(): number {
    return this.entries.size
  }

  has(vault: string, path: VaultPath, mtime: number): boolean {
    return this.entries.has(keyOf(vault, path, mtime))
  }

  /** The excerpt, now the most recently used; undefined when it was never read (or forgotten). */
  get(vault: string, path: VaultPath, mtime: number): string | undefined {
    const key = keyOf(vault, path, mtime)
    const excerpt = this.entries.get(key)
    if (excerpt === undefined) return undefined
    this.entries.delete(key)
    this.entries.set(key, excerpt)
    return excerpt
  }

  set(vault: string, path: VaultPath, mtime: number, excerpt: string): void {
    const key = keyOf(vault, path, mtime)
    this.entries.delete(key)
    this.entries.set(key, excerpt)
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.limit) break
      this.entries.delete(oldest)
    }
  }
}

function keyOf(vault: string, path: VaultPath, mtime: number): string {
  return `${vault}\u0000${path}\u0000${String(mtime)}`
}
