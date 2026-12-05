import {
  DEFAULT_READER_PREFS,
  parseReaderPrefs,
  withModuleOpen,
  withModuleRenamed,
  type ReaderPrefs,
  type ReaderPrefsControls,
} from '@/features/courses/reader/prefs'
import type { LocalStore } from '@/platform/types'

// The course screen's device preferences as a small store: read once when the vault opens, and
// every change saved on the device before it is shown, so a reload never finds the screen other
// than the person left it. Changes are written one after another, in the order they were made.

const PREFS_KEY = 'course-reader'

export type ReaderPrefsStore = ReaderPrefsControls

export function createReaderPrefs(local: LocalStore): ReaderPrefsStore {
  let value: ReaderPrefs | null = null
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const listener of [...listeners]) listener()
  }
  let queue: Promise<void> = local.get<unknown>(PREFS_KEY).then(
    (stored) => {
      value = parseReaderPrefs(stored)
      emit()
    },
    () => {
      value = DEFAULT_READER_PREFS
      emit()
    },
  )
  const change = (next: (current: ReaderPrefs) => ReaderPrefs): Promise<void> => {
    queue = queue.then(async () => {
      const current = value ?? DEFAULT_READER_PREFS
      const changed = next(current)
      if (changed === current) return
      // Saved first; a device that refuses still gets the change for this page.
      await local.set(PREFS_KEY, changed).catch(() => undefined)
      value = changed
      emit()
    })
    return queue
  }
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setCollapsed: (collapsed) =>
      change((current) => (current.collapsed === collapsed ? current : { ...current, collapsed })),
    setWidth: (width) =>
      change((current) => (current.width === width ? current : { ...current, width })),
    setModuleOpen: (course, module, open) =>
      change((current) =>
        current.modules[course]?.[module] === open
          ? current
          : withModuleOpen(current, course, module, open),
      ),
    renameModule: (course, from, to) =>
      change((current) => withModuleRenamed(current, course, from, to)),
  }
}
