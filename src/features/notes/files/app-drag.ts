import type { VaultPath } from '@/platform/types'

// The drag started in this page of the app (a row of the tree, a note of the Notas entry), if any.
// A drop is taken only for it: what another page, another tab of the app or a file manager drags
// can say it carries one of our paths, but it never started here.

let dragging: VaultPath | null = null

/** A row or note of the app started being dragged. */
export function startAppDrag(path: VaultPath): void {
  dragging = path
}

/** The drag ended (dropped or not). */
export function endAppDrag(): void {
  dragging = null
}

/** The path dragged from this page; null when no drag started here is under way. */
export function appDragPath(): VaultPath | null {
  return dragging
}
