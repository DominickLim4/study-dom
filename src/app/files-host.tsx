import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  DEFAULT_NOTE_DIR,
  createFileActions,
  displayName,
  isNotePath,
  isWithin,
  type FileActions,
  type TreeKind,
} from '@/features/notes/files'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import { pathKey } from '@/vault'
import type { PaletteVault } from './commands/CommandPalette'
import {
  legacyRecentNotesKey,
  parseRecent,
  recentKeyOfRoute,
  recentStoreKey,
  routeOf,
  withRecent,
} from './commands/findables'
import { registerCommands } from './commands/registry'
import { useCoursesHost } from './courses-host'
import { useNotesHost } from './notes-host'
import { setRoute } from './panes/layout'
import { afterRemoval } from './panes/removal'
import { usePaneActions } from './panes/pane-actions'
import { usePanes } from './panes/panes-host'
import { navigate, parseHash, routeForFile, useRoute, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { createTreeViewState, useTreeViewState, type TreeViewState } from './shell/tree-view'
import { strings } from './strings'

// File operations (create, rename, move, delete) for the whole app: the sidebar's tree, the note's
// title, the palette's commands and the Trash all go through one FileActions per open vault, which
// reports every result in the status line. Also keeps what was opened last (notes, problems,
// courses, lessons, packs, roadmaps), for the palette (see commands/findables.ts for the key).
const PHONE_QUERY = '(max-width: 640px)'

interface FilesHost {
  actions: FileActions
  local: LocalStore
  vaultId: string
  /** What the sidebar's tree shows (the person's notes, or every file), kept on the device. */
  treeView: TreeViewState
  /** The recent keys of what was opened last on this device, newest first (see findables). */
  recent: readonly string[]
  /** Leaves out of the recent list what no longer exists. */
  forgetRecent: (keys: readonly string[]) => void
  /**
   * Shows a note or file in the focused pane; `background` only adds a note's tab there, and
   * `beside` opens it in a pane beside.
   */
  openEntry: (
    path: VaultPath,
    kind: TreeKind,
    options: { background: boolean; beside?: boolean },
  ) => void
}

const FilesHostContext = createContext<FilesHost | null>(null)

/** The file the screen shows, for routes that show one. */
export function shownPath(route: Route): VaultPath | null {
  return route.name === 'note' || route.name === 'file' || route.name === 'drawing'
    ? route.path
    : null
}

/** Routes that show a file without a tab of their own: they follow it when it moves. */
function isFileView(route: Route): route is Extract<Route, { name: 'file' | 'drawing' }> {
  return route.name === 'file' || route.name === 'drawing'
}

export function FilesHostProvider({ local, children }: { local: LocalStore; children: ReactNode }) {
  const session = useSession()
  const vault = useOpenVault()
  const announce = useAnnounce()
  const { ensure } = useNotesHost()
  const { store } = usePanes()
  const panes = usePaneActions()
  const vaultId = vault.info.vaultId
  const [recent, setRecent] = useState<{ vaultId: string; keys: readonly string[] } | null>(null)
  const treeView = useMemo(() => createTreeViewState(local), [local])

  const openPath = useCallback(
    async (path: VaultPath, focus: boolean) => {
      if (!isNotePath(path)) {
        navigate(routeForFile(path))
        return
      }
      if (focus) {
        try {
          const { runtime } = await ensure()
          await runtime.workspace.prepare(path)
          runtime.requestFocus(path)
        } catch {
          // The note still opens; it just does not take the keyboard.
        }
      }
      navigate({ name: 'note', path })
    },
    [ensure],
  )

  const actions = useMemo(
    () =>
      createFileActions({
        fs: vault.fs,
        flushPending: session.flushPending,
        workspace: async () => (await ensure()).runtime.workspace,
        report: (feedback) => {
          announce(feedback.message, feedback.tone, {
            ...(feedback.action === undefined ? {} : { action: feedback.action }),
            ...(feedback.details === undefined ? {} : { details: feedback.details }),
          })
        },
        open: (path, { focus }) => {
          void openPath(path, focus)
        },
        isShown: (path) => shownPath(currentRoute()) === path,
        relocated: (from, to) => {
          // A file shown without a tab follows its rename in every pane; notes follow through
          // their tab.
          store.update((layout) => {
            let next = layout
            for (const pane of layout.panes) {
              const shown = pane.route
              if (!isFileView(shown) || !isWithin(shown.path, from)) continue
              const path =
                pathKey(shown.path) === pathKey(from) ? to : `${to}${shown.path.slice(from.length)}`
              next = setRoute(next, pane.id, routeForFile(path))
            }
            return next
          })
        },
        removed: (path) => {
          // Files shown without a tab, and courses (a course folder deleted from the tree or
          // from Cursos), leave for their area's list in every pane.
          store.update((layout) => afterRemoval(layout, path))
        },
      }),
    [announce, ensure, openPath, session, store, vault],
  )

  // A course goes to the trash as a folder deleted from the notes' tree does.
  const { trashRef } = useCoursesHost()
  useEffect(() => {
    trashRef.current = async (dir, title) => {
      const outcome = await actions.trash(dir, 'dir', { label: title })
      if (outcome.ok) return { ok: true }
      const { reason } = outcome
      return {
        ok: false,
        reason: reason === 'unsaved' || reason === 'not-found' ? reason : 'failed',
      }
    }
    return () => {
      trashRef.current = null
    }
  }, [actions, trashRef])

  // What was opened last, remembered on the device per vault: every screen that shows one thing.
  useEffect(() => {
    let alive = true
    const remember = (key: string) => {
      setRecent((previous) => {
        const base = previous?.vaultId === vaultId ? previous.keys : []
        const keys = withRecent(base, key)
        if (keys === base && previous !== null) return previous
        local.set(recentStoreKey(vaultId), { v: 1, items: keys }).catch(() => undefined)
        return { vaultId, keys }
      })
    }
    const onRoute = () => {
      const key = recentKeyOfRoute(currentRoute())
      if (key !== null) remember(key)
    }
    const start = (keys: readonly string[]) => {
      if (!alive) return
      setRecent({ vaultId, keys })
      onRoute()
    }
    Promise.all([
      local.get<unknown>(recentStoreKey(vaultId)),
      local.get<unknown>(legacyRecentNotesKey(vaultId)),
    ]).then(
      ([stored, legacy]) => {
        start(parseRecent(stored, legacy))
      },
      () => {
        start([])
      },
    )
    window.addEventListener('hashchange', onRoute)
    return () => {
      alive = false
      window.removeEventListener('hashchange', onRoute)
    }
  }, [local, vaultId])

  const forgetRecent = useCallback(
    (gone: readonly string[]) => {
      if (gone.length === 0) return
      setRecent((previous) => {
        if (previous?.vaultId !== vaultId) return previous
        const keys = previous.keys.filter((key) => !gone.includes(key))
        if (keys.length === previous.keys.length) return previous
        local.set(recentStoreKey(vaultId), { v: 1, items: keys }).catch(() => undefined)
        return { vaultId, keys }
      })
    },
    [local, vaultId],
  )

  const openEntry = useCallback(
    (
      path: VaultPath,
      kind: TreeKind,
      { background, beside = false }: { background: boolean; beside?: boolean },
    ) => {
      if (kind === 'dir') return
      const route: Route = kind === 'note' ? { name: 'note', path } : routeForFile(path)
      if (beside) {
        void panes.openBeside(route)
        return
      }
      if (kind === 'note' && background) {
        ensure().then(
          ({ runtime }) => {
            runtime.workspace.addTab(path, store.getSnapshot().focused)
          },
          () => undefined,
        )
        return
      }
      navigate(route)
    },
    [ensure, panes, store],
  )

  const host = useMemo(
    () => ({
      actions,
      local,
      vaultId,
      treeView,
      recent: recent?.vaultId === vaultId ? recent.keys : [],
      forgetRecent,
      openEntry,
    }),
    [actions, forgetRecent, local, openEntry, recent, treeView, vaultId],
  )
  return <FilesHostContext value={host}>{children}</FilesHostContext>
}

export function useFilesHost(): FilesHost {
  const host = useContext(FilesHostContext)
  if (host === null) throw new Error('useFilesHost needs a FilesHostProvider above it')
  return host
}

function currentRoute(): Route {
  return parseHash(location.hash)
}

function parentOf(path: VaultPath): VaultPath {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

/** The file commands of the palette; registered while a vault is open. */
export function useFileCommands({ showSidebar }: { showSidebar: () => void }): void {
  const { actions, treeView } = useFilesHost()
  const view = useTreeViewState(treeView)
  const { ensure, loaded } = useNotesHost()
  const session = useSession()
  const announce = useAnnounce()
  const route = useRoute()
  const notePath = route.name === 'note' ? route.path : null

  // A layout effect, like the global shortcut listener: a shortcut pressed as soon as the screen
  // appears must find its command already registered.
  useLayoutEffect(() => {
    const onNote = () => notePath !== null
    const desktop = () => !matchMedia(PHONE_QUERY).matches
    const group = strings.commands.groups.notes
    return registerCommands([
      {
        id: 'notes.daily',
        title: strings.commands.dailyNote,
        group,
        shortcut: 'Alt+Shift+D',
        keywords: ['hoje', 'diaria', 'diário', 'daily', 'dia'],
        run: async () => {
          await actions.openDaily()
        },
      },
      {
        id: 'files.new-folder',
        title: strings.commands.newFolder,
        group,
        keywords: ['criar', 'pasta', 'folder', 'diretorio'],
        run: () => {
          showSidebar()
          actions.request({
            type: 'create',
            kind: 'dir',
            ...(notePath === null ? {} : { parent: parentOf(notePath) }),
          })
        },
        when: desktop,
      },
      {
        id: 'files.view',
        title: view === 'all' ? strings.commands.showMyNotes : strings.commands.showAllFiles,
        group,
        keywords: ['arquivos', 'vault', 'barra lateral', 'arvore', 'pastas', 'todos', 'notas'],
        run: async () => {
          showSidebar()
          await treeView.set(view === 'all' ? 'notes' : 'all')
        },
        when: () => view !== null && desktop(),
      },
      {
        id: 'notes.rename',
        title: strings.commands.renameNote,
        group,
        keywords: ['renomear', 'nome', 'titulo', 'rename'],
        run: () => {
          if (notePath !== null) actions.request({ type: 'rename', path: notePath })
        },
        when: onNote,
      },
      {
        id: 'notes.move',
        title: strings.commands.moveNote,
        group,
        keywords: ['mover', 'pasta', 'move'],
        run: () => {
          if (notePath !== null) actions.request({ type: 'move', path: notePath, kind: 'note' })
        },
        when: onNote,
      },
      {
        id: 'notes.delete',
        title: strings.commands.deleteNote,
        group,
        keywords: ['excluir', 'apagar', 'lixeira', 'delete', 'remover'],
        run: async () => {
          if (notePath !== null) await actions.trash(notePath, 'note')
        },
        when: onNote,
      },
      {
        id: 'notes.backlinks',
        title: strings.commands.toggleBacklinks,
        group,
        keywords: ['backlinks', 'links', 'mencoes', 'painel'],
        run: async () => {
          const { runtime } = loaded ?? (await ensure())
          runtime.panels.toggleBacklinks()
        },
        // Whether the column shows depends on the width of the note's pane; the choice is kept.
        when: () => onNote() && desktop(),
      },
      {
        id: 'notes.trash',
        title: strings.commands.openTrash,
        group,
        keywords: ['lixeira', 'excluidas', 'restaurar', 'trash'],
        run: () => {
          navigate({ name: 'trash' })
        },
      },
      {
        id: 'index.rebuild',
        title: strings.commands.rebuildIndex,
        group: strings.commands.groups.vault,
        keywords: ['indice', 'reconstruir', 'busca', 'reindexar', 'index'],
        run: async () => {
          const index = session.index()
          if (index === null) return
          announce(strings.status.rebuilding, 'positive')
          try {
            await index.rebuild()
            announce(strings.status.rebuilt, 'positive')
          } catch {
            announce(strings.status.rebuildFailed, 'negative')
          }
        },
        when: () => session.index() !== null,
      },
    ])
  }, [actions, announce, ensure, loaded, notePath, session, showSidebar, treeView, view])
}

/**
 * The vault's side of the palette: notes and the index's catalog, full-text search, what was
 * opened last, opening and creating.
 */
export function usePaletteVault(): PaletteVault {
  const session = useSession()
  const { recent, forgetRecent, actions, openEntry } = useFilesHost()
  const panes = usePaneActions()
  return useMemo(
    () => ({
      async list() {
        const index = session.index()
        if (index === null) return []
        const status = await index.status()
        // While the first scan reads the notes, the listing already knows every title.
        if (status.phase !== 'ready') {
          const entries = await index.tree()
          return entries
            .filter((entry) => entry.kind === 'file' && isNotePath(entry.path))
            .map((entry) => ({ path: entry.path, title: displayName(entry.path, 'note') }))
        }
        return (await index.noteList()).map((note) => ({ path: note.path, title: note.title }))
      },
      catalog: async () => (await session.index()?.catalog()) ?? [],
      search: async (query) => (await session.index()?.search(query, 20)) ?? [],
      recent,
      forgetRecent,
      open: (path, background) => {
        openEntry(path, 'note', { background })
      },
      openBeside: (path) => {
        openEntry(path, 'note', { background: false, beside: true })
      },
      openFound: (entry, beside) => {
        const route = routeOf(entry)
        if (beside) void panes.openBeside(route)
        else navigate(route)
      },
      create: (title) => {
        void actions.createNote(DEFAULT_NOTE_DIR, title)
      },
    }),
    [actions, forgetRecent, openEntry, panes, recent, session],
  )
}
