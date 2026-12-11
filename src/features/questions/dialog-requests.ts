import { useSyncExternalStore } from 'react'
import type { VaultPath } from '@/platform/types'

// The dialogs of Questões asked for from anywhere (the palette, "Novo", the screen): a command sets
// the one to open, and the module's provider, mounted while a vault is open, loads the dialogs on
// the first request and shows it; closing it clears the request.

export type QuestionsDialog =
  | { kind: 'question'; topic?: VaultPath }
  | { kind: 'topic' }
  | { kind: 'paste'; mode: 'paste' | 'generate'; topic?: VaultPath }

let open: QuestionsDialog | null = null
const listeners = new Set<() => void>()

function set(next: QuestionsDialog | null): void {
  if (open === next) return
  open = next
  for (const listener of [...listeners]) listener()
}

export function openDialog(dialog: QuestionsDialog): void {
  set(dialog)
}

export function closeDialog(): void {
  set(null)
}

export function currentDialog(): QuestionsDialog | null {
  return open
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The dialog asked for; re-renders when another is asked for or it closes. */
export function useDialogRequest(): QuestionsDialog | null {
  return useSyncExternalStore(subscribe, currentDialog, currentDialog)
}
