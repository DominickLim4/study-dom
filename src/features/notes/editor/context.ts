import type { VaultPath } from '@/platform/types'
import type { ResolvedLink } from '@/vault'
import type { LinkSuggestion } from '@/features/notes/workspace/link-directory'

/** What the editor needs from the app around it; one per open note. */
export interface NoteEditorContext {
  /** The path of the note being edited (it changes when the note is followed to a new place). */
  path: () => VaultPath
  links: {
    resolve(target: string, from: VaultPath): ResolvedLink | null
    suggest(query: string, from: VaultPath): LinkSuggestion[]
    /** Called when resolutions may have changed (a note was created, renamed, deleted). */
    subscribe(listener: () => void): () => void
    /** Resolves once the vault's files are known (or after a short wait if they cannot be). */
    whenLoaded(): Promise<void>
  }
  /** Opens a note, as a link click does; `beside` when clicked with the modifier. */
  openNote(path: VaultPath, options?: { beside?: boolean }): void
  /** Creates the note an unresolved link names, then opens it. */
  createLinkedNote(target: string): void
  /** An object URL for a vault file shown inline; released when no longer shown. */
  images: {
    acquire(path: VaultPath): Promise<string>
    release(path: VaultPath): void
  }
  /** Stores a pasted or dropped file in the vault and returns its path. */
  addAttachment(file: File): Promise<VaultPath>
  /** The text a link to `path` written in the note at `from` must have (name or path). */
  linkTextFor(path: VaultPath, from: VaultPath): string
  /** A short status message for screen readers and the status line. */
  announce(message: string, tone?: 'positive' | 'negative'): void
  /** ⌘ instead of Ctrl in shortcut hints. */
  apple: boolean
}
