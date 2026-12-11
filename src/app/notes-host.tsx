import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { NotesRuntime, TypedNotes } from '@/features/notes'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import { CourseFileBar, ProblemFileBar } from './area-bars'
import { appNoteSlots, withModuleSlots, withModuleTypedNotes } from './note-slots'
import { registerCommands, useModules } from '@/kernel'
import { useCoursesHost } from './courses-host'
import { useEventsHost } from './events-host'
import { useDrawingsHost } from './drawings-host'
import { usePanes } from './panes/panes-host'
import { installNoteLineFocus } from './note-line'
import { navigate, useRoute } from './router'
import { useAnnounce } from './shell/Announcer'
import { useNoteFacesState } from './NoteFacesContext'
import { effectiveNoteFaces } from './note-faces'
import { useThemeController } from './theme/ThemeContext'
import { faceInfo, facesFor, type FaceId } from '@/ui'
import { strings } from './strings'

// The notes feature is heavy (the editor, its grammars): it is loaded the first time it is needed
// (the notes area, a "Nova nota" command, or an unsaved edit left by a page that closed) and kept
// out of the first-load bundle.

type NotesModule = typeof import('@/features/notes')

let modulePromise: Promise<NotesModule> | null = null

function loadNotesModule(): Promise<NotesModule> {
  modulePromise ??= import('@/features/notes').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

export interface LoadedNotes {
  module: NotesModule
  runtime: NotesRuntime
}

interface NotesHost {
  /** Loads the feature and makes the runtime of the open vault (once), with its tabs restored. */
  ensure: () => Promise<LoadedNotes>
  loaded: LoadedNotes | null
  /** Titles of typed notes (lessons, problems, posts…), for names shown outside the notes area. */
  types: TypedNotes
}

const NotesHostContext = createContext<NotesHost | null>(null)

/** Tries again to adopt unsaved edits of a page that just reloaded and still held its lock. */
const RECOVERY_RETRIES_MS = [300, 1500, 5000]

function titleOf(path: VaultPath): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
}

