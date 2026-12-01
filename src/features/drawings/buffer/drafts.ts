import { z } from 'zod'
import type { RecoveryStore, Stat, VaultPath } from '@/platform/types'
import { parseDrawing, serializeDrawing, type DrawingScene } from '@/vault'

/**
 * The unsaved scene of one drawing, kept on the device while a save is pending, with the stat of
 * the file it was based on. Written shortly after each change and at once when the page is hidden
 * or closed, so it survives the page going away before the save; removed once the save is
 * confirmed.
 */
export interface DrawingDraft {
  v: 1
  path: VaultPath
  base: Stat
  scene: DrawingScene
  /** When the draft was written (ISO). */
  at: string
}

/**
 * The longest draft kept on the device, in characters. The recovery store is the browser's
 * localStorage (about 5 MB per site, shared with the drafts of notes); a scene larger than this
 * (pasted images, usually) is not copied there and depends on the save made when the page hides.
 */
export const MAX_DRAFT_CHARS = 1_500_000

const PREFIX = 'drawing:'

const draftSchema = z.object({
  v: z.literal(1),
  path: z.string().min(1),
  base: z.object({ size: z.number().int().nonnegative(), mtime: z.number() }),
  scene: z.object({ elements: z.array(z.unknown()), files: z.record(z.string(), z.unknown()) }),
  at: z.string(),
})

/** Reads a draft written by a DrawingDrafts store; throws if it is not one (or not a scene). */
export function parseDrawingDraft(value: string): DrawingDraft {
  const parsed = draftSchema.parse(JSON.parse(value) as unknown)
  // The scene must read as a drawing would, or it could not be shown or saved.
  const { scene } = parseDrawing(serializeDrawing(parsed.scene as unknown as DrawingScene))
  return { v: 1, path: parsed.path, base: parsed.base, scene, at: parsed.at }
}

export function drawingDraftKey(path: VaultPath): string {
  return PREFIX + path
}

export interface DraftEntry {
  key: string
  value: string
}

/** Drafts of drawings in this page's recovery store. */
export interface DrawingDrafts {
  /**
   * Replaces the draft of `draft.path`. Returns 'too-large' (and removes the older draft, which
   * would no longer be the latest) when it does not fit; throws VaultFsError('quota' |
   * 'unavailable') when the device refuses it.
   */
  write(draft: DrawingDraft): 'kept' | 'too-large'
  remove(path: VaultPath): void
  /** Removes an entry by its key, for drafts listed by `list`. */
  forget(key: string): void
  /** Every drawing draft of this page, including those adopted from pages that closed. */
  list(): DraftEntry[]
}

export function createDrawingDrafts(store: RecoveryStore): DrawingDrafts {
  return {
    write(draft) {
      const value = JSON.stringify(draft)
      if (value.length > MAX_DRAFT_CHARS) {
        store.remove(drawingDraftKey(draft.path))
        return 'too-large'
      }
      store.set(drawingDraftKey(draft.path), value)
      return 'kept'
    },
    remove(path) {
      store.remove(drawingDraftKey(path))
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
