import type { JSONContent } from '@tiptap/core'
import { z } from 'zod'
import type { RecoveryStore, Stat, VaultPath } from '@/platform/types'
import { isFrontmatterYaml } from '@/vault'

/**
 * Unsaved text of one note, kept on the device while a save is pending: the document being edited
 * and the stat of the file it was based on. Written synchronously on every edit, so it survives
 * the page closing before the save; removed once the save is confirmed.
 */
export interface Draft {
  v: 1
  path: VaultPath
  /** The stat of the file the edits apply to. */
  base: Stat
  /** The frontmatter of that file, for a copy when the file is gone. */
  frontmatterRaw: string | null
  doc: JSONContent
  /** When the draft was written (ISO). */
  at: string
  /** Frontmatter keys changed and not saved, in order: a one-line YAML value, or null to remove. */
  frontmatter?: [string, string | null][]
}

const WORD = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u

const draftSchema = z.object({
  v: z.literal(1),
  path: z.string().min(1),
  base: z.object({ size: z.number().int().nonnegative(), mtime: z.number() }),
  frontmatterRaw: z.string().nullable(),
  doc: z.looseObject({ type: z.literal('doc') }),
  at: z.string(),
  // Written by the app only with keys it can write unquoted and values as one-line YAML it
  // writes itself (frontmatterYamlOf); anything else is not its draft.
  frontmatter: z
    .array(z.tuple([z.string().regex(WORD), z.string().refine(isFrontmatterYaml).nullable()]))
    .optional(),
})

/** Reads a draft written by `serializeDraft`; throws if it is not one. */
export function parseDraft(value: string): Draft {
  const { frontmatter, ...parsed } = draftSchema.parse(JSON.parse(value) as unknown)
  return frontmatter === undefined ? parsed : { ...parsed, frontmatter }
}

export function serializeDraft(draft: Draft): string {
  return JSON.stringify(draft)
}

export interface DraftEntry {
  key: string
  value: string
}

/** Drafts of notes in this page's recovery store. */
export interface DraftStore {
  /** Replaces the draft of `draft.path`. Throws VaultFsError('quota' | 'unavailable'). */
  write(draft: Draft): void
  remove(path: VaultPath): void
  /** Removes an entry by its key, for drafts listed by `list`. */
  forget(key: string): void
  /** Every draft entry of this page, including those adopted from pages that closed. */
  list(): DraftEntry[]
}

const PREFIX = 'note:'

/** The recovery store key of the draft of `path`. */
export function draftKey(path: VaultPath): string {
  return PREFIX + path
}

export function createDraftStore(store: RecoveryStore): DraftStore {
  return {
    write(draft) {
      store.set(draftKey(draft.path), serializeDraft(draft))
    },
    remove(path) {
      store.remove(draftKey(path))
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
