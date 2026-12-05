import type { ComponentType } from 'react'
import type { VaultPath } from '@/platform/types'
import type { ResolvedLink } from '@/vault'
import type { LinkSuggestion } from '@/features/notes/workspace/link-directory'

/** A view of a vault file drawn inside the note (a drawing's preview), made by the app. */
export interface EmbedPreview {
  element: HTMLElement
  destroy(): void
}

/** Previews of embedded files the notes feature does not draw itself; given by the app. */
export interface EmbedPreviews {
  /** A preview of the file at `path`, or null when files of its kind have none. */
  create(path: VaultPath, label: string): EmbedPreview | null
}

/** A fenced code block of a note, as handed to the component the app registered for its language. */
export interface FencedBlockSource {
  /** The fence's language word, as written (`quiz`). */
  language: string
  /** The text between the fences, as in the document. */
  source: string
}

export interface FencedBlockProps extends FencedBlockSource {
  /** The note the block is in. */
  path: VaultPath
  /** False when the block sits inside another block (a list item, a quote). */
  topLevel: boolean
  /** The blocks of the note before this one whose language has a component, in order. */
  earlier: readonly FencedBlockSource[]
  /**
   * Given while the note is editable: puts `source` in place of the block's text, as an edit of
   * the note (undone like any other). A component offers it to change the block by a form.
   */
  replaceSource?: (source: string) => void
}

/**
 * Why a pasted, dropped or chosen file was not stored, in words for the person: the editor shows
 * the message instead of a generic failure.
 */
export class AttachmentRefusal extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AttachmentRefusal'
  }
}

/**
 * Components that draw fenced code blocks instead of their code, by the fence's language; given by
 * the app. Drawing never changes the document: the source stays in the note, and the block's
 * toggle shows it for editing.
 */
export type FencedBlockRenderers = Readonly<Record<string, ComponentType<FencedBlockProps>>>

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
  /** Previews of embeds such as drawings; without it they are labelled chips. */
  embeds?: EmbedPreviews
  /** Creates an empty drawing and returns its path; without it the / menu offers none. */
  createDrawing?: () => Promise<VaultPath>
  /** Components for fenced blocks of some languages; blocks of other languages show their code. */
  blocks?: FencedBlockRenderers
}
