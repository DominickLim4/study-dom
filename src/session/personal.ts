import { useCallback, useMemo, useSyncExternalStore } from 'react'
import type { VaultFS, VaultPath } from '@/platform/types'
import {
  SETTINGS_PATH,
  addCustomTheme,
  addTreeSection,
  orderTreeFolders,
  orderTreeSections,
  placeTreeFolder,
  readCustomThemes,
  readNotesTreeLayout,
  removeCustomTheme,
  removeTreeSection,
  renameCustomTheme,
  renameTreeSection,
  treeFolderMoved,
  updateCustomTheme,
  writeNoteMarker,
  type CustomTheme,
  type CustomThemeInput,
  type CustomThemePatch,
  type MarkerWriteResult,
  type NoteMarker,
  type NotesTreeLayout,
  type NotesTreeLayoutRead,
} from '@/vault'
import type { Measured } from './react'
import { useOpenVault, useSession } from './react'
import type { Session } from './session'

// What the person arranged and chose that lives in the vault's shared settings (the separators and
// order of the notes tree, the created themes), read once per vault and shared by every screen
// that shows it, read again when the settings file changes (this tab, another tab, a sync); and
// the importance marker of a note, written after the editor saved that note.
//
// Folder appearances come with the index's tree (TreeEntry.appearance) and are written with
// writeFolderAppearance(useOpenVault().fs, …); the banner is in '@/session/profile'.

export interface SettingsStore<T> {
  get: () => Measured<T>
  /** Watching starts with the first listener (and reads), and stops with the last. */
  subscribe: (listener: () => void) => () => void
  reload: () => void
  /** Shows a value just written by this page, over any read still on its way. */
  show: (value: T) => void
}

/** A value read from the vault's settings, kept up to date while someone listens. */
export function createSettingsStore<T>(
  fs: VaultFS,
  read: (fs: VaultFS) => Promise<T>,
): SettingsStore<T> {
  let state: Measured<T> = { status: 'loading' }
  let reading = 0
  let stopWatching: (() => void) | null = null
  const listeners = new Set<() => void>()
  const set = (next: Measured<T>) => {
    state = next
    for (const listener of [...listeners]) listener()
  }
  const store: SettingsStore<T> = {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener)
      if (stopWatching === null) {
        stopWatching = fs.watch((paths) => {
          if (paths.some((path) => path === '' || path === SETTINGS_PATH)) store.reload()
        })
        store.reload()
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && stopWatching !== null) {
          stopWatching()
          stopWatching = null
        }
      }
    },
    reload() {
      const mine = ++reading
      read(fs).then(
        (value) => {
          if (mine === reading) set({ status: 'ready', value })
        },
        (error: unknown) => {
          if (mine === reading) set({ status: 'error', detail: String(error) })
        },
      )
    },
    show(value) {
      reading++
      set({ status: 'ready', value })
    },
  }
  return store
}

const treeStores = new WeakMap<VaultFS, SettingsStore<NotesTreeLayoutRead>>()
const themeStores = new WeakMap<
  VaultFS,
  SettingsStore<{ themes: CustomTheme[]; unreadable: boolean }>
>()

function cached<T>(map: WeakMap<VaultFS, T>, fs: VaultFS, create: () => T): T {
  let value = map.get(fs)
  if (value === undefined) {
    value = create()
    map.set(fs, value)
  }
  return value
}

/** The notes tree layout of the vault in `fs`, one store per vault. */
export function notesTreeStore(fs: VaultFS): SettingsStore<NotesTreeLayoutRead> {
  return cached(treeStores, fs, () => createSettingsStore(fs, readNotesTreeLayout))
}

/** The created themes of the vault in `fs`, one store per vault. */
export function customThemesStore(
  fs: VaultFS,
): SettingsStore<{ themes: CustomTheme[]; unreadable: boolean }> {
  return cached(themeStores, fs, () => createSettingsStore(fs, readCustomThemes))
}

/**
 * Sets the importance marker of the note at `path`: what the editor holds for that note is saved
 * first; if it cannot be (a conflict, a storage error), nothing is written (`unsaved`). Then only
 * the `marker` line is written (see writeNoteMarker). A note open in the editor follows the change
 * like any change made elsewhere.
 */
