import type { LocalStore, VaultPath } from '@/platform/types'
import { pathKey } from '@/vault'

// The draft of "Explicar de memória" lives on the device (platform.local), never in the vault: what
// the person typed and whether the explanation was open, so a reload comes back to it. One per
// vault (the vaultId of .studydom/vault.json) and note path; a renamed note leaves its draft behind.

export interface ExplainDraft {
  text: string
  /** The note was hidden behind the explanation: a reload opens it that way again. */
  open: boolean
}

interface Stored extends ExplainDraft {
  v: 1
}

export interface ExplainDrafts {
  load(path: VaultPath): Promise<ExplainDraft | null>
  /** An empty draft that is not open is forgotten. */
  save(path: VaultPath, draft: ExplainDraft): Promise<void>
  discard(path: VaultPath): Promise<void>
}

/** `explain-draft:<vaultId>:<path>`, the path compared as the vault compares it. */
export function explainDraftKey(vaultId: string, path: VaultPath): string {
  return `explain-draft:${vaultId}:${pathKey(path)}`
}

function isStored(value: unknown): value is Stored {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    record['v'] === 1 && typeof record['text'] === 'string' && typeof record['open'] === 'boolean'
  )
}

export function createExplainDrafts(local: LocalStore, vaultId: string): ExplainDrafts {
  const key = (path: VaultPath) => explainDraftKey(vaultId, path)
  return {
    async load(path) {
      const stored = await local.get<unknown>(key(path))
      return isStored(stored) ? { text: stored.text, open: stored.open } : null
    },
    save(path, draft) {
      if (!draft.open && draft.text.trim() === '') return local.delete(key(path))
      const stored: Stored = { v: 1, text: draft.text, open: draft.open }
      return local.set(key(path), stored)
    },
    discard(path) {
      return local.delete(key(path))
    },
  }
}
