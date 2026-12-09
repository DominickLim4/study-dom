import type { VaultPath } from '@/platform/types'
import type { Route } from '@/app/router'
import { pathKey } from '@/vault'
import { setRoute, type PaneLayout } from './layout'

/** Whether `path` is `dir` or something inside it, as the vault compares paths. */
function within(path: VaultPath, dir: VaultPath): boolean {
  const own = pathKey(path)
  const parent = pathKey(dir)
  return own === parent || own.startsWith(`${parent}/`)
}

/**
 * What a pane shows instead once `removed` (a file or folder) went to the trash from this page: a
 * file shown without a tab goes back to the notes, a course (its presentation or a lesson, read or
 * written) to the list of courses. Notes are not here: their tabs close with them.
 */
export function fallbackAfterRemoval(route: Route, removed: VaultPath): Route | null {
  if ((route.name === 'file' || route.name === 'drawing') && within(route.path, removed)) {
    return { name: 'notes', resume: false }
  }
  if (route.name === 'course' && within(route.dir, removed)) return { name: 'courses' }
  return null
}

/** Every pane of `layout` that showed something of `removed`, on its fallback. */
export function afterRemoval(layout: PaneLayout, removed: VaultPath): PaneLayout {
  let next = layout
  for (const pane of layout.panes) {
    const fallback = fallbackAfterRemoval(pane.route, removed)
    if (fallback !== null) next = setRoute(next, pane.id, fallback)
  }
  return next
}
