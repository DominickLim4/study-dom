import { useSyncExternalStore } from 'react'

// "Nova leitura" asked for from the palette (or "Novo"): the command sets it and goes to the queue;
// the screen opens its form once it is shown, and clears it when the form closes.

let creating = false
const listeners = new Set<() => void>()

export function setCreating(open: boolean): void {
  if (creating === open) return
  creating = open
  for (const listener of [...listeners]) listener()
}

export function isCreating(): boolean {
  return creating
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Whether "Nova leitura" is open; re-renders when it opens or closes. */
export function useCreating(): boolean {
  return useSyncExternalStore(subscribe, isCreating, isCreating)
}