export async function setNoteMarker(
  session: Pick<Session, 'flushPending' | 'vaultFs'>,
  path: VaultPath,
  marker: NoteMarker,
): Promise<MarkerWriteResult | { status: 'unsaved' }> {
  const fs = session.vaultFs()
  if (fs === null) throw new Error('setNoteMarker needs an open vault')
  if (!(await session.flushPending(path))) return { status: 'unsaved' }
  return writeNoteMarker(fs, path, marker)
}

/** setNoteMarker for the open vault. */
export function useNoteMarkerWriter(): (
  path: VaultPath,
  marker: NoteMarker,
) => Promise<MarkerWriteResult | { status: 'unsaved' }> {
  const session = useSession()
  return useCallback((path, marker) => setNoteMarker(session, path, marker), [session])
}

function useStore<T>(store: SettingsStore<T>): Measured<T> {
  return useSyncExternalStore(store.subscribe, store.get)
}

export interface NotesTreeLayoutState {
  state: Measured<NotesTreeLayoutRead>
  /** Each action writes and shows the layout as written; NotesTreeError when refused. */
  addSection: (name: string) => Promise<{ layout: NotesTreeLayout; id: string }>
  renameSection: (id: string, name: string) => Promise<NotesTreeLayout>
  removeSection: (id: string) => Promise<NotesTreeLayout>
  orderSections: (ids: readonly string[]) => Promise<NotesTreeLayout>
  placeFolder: (
    folder: VaultPath,
    section: string | null,
    index?: number,
  ) => Promise<NotesTreeLayout>
  orderFolders: (section: string | null, folders: readonly VaultPath[]) => Promise<NotesTreeLayout>
  /** Call after renaming or moving a top-level folder (`to` null: deleted or moved down). */
  folderMoved: (from: VaultPath, to: VaultPath | null) => Promise<NotesTreeLayout>
}

/** The separators and manual order of the notes tree's first level, with the actions on them. */
export function useNotesTreeLayout(): NotesTreeLayoutState {
  const { fs } = useOpenVault()
  const store = notesTreeStore(fs)
  const state = useStore(store)
  return useMemo(() => {
    const shown = async (written: Promise<NotesTreeLayout>) => {
      const layout = await written
      store.show({ ...layout, unreadable: false })
      return layout
    }
    return {
      state,
      addSection: async (name) => {
        const added = await addTreeSection(fs, name)
        store.show({ ...added.layout, unreadable: false })
        return added
      },
      renameSection: (id, name) => shown(renameTreeSection(fs, id, name)),
      removeSection: (id) => shown(removeTreeSection(fs, id)),
      orderSections: (ids) => shown(orderTreeSections(fs, ids)),
      placeFolder: (folder, section, index) => shown(placeTreeFolder(fs, folder, section, index)),
      orderFolders: (section, folders) => shown(orderTreeFolders(fs, section, folders)),
      folderMoved: (from, to) => shown(treeFolderMoved(fs, from, to)),
    }
  }, [fs, store, state])
}

export interface CustomThemesState {
  state: Measured<{ themes: CustomTheme[]; unreadable: boolean }>
  /** Each action writes and shows the list as written; CustomThemeError when refused. */
  add: (input: CustomThemeInput) => Promise<CustomTheme>
  update: (id: string, patch: CustomThemePatch) => Promise<CustomTheme[]>
  rename: (id: string, name: string) => Promise<CustomTheme[]>
  remove: (id: string) => Promise<CustomTheme[]>
}

/** The themes created in the vault (they follow it to every device), with the actions on them. */
export function useCustomThemes(): CustomThemesState {
  const { fs } = useOpenVault()
  const store = customThemesStore(fs)
  const state = useStore(store)
  return useMemo(() => {
    const shown = async (written: Promise<CustomTheme[]>) => {
      const themes = await written
      store.show({ themes, unreadable: false })
      return themes
    }
    return {
      state,
      add: async (input) => {
        const added = await addCustomTheme(fs, input)
        store.show({ themes: added.themes, unreadable: false })
        return added.theme
      },
      update: (id, patch) => shown(updateCustomTheme(fs, id, patch)),
      rename: (id, name) => shown(renameCustomTheme(fs, id, name)),
      remove: (id) => shown(removeCustomTheme(fs, id)),
    }
  }, [fs, store, state])
}
