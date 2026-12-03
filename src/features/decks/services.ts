import type { VaultPath } from '@/platform/types'
import type { RecordResult, ReviewInput } from '@/vault'

/** What the flashcard screens need from the app; navigation stays in the pane they are shown in. */
export interface DecksServices {
  categoryHref: (path: VaultPath) => string
  deckHref: (dir: VaultPath) => string
  /** `beside`: in the pane beside this one. */
  openCategory: (path: VaultPath, beside?: boolean) => void
  openDeck: (dir: VaultPath, beside?: boolean, options?: { replace?: boolean }) => void
  /** Opens the pack's deck.md in the notes editor. */
  openFile: (path: VaultPath, beside?: boolean) => void
  /** Records an answer as the card's `review` event, as of `at`, through the device's outbox. */
  recordReview: (input: ReviewInput, at: Date) => Promise<RecordResult>
  /** Moves the pack's folder to the trash (with the app's undo); false when it did not go. */
  trashDeck: (dir: VaultPath) => Promise<boolean>
  announce: (message: string, tone?: 'positive' | 'negative') => void
  /** "Novo pacote" in `category`, from the app's dialog. */
  newDeck: (category: VaultPath) => void
  /** "Nova categoria" inside `category`. */
  newCategory: (category: VaultPath) => void
}
