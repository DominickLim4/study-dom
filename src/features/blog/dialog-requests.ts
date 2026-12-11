import { useSyncExternalStore } from 'react'
import type { VaultPath } from '@/platform/types'
import { pathKey } from '@/vault'

// What the blog is asked from anywhere (the palette, "Novo", its screen) and its provider does:
// a dialog to show ("Configurar blog", "Exportar como site") and a new post to make. The
// provider, mounted while a vault is open, loads the dialogs on the first request; closing one
// clears it. A post just made is remembered here until its bar's title takes the keyboard.

export type BlogDialog = 'settings' | 'export'

let open: BlogDialog | null = null
const listeners = new Set<() => void>()

function set(next: BlogDialog | null): void {
  if (open === next) return
  open = next
  for (const listener of [...listeners]) listener()
}

export function openDialog(dialog: BlogDialog): void {
  set(dialog)
}

export function closeDialog(): void {
  set(null)
}

export function currentDialog(): BlogDialog | null {
  return open
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The dialog asked for; re-renders when another is asked for or it closes. */
export function useDialogRequest(): BlogDialog | null {
  return useSyncExternalStore(subscribe, currentDialog, currentDialog)
}

let maker: (() => void) | null = null

/** Makes a new post (a draft dated today) and opens it, through the provider mounted now. */
export function newPost(): void {
  maker?.()
}

/** The provider makes new posts with `make` until the returned function is called. */
export function provideNewPost(make: () => void): () => void {
  maker = make
  return () => {
    if (maker === make) maker = null
  }
}

let focusTitle: string | null = null

/** The post just made: its bar's title takes the keyboard when it shows. */
export function markTitleFocus(path: VaultPath | null): void {
  focusTitle = path === null ? null : pathKey(path)
}

/** True once for the post just made, so its bar's title takes the keyboard. */
export function takeTitleFocus(path: VaultPath): boolean {
  if (focusTitle !== pathKey(path)) return false
  focusTitle = null
  return true
}
