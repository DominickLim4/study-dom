import { readingsModule } from '@/features/readings'
import { installModules, installNavigation, type AnyModule, type ReservedNames } from '@/kernel'
import { TOUR_IDS } from './guides/tours'
import { CORE_SLUGS, appNavigation } from './router'
import { CORE_AREAS } from './shell/nav-model'

// The modules the app runs with: a module enters the app with one line here (its `module.ts`,
// which never imports its screen). The shell reads their declarations from the registry.

export const APP_MODULES: readonly AnyModule[] = [readingsModule]

/**
 * Areas of the app that are modules already, while the navigation, "Novo", the menu bar and the
 * guides still know them by the app's own tables (B1, T6 to T9): their ids are taken by their own
 * modules, so the app does not keep them from the registry. Every other area of the app stays
 * reserved.
 */
export const AREAS_NOW_MODULES: readonly string[] = ['readings']

/**
 * What the app keeps for itself: the first segments of its own URLs, and the ids of its own areas
 * and guides (a module's id is also its area's and its guide's).
 */
export const RESERVED_NAMES: ReservedNames = {
  slugs: CORE_SLUGS,
  areas: [...new Set<string>([...CORE_AREAS, ...TOUR_IDS])].filter(
    (area) => !AREAS_NOW_MODULES.includes(area),
  ),
}

/**
 * Installs the modules (checked against what the app reserves) and the navigation they move by,
 * before the first render; the returned function takes both away again (tests).
 */
export function startModules(modules: readonly AnyModule[] = APP_MODULES): () => void {
  const undoModules = installModules(modules, RESERVED_NAMES)
  const undoNavigation = installNavigation(appNavigation)
  return () => {
    undoNavigation()
    undoModules()
  }
}
