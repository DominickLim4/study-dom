import type { VaultPath } from '@/platform/types'
import { headingKey, pathKey } from '@/vault'

// What the course screen remembers on the device: whether the topics are folded away, how wide
// the reading column is, and which modules of each course are open. Plain data, read back from
// the device with every value checked; the app keeps it in a small store (saved before shown).

export type ReaderWidth = 'comfortable' | 'wide'

export interface ReaderPrefs {
  /** The topics folded away beside the text (a narrow pane shows them as a drawer anyway). */
  collapsed: boolean
  width: ReaderWidth
  /** By course (courseKey), by module (moduleKey): open or closed, as the person left it. */
  modules: Readonly<Record<string, Readonly<Record<string, boolean>>>>
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  collapsed: false,
  width: 'comfortable',
  modules: {},
}

/** Courses whose modules are remembered; the ones touched longest ago are forgotten first. */
export const MAX_REMEMBERED_COURSES = 60
/** Modules remembered per course (a course with more keeps the latest choices). */
export const MAX_REMEMBERED_MODULES = 200

/** The key a course is remembered by: its folder, compared as the vault compares names. */
export function courseKey(dir: VaultPath): string {
  return pathKey(dir)
}

/** The key a module is remembered by: its heading, compared without case or extra spaces. */
export function moduleKey(title: string): string {
  return headingKey(title)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Prefs read back from the device: anything missing or not understood takes its default. */
export function parseReaderPrefs(value: unknown): ReaderPrefs {
  if (!isRecord(value)) return DEFAULT_READER_PREFS
  const modules: Record<string, Record<string, boolean>> = {}
  const stored = isRecord(value['modules']) ? value['modules'] : {}
  for (const [course, entry] of Object.entries(stored).slice(-MAX_REMEMBERED_COURSES)) {
    if (!isRecord(entry)) continue
    const kept: Record<string, boolean> = {}
    for (const [module, open] of Object.entries(entry).slice(-MAX_REMEMBERED_MODULES)) {
      if (typeof open === 'boolean') kept[module] = open
    }
    modules[course] = kept
  }
  return {
    collapsed: typeof value['collapsed'] === 'boolean' ? value['collapsed'] : false,
    width: value['width'] === 'wide' ? 'wide' : 'comfortable',
    modules,
  }
}

/**
 * The prefs with a module of a course open or closed. The course moves to the end (the most
 * recent), and the oldest courses beyond the limit are forgotten.
 */
export function withModuleOpen(
  prefs: ReaderPrefs,
  course: string,
  module: string,
  open: boolean,
): ReaderPrefs {
  const others = Object.entries(prefs.modules).filter(([key]) => key !== course)
  const previous = Object.entries(prefs.modules[course] ?? {}).filter(([key]) => key !== module)
  const entries = [...previous, [module, open] as const].slice(-MAX_REMEMBERED_MODULES)
  const courses = [...others, [course, Object.fromEntries(entries)] as const].slice(
    -MAX_REMEMBERED_COURSES,
  )
  return { ...prefs, modules: Object.fromEntries(courses) }
}

/**
 * The prefs with a module's remembered state moved from its old name to its new one (a module
 * renamed in the write mode stays open or closed as the person left it). The same prefs when there
 * is nothing to move.
 */
export function withModuleRenamed(
  prefs: ReaderPrefs,
  course: string,
  from: string,
  to: string,
): ReaderPrefs {
  const before = moduleKey(from)
  const after = moduleKey(to)
  const open = prefs.modules[course]?.[before]
  if (open === undefined || before === after) return prefs
  const entries = Object.entries(prefs.modules[course] ?? {}).map(
    ([key, value]) => [key === before ? after : key, value] as const,
  )
  return { ...prefs, modules: { ...prefs.modules, [course]: Object.fromEntries(entries) } }
}

/** The device preferences as the course screen uses them; the app keeps the store. */
export interface ReaderPrefsControls {
  /** Null until the device answered: the screen waits for it before drawing the topics. */
  getSnapshot: () => ReaderPrefs | null
  subscribe: (listener: () => void) => () => void
  setCollapsed: (collapsed: boolean) => Promise<void>
  setWidth: (width: ReaderWidth) => Promise<void>
  setModuleOpen: (course: string, module: string, open: boolean) => Promise<void>
  /** Moves a module's remembered state to its new name (see withModuleRenamed). */
  renameModule: (course: string, from: string, to: string) => Promise<void>
}
