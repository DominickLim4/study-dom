import { isVaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { localDate } from '@/vault'

// The careful hand that writes the example content: every file is created, never written over
// (`ifUnchanged: null`), and an item whose first file already exists is left alone entirely.
// Development only: loaded on demand from the command palette, never in the build.

export type SampleKind =
  'notas' | 'diarias' | 'desenhos' | 'problemas' | 'cursos' | 'trilhas' | 'pacotes' | 'posts'

export interface SampleFile {
  path: VaultPath
  data: string | Uint8Array
}

const DAY = 86_400_000
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
/** The time every stable id carries: 2026-01-05, a Monday. */
const ID_TIME = Date.UTC(2026, 0, 5, 12)

/**
 * A ULID that is the same on every run for the same `name`, so a second run recognizes what the
 * first one wrote (and the history keeps pointing at it).
 */
export function stableId(name: string, time: number = ID_TIME): string {
  let head = ''
  let rest = time
  for (let index = 0; index < 10; index++) {
    head = (CROCKFORD[rest % 32] ?? '0') + head
    rest = Math.floor(rest / 32)
  }
  let hash = 0x811c9dc5
  let tail = ''
  for (let round = 0; tail.length < 16; round++) {
    for (const char of `${name}#${String(round)}`) {
      hash ^= char.codePointAt(0) ?? 0
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
    for (let shift = 0; shift < 30 && tail.length < 16; shift += 5) {
      tail += CROCKFORD[(hash >>> shift) & 31] ?? '0'
    }
  }
  return head + tail
}

/** Times and days around `now`, in local time. */
export class Clock {
  constructor(readonly now: Date) {}

  /** `days` before now, at `hour`:`minute` local time (now's time of day when absent). */
  ago(days: number, hour?: number, minute = 0): Date {
    const date = new Date(this.now.getTime() - days * DAY)
    if (hour !== undefined) date.setHours(hour, minute, 0, 0)
    return date
  }

  /** The local day `offset` days from today, 'AAAA-MM-DD'. */
  day(offset: number): string {
    const date = new Date(this.now)
    date.setDate(date.getDate() + offset)
    return localDate(date)
  }
}

export class SampleWriter {
  readonly added = new Map<SampleKind, number>()
  /** Items left alone because their first file was already there. */
  readonly kept: VaultPath[] = []
  /** Ids of items that are this content's own: written now, or found with the same id. */
  readonly owned = new Set<string>()

  constructor(
    readonly fs: VaultFS,
    readonly clock: Clock,
  ) {}

  async exists(path: VaultPath): Promise<boolean> {
    return (await this.fs.stat(path)) !== null
  }

  /** Creates `path` unless something is there; true when it was written now. */
  async file(path: VaultPath, data: string | Uint8Array): Promise<boolean> {
    try {
      await this.fs.write(path, data, { ifUnchanged: null })
      return true
    } catch (error) {
      if (isVaultFsError(error, 'exists')) return false
      throw error
    }
  }

  /**
   * Writes an item: its first file claims it. When that file exists the item is left as it is,
   * and it counts as this content's own only when the file still carries `id`.
   */
  async item(kind: SampleKind, files: SampleFile[], id?: string): Promise<boolean> {
    const [claim, ...rest] = files
    if (claim === undefined) return false
    if (!(await this.file(claim.path, claim.data))) {
      this.kept.push(claim.path)
      if (id !== undefined && (await this.carries(claim.path, id))) this.owned.add(id)
      return false
    }
    for (const file of rest) await this.file(file.path, file.data)
    if (id !== undefined) this.owned.add(id)
    this.added.set(kind, (this.added.get(kind) ?? 0) + 1)
    return true
  }

  /** Marks ids inside an item (cards, lessons, activities) as owned when the item is. */
  own(itemId: string, inner: readonly string[]): void {
    if (!this.owned.has(itemId)) return
    for (const id of inner) this.owned.add(id)
  }

  private async carries(path: VaultPath, id: string): Promise<boolean> {
    try {
      const { text } = await this.fs.readText(path)
      return text.includes(id)
    } catch {
      return false
    }
  }
}

/** The frontmatter the app gives a new note (`id`, `created`) followed by `body`. */
export function noteText(id: string, created: Date, body: string): string {
  return `---\nid: ${id}\ncreated: ${created.toISOString()}\n---\n${body.replace(/\n*$/u, '\n')}`
}
