import type { VaultPath } from '@/platform/types'

type Listener = (paths: VaultPath[]) => void

/** Delivers change notifications asynchronously; a failing listener never stops the others. */
export class ChangeListeners {
  private readonly listeners = new Set<Listener>()

  get size(): number {
    return this.listeners.size
  }

  add(listener: Listener): () => void {
    // A wrapper per subscription, so subscribing the same function twice yields two subscriptions.
    const subscription: Listener = (paths) => {
      listener(paths)
    }
    this.listeners.add(subscription)
    return () => {
      this.listeners.delete(subscription)
    }
  }

  emit(paths: VaultPath[]): void {
    for (const listener of this.listeners) {
      queueMicrotask(() => {
        if (!this.listeners.has(listener)) return
        try {
          listener([...paths])
        } catch (error) {
          ;(globalThis as { reportError?: (error: unknown) => void }).reportError?.(error)
        }
      })
    }
  }
}
