import { blogModule } from '@/features/blog'
import { HOME_BLOCKS } from '@/features/home/blocks'
import { problemsModule } from '@/features/problems'
import { questionsModule } from '@/features/questions'
import { readingsModule } from '@/features/readings'
import { tasksModule } from '@/features/tasks'
import { tracksModule } from '@/features/tracks'
import { installModules, installNavigation, type AnyModule, type ReservedNames } from '@/kernel'
import { TOUR_IDS } from './guides/tours'
import { APP_SLOT_KEYS } from './note-slots'
import { CORE_SLUGS, appNavigation } from './router'
import { CORE_AREAS, CORE_FOLDERS } from './shell/nav-model'

// The modules the app runs with: a module enters the app with one line here (its `module.ts`,
// which never imports its screen). The shell reads their declarations from the registry. The order
// is the palette's: the modules' commands come in one block, module by module.

export const APP_MODULES: readonly AnyModule[] = [
  // First: its commands come right after Flashcards', near where they were before it moved.
  tracksModule,
  questionsModule,
  readingsModule,
  blogModule,
  problemsModule,
  // Last: its commands come right after Problemas', the nearest to where they were before it moved.
  tasksModule,
]

/**
 * What the app keeps for itself: the first segments of its own URLs, the ids of its own areas and
 * guides (a module's id is also its area's and its guide's), the ids of Início's own blocks, and
 * the keys the app fills itself in the notes' slots.
 */
export const RESERVED_NAMES: ReservedNames = {
  slugs: CORE_SLUGS,
  areas: [...new Set<string>([...CORE_AREAS, ...TOUR_IDS])],
  blocks: HOME_BLOCKS,
  slotKeys: APP_SLOT_KEYS,
  folders: CORE_FOLDERS,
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
