import type { LocalStore } from '@/platform/types'
import {
  DEFAULT_READER_PREFS,
  parseReaderPrefs,
  withModuleOpen,
  withModuleRenamed,
  type ReaderPrefs,
  type ReaderPrefsControls,
} from './reader/prefs'
import {
  parsePretestEnabled,
  parsePretestSeen,
  withPretestSeen,
  type PretestControls,
  type PretestState,
} from './reader/pretest'

// What Cursos keeps on this device (never in the vault), as small stores over the device's store
// the app hands a module: the course screen's preferences and "Antes de ler". Each is read once
// when the vault opens; every change is saved before it is shown, one after another, in the order
// it was made, and a device that refuses to save still gets the change for this page. The keys and
// the shapes are the ones the app has always written (values documented in ./reader/prefs.ts and
// ./reader/pretest.ts), so a device keeps what it had. Light: the first load carries it.

/** The course screen's preferences, for every vault: topics folded, width, sections open. */
export const READER_PREFS_KEY = 'course-reader'

/** "Perguntar antes da aula", for every vault: `{ v: 1, enabled }`. */
export const PRETEST_KEY = 'lesson-pretest'

/** The lessons whose step before them is behind, in the vault `vaultId`: `{ v: 1, lessons }`. */
export function pretestSeenKey(vaultId: string): string {
  return `lesson-pretest-seen:${vaultId}`
}

/** A store that is null until read, tells its listeners, and saves each change before showing it. */
function deviceStore<T>(read: Promise<T>, fallback: T) {
  let value: T | null = null
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const listener of [...listeners]) listener()
  }
  let queue: Promise<void> = read.then(
    (stored) => {
      value = stored
      emit()
    },
    () => {
      value = fallback
      emit()
    },
  )
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** `next` gives the current value itself when nothing changes: then nothing is saved. */
    change: (next: (current: T) => T, save: (changed: T) => Promise<void>): Promise<void> => {
      queue = queue.then(async () => {
        const current = value ?? fallback
        const changed = next(current)
        if (changed === current) return
        await save(changed).catch(() => undefined)
        value = changed
        emit()
      })
      return queue
    },
  }
}

/** The course screen's preferences on this device. */
export function createReaderPrefs(local: LocalStore): ReaderPrefsControls {
  const store = deviceStore(
    local.get<unknown>(READER_PREFS_KEY).then(parseReaderPrefs),
    DEFAULT_READER_PREFS,
  )
  const change = (next: (current: ReaderPrefs) => ReaderPrefs) =>
    store.change(next, (changed) => local.set(READER_PREFS_KEY, changed))
  return {
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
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

/** "Antes de ler" on this device: the switch (every vault) and the lessons seen (this vault). */
export function createPretestStore(local: LocalStore, vaultId: string): PretestControls {
  const store = deviceStore<PretestState>(
    Promise.all([
      local.get<unknown>(PRETEST_KEY),
      local.get<unknown>(pretestSeenKey(vaultId)),
    ]).then(([enabled, seen]) => ({
      enabled: parsePretestEnabled(enabled),
      seen: parsePretestSeen(seen),
    })),
    { enabled: true, seen: [] },
  )
  return {
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
    setEnabled: (enabled) =>
      store.change(
        (current) => (current.enabled === enabled ? current : { ...current, enabled }),
        () => local.set(PRETEST_KEY, { v: 1, enabled }),
      ),
    markSeen: (key) =>
      store.change(
        (current) => {
          const seen = withPretestSeen(current.seen, key)
          return seen === current.seen ? current : { ...current, seen }
        },
        (changed) => local.set(pretestSeenKey(vaultId), { v: 1, lessons: changed.seen }),
      ),
  }
}
