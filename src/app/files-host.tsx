import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
import type { PaletteNotes } from './commands/CommandPalette'
import { registerCommands } from './commands/registry'
import { useNotesHost } from './notes-host'
import { navigate, parseHash, useRoute, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'

// File operations (create, rename, move, delete) for the whole app: the sidebar's tree, the note's
// title, the palette's commands and the Trash all go through one FileActions per open vault, which
// reports every result in the status line. Also keeps the notes opened last, for the palette.

const RECENT_LIMIT = 20
const recentKey = (vaultId: string) => `recent-notes:${vaultId}`
const PHONE_QUERY = '(max-width: 640px)'
/** Where the notes area shows the backlinks as a column (narrower, a sheet behind a button). */
const NARROW_QUERY = '(max-width: 1099px)'

interface FilesHost {
  actions: FileActions
  local: LocalStore
  vaultId: string
  /** Notes opened last on this device, newest first. */
  recent: readonly VaultPath[]
  /** Shows a note or file; `background` only adds a note's tab. */
  openEntry: (path: VaultPath, kind: TreeKind, options: { background: boolean }) => void
}

const FilesHostContext = createContext<FilesHost | null>(null)

/** The file the screen shows, for routes that show one. */
export function shownPath(route: Route): VaultPath | null {
  return route.name === 'note' || route.name === 'file' ? route.path : null
}

export function FilesHostProvider({ local, children }: { local: LocalStore; children: ReactNode }) {
  const session = useSession()
  const vault = useOpenVault()
  const announce = useAnnounce()
  const { ensure } = useNotesHost()
  const vaultId = vault.info.vaultId
  const [recent, setRecent] = useState<{ vaultId: string; paths: VaultPath[] } | null>(null)

  const openPath = useCallback(
    async (path: VaultPath, focus: boolean) => {
      if (!isNotePath(path)) {
        navigate({ name: 'file', path })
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
          // A file shown without a tab follows its rename here; notes follow through their tab.
          const current = currentRoute()
          if (current.name !== 'file' || !isWithin(current.path, from)) return
          const path =
            pathKey(current.path) === pathKey(from) ? to : `${to}${current.path.slice(from.length)}`
          navigate({ name: 'file', path }, { replace: true })
        },
        removed: (path) => {
          const current = currentRoute()
          if (current.name === 'file' && isWithin(current.path, path)) {
            navigate({ name: 'notes', resume: false }, { replace: true })
          }
        },
      }),
    [announce, ensure, openPath, session, vault],
  )

  // The notes opened last, remembered on the device per vault.
  useEffect(() => {
    let alive = true
    const remember = (path: VaultPath) => {
      setRecent((previous) => {
        const base = previous?.vaultId === vaultId ? previous.paths : []
        if (base[0] === path) return previous
        const paths = [path, ...base.filter((other) => other !== path)].slice(0, RECENT_LIMIT)
        local.set(recentKey(vaultId), paths).catch(() => undefined)
        return { vaultId, paths }
      })
    }
    const onRoute = () => {
      const route = currentRoute()
      if (route.name === 'note') remember(route.path)
    }
    local.get<unknown>(recentKey(vaultId)).then(
      (stored) => {
        if (!alive) return
        const paths = Array.isArray(stored)
          ? stored.filter((path): path is string => typeof path === 'string')
          : []
        setRecent({ vaultId, paths: paths.slice(0, RECENT_LIMIT) })
        onRoute()
      },
      () => {
        if (!alive) return
        setRecent({ vaultId, paths: [] })
        onRoute()
      },
    )
    window.addEventListener('hashchange', onRoute)
    return () => {
      alive = false
      window.removeEventListener('hashchange', onRoute)
    }
  }, [local, vaultId])

  const openEntry = useCallback(
    (path: VaultPath, kind: TreeKind, { background }: { background: boolean }) => {
      if (kind === 'dir') return
      if (kind === 'note' && background) {
        ensure().then(
          ({ runtime }) => {
            runtime.workspace.addTab(path)
          },
          () => undefined,
        )
        return
      }
      navigate(kind === 'note' ? { name: 'note', path } : { name: 'file', path })
    },
    [ensure],
  )

  const host = useMemo(
    () => ({
      actions,
      local,
      vaultId,
      recent: recent?.vaultId === vaultId ? recent.paths : [],
      openEntry,
    }),
    [actions, local, openEntry, recent, vaultId],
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
  const { actions } = useFilesHost()
  const { ensure, loaded } = useNotesHost()
  const session = useSession()
  const announce = useAnnounce()
  const route = useRoute()
  const notePath = route.name === 'note' ? route.path : null

  useEffect(() => {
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
            parent: notePath === null ? '' : parentOf(notePath),
          })
        },
        when: desktop,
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
        when: () => onNote() && !matchMedia(NARROW_QUERY).matches,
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
        keywords: ['indice', 'busca', 'reindexar', 'index'],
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
  }, [actions, announce, ensure, loaded, notePath, session, showSidebar])
}

/** The notes side of the palette: titles, full-text search, recent notes, opening and creating. */
export function usePaletteNotes(): PaletteNotes {
  const session = useSession()
  const { recent, actions, openEntry } = useFilesHost()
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
        return (await index.notes()).map((note) => ({ path: note.path, title: note.title }))
      },
      search: async (query) => (await session.index()?.search(query, 20)) ?? [],
      recent,
      open: (path, background) => {
        openEntry(path, 'note', { background })
      },
      create: (title) => {
        void actions.createNote(DEFAULT_NOTE_DIR, title)
      },
    }),
    [actions, openEntry, recent, session],
  )
}