export function NotesHostProvider({ local, children }: { local: LocalStore; children: ReactNode }) {
  const session = useSession()
  const vault = useOpenVault()
  const announce = useAnnounce()
  const { previews: drawingPreviews, create: createDrawing } = useDrawingsHost()
  const { slots, catalog } = useCoursesHost()
  const events = useEventsHost()
  const modules = useModules()
  // Read when "Guardar" runs, so a new events host never makes a new runtime.
  const latestEvents = useRef(events)
  useLayoutEffect(() => {
    latestEvents.current = events
  })
  // The app's catalogs, then what the modules know: the one source of every typed title shown.
  const types = useMemo(() => withModuleTypedNotes([catalog], modules), [catalog, modules])
  const deviceFaces = useNoteFacesState()
  const themeController = useThemeController()
  const defaultFaces = useMemo(
    () => effectiveNoteFaces(deviceFaces, themeController),
    [deviceFaces, themeController],
  )
  const [loaded, setLoaded] = useState<LoadedNotes | null>(null)
  const pending = useRef<{ vault: typeof vault; promise: Promise<LoadedNotes> } | null>(null)

  const ensure = useCallback((): Promise<LoadedNotes> => {
    if (pending.current?.vault === vault) return pending.current.promise
    const promise = loadNotesModule().then(async (module) => {
      const fs = vault.fs
      const runtime = module.createNotesRuntime({
        vaultId: vault.info.vaultId,
        fs,
        local,
        recovery: session.recovery(),
        index: session.index,
        subscribeIndex: session.subscribeIndex,
        registerPendingWrite: session.registerPendingWrite,
        embeds: drawingPreviews,
        createDrawing: () => createDrawing(),
        // The app's pieces, then the installed modules' (installed before the first render).
        ...withModuleSlots(
          appNoteSlots({
            courses: slots,
            course: CourseFileBar,
            problem: ProblemFileBar,
          }),
          modules,
        ),
        types,
        defaultFaces,
        flushPending: (path) => session.flushPending(path),
        recordStudied: async (noteId) => {
          const result = await latestEvents.current.record((module, device) =>
            module.newStudiedEvent({ note: noteId }, device),
          )
          return result.status === 'written' ? 'saved' : result.status
        },
      })
      runtime.workspace.onNotice((notice) => {
        if (notice.kind === 'recovered')
          announce(strings.status.recovered(titleOf(notice.path)), 'positive')
        if (notice.kind === 'recovery-needs-you') {
          announce(strings.status.recoveryNeedsYou(titleOf(notice.path)), 'negative')
        }
        if (notice.kind === 'kept')
          announce(strings.status.keptOpen(titleOf(notice.path)), 'negative')
      })
      const { attention } = await runtime.workspace.start()
      if (attention !== null) navigate({ name: 'note', path: attention })
      return { module, runtime }
    })
    pending.current = { vault, promise }
    promise.then(
      (result) => {
        if (pending.current?.promise === promise) setLoaded(result)
        else result.runtime.dispose()
      },
      () => {
        if (pending.current?.promise === promise) pending.current = null
      },
    )
    return promise
  }, [
    announce,
    createDrawing,
    defaultFaces,
    drawingPreviews,
    local,
    modules,
    session,
    slots,
    types,
    vault,
  ])

  // A new vault: the runtime of the previous one goes.
  useEffect(
    () => () => {
      const previous = pending.current
      pending.current = null
      setLoaded(null)
      void previous?.promise.then(
        (result) => {
          void result.runtime.workspace.flushAll().finally(() => {
            result.runtime.dispose()
          })
        },
        () => undefined,
      )
    },
    [vault],
  )

  // Unsaved edits left by a page that closed are recovered when the vault opens, not only when
  // their note is next opened.
  useEffect(() => {
    const store = session.recovery()
    if (store === null) return
    let cancelled = false
    // Read through a function: the effect can be cleaned up during any await below.
    const isCancelled = () => cancelled
    const check = async () => {
      const adopted = await store.adoptOrphans().catch(() => [])
      if (isCancelled()) return
      if (adopted.length === 0 && store.keys().length === 0) return
      const result = await ensure()
      if (isCancelled()) return
      if (adopted.length > 0) {
        const attention = await result.runtime.workspace.recover()
        if (attention !== null && !isCancelled()) navigate({ name: 'note', path: attention })
      }
    }
    void check()
    const timers = RECOVERY_RETRIES_MS.map((ms) =>
      setTimeout(() => {
        void check()
      }, ms),
    )
    return () => {
      cancelled = true
      for (const timer of timers) clearTimeout(timer)
    }
  }, [ensure, session])

  // A note asked for at a line (a task opened from a list): the caret goes there when it shows.
  useEffect(
    () =>
      installNoteLineFocus((path, line) =>
        ensure().then(({ runtime }) => {
          runtime.requestFocus(path, line)
        }),
      ),
    [ensure],
  )

  const host = useMemo(() => ({ ensure, loaded, types }), [ensure, loaded, types])
  return <NotesHostContext value={host}>{children}</NotesHostContext>
}

export function useNotesHost(): NotesHost {
  const host = useContext(NotesHostContext)
  if (host === null) throw new Error('useNotesHost needs a NotesHostProvider above it')
  return host
}

