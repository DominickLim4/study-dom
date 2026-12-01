import { z } from 'zod'
import type { RecoveryStore, Stat, VaultPath } from '@/platform/types'

/**
 * The unsaved text of one file of a problem (a solution, or tests.json), kept on the device while
 * a save is pending, with the stat of the file it was based on. Written shortly after each change
 * and at once when the page is hidden or closed; removed once the save is confirmed.
 */
export interface FileDraft {
  v: 1
  path: VaultPath
  base: Stat
  text: string
  /** When the draft was written (ISO). */
  at: string
}

/**
 * The longest draft kept on the device, in characters. The recovery store is the browser's
 * localStorage (about 5 MB per site, shared with notes and drawings); a longer text depends on the
 * save made when the page hides.
 */
export const MAX_DRAFT_CHARS = 1_500_000

const PREFIX = 'problem-file:'

const draftSchema = z.object({
  v: z.literal(1),
  path: z.string().min(1),
  base: z.object({ size: z.number().int().nonnegative(), mtime: z.number() }),
  text: z.string(),
  at: z.string(),
})

/** Reads a draft written by a FileDrafts store; throws if it is not one. */
export function parseFileDraft(value: string): FileDraft {
  return draftSchema.parse(JSON.parse(value) as unknown)
}

export function fileDraftKey(path: VaultPath): string {
  return PREFIX + path
}

export interface DraftEntry {
  key: string
  value: string
}

/** Drafts of problem files in this page's recovery store. */
export interface FileDrafts {
  /**
   * Replaces the draft of `draft.path`. Returns 'too-large' (and removes the older draft) when it
   * does not fit; throws VaultFsError('quota' | 'unavailable') when the device refuses it.
   */
  write(draft: FileDraft): 'kept' | 'too-large'
  remove(path: VaultPath): void
  /** Removes an entry by its key, for drafts listed by `list`. */
  forget(key: string): void
  /** Every problem-file draft of this page, including those adopted from pages that closed. */
  list(): DraftEntry[]
}

export function createFileDrafts(store: RecoveryStore): FileDrafts {
  return {
    write(draft) {
      const value = JSON.stringify(draft)
      if (value.length > MAX_DRAFT_CHARS) {
        store.remove(fileDraftKey(draft.path))
        return 'too-large'
      }
      store.set(fileDraftKey(draft.path), value)
      return 'kept'
    },
    remove(path) {
      store.remove(fileDraftKey(path))
    },
    forget(key) {
      store.remove(key)
    },
    list() {
      const entries: DraftEntry[] = []
      for (const key of store.keys()) {
        if (!key.startsWith(PREFIX)) continue
        const value = store.get(key)
        if (value !== null) entries.push({ key, value })
      }
      return entries
    },
  }
}

/** True for keys of this store, so the app can tell whether there is anything to recover. */
export function isFileDraftKey(key: string): boolean {
  return key.startsWith(PREFIX)
}
