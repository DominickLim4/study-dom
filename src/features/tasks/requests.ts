import type { IndexedTask } from '@/vault'

// What the rest of the app asks of Tarefas and the provider, mounted while a vault is open, does:
// opening the quick capture (the palette, "Novo", the screen's button) and ticking a task (the
// strip of the Atenção mode). Without the provider, nothing opens and nothing is ticked.

let capture: (() => void) | null = null
let toggler: ((task: IndexedTask, checked: boolean) => Promise<boolean>) | null = null

/** Opens the quick capture, through the provider mounted now. */
export function openCapture(): void {
  capture?.()
}

/** Ticks or unticks a task by the provider's writer; true once it is saved, false without one. */
export function toggleTask(task: IndexedTask, checked: boolean): Promise<boolean> {
  return toggler === null ? Promise.resolve(false) : toggler(task, checked)
}

/** The provider's ways to open the capture and to tick, until the returned function is called. */
export function provideRequests(
  open: () => void,
  toggle: (task: IndexedTask, checked: boolean) => Promise<boolean>,
): () => void {
  capture = open
  toggler = toggle
  return () => {
    if (capture === open) capture = null
    if (toggler === toggle) toggler = null
  }
}