/** The notes commands of the palette; registered while a vault is open. */
export function useNotesCommands(): void {
  const { ensure, loaded } = useNotesHost()
  const session = useSession()
  const announce = useAnnounce()
  const route = useRoute()
  const { store } = usePanes()
  const notePath = route.name === 'note' ? route.path : null

  // A layout effect, like the global shortcut listener: a shortcut pressed as soon as the screen
  // appears must find its command already registered.
  useLayoutEffect(() => {
    const runtime = loaded?.runtime ?? null
    // The tabs of the focused pane: each pane has the group of tabs with its own id.
    const group = () => store.getSnapshot().focused
    const tabCount = () => runtime?.workspace.group(group()).tabs.length ?? 0
    const step = (delta: number) => {
      const next = runtime?.workspace.neighbor(delta, group()) ?? null
      if (next !== null) navigate({ name: 'note', path: next })
    }
    // The note shown, once its text is open for editing.
    const openBuffer = () => {
      if (notePath === null || runtime === null) return null
      const entry = runtime.workspace.getSnapshot().entries.get(notePath)
      return entry?.kind === 'ready' ? entry.buffer : null
    }
    const faceCommands = (['title', 'text'] as const).flatMap((part) =>
      [null, ...facesFor(part).map((face) => face.id)].map((face: FaceId | null) => ({
        id: `notes.face.${part}.${face ?? 'default'}`,
        title:
          face === null
            ? strings.commands.noteFaceDefault(part)
            : strings.commands.noteFace(part, faceInfo(face).name),
        group: strings.commands.groups.notes,
        keywords: ['fonte', 'tipografia', part === 'title' ? 'títulos' : 'texto'],
        run: () => {
          const buffer = openBuffer()
          if (buffer === null || loaded === null) return
          const result = loaded.module.setNoteFace(buffer, part, face)
          if (!result.ok) announce(strings.status.faceRefused, 'negative')
        },
        when: () => openBuffer() !== null,
      })),
    )
    return registerCommands([
      {
        id: 'nav.notes',
        title: strings.commands.goNotes,
        group: strings.commands.groups.navigation,
        keywords: ['notas', 'notes'],
        run: () => {
          navigate({ name: 'notes', resume: true })
        },
      },
      {
        id: 'notes.new',
        title: strings.commands.newNote,
        group: strings.commands.groups.notes,
        keywords: ['criar', 'nota', 'nova', 'new'],
        run: async () => {
          try {
            const { runtime: ready } = await ensure()
            const path = await ready.workspace.createNote()
            await ready.workspace.prepare(path)
            ready.requestFocus(path)
            navigate({ name: 'note', path })
          } catch {
            announce(strings.status.noteCreateFailed, 'negative')
          }
        },
      },
      {
        id: 'notes.close',
        title: strings.commands.closeTab,
        group: strings.commands.groups.notes,
        keywords: ['fechar', 'aba', 'tab'],
        run: () => {
          if (notePath !== null) runtime?.requestClose(notePath)
        },
        when: () => notePath !== null && runtime?.canClose(notePath) === true,
      },
      {
        id: 'notes.next',
        title: strings.commands.nextTab,
        group: strings.commands.groups.notes,
        keywords: ['aba', 'tab', 'seguinte'],
        run: () => {
          step(1)
        },
        when: () => tabCount() > 0,
      },
      {
        id: 'notes.previous',
        title: strings.commands.previousTab,
        group: strings.commands.groups.notes,
        keywords: ['aba', 'tab', 'anterior'],
        run: () => {
          step(-1)
        },
        when: () => tabCount() > 0,
      },
      {
        id: 'notes.save',
        title: strings.commands.saveNow,
        group: strings.commands.groups.notes,
        shortcut: 'Mod+S',
        keywords: ['salvar', 'gravar', 'save'],
        run: async () => {
          const clean = await session.flushPending()
          if (clean) announce(strings.status.savedAll, 'positive')
          else announce(strings.status.notSaved, 'negative')
        },
      },
      {
        id: 'notes.explain',
        title: strings.commands.explainNote,
        group: strings.commands.groups.notes,
        keywords: ['explicar', 'memória', 'lembrar', 'recordar', 'estudar', 'feynman', 'nota'],
        run: () => {
          if (notePath !== null && openBuffer() !== null) runtime?.requestExplain(notePath)
        },
        when: () => openBuffer() !== null,
      },
      ...faceCommands,
    ])
  }, [announce, ensure, loaded, notePath, session, store])
}
