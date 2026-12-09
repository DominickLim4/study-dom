import {
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type {
  CoursesServices,
  LessonMarksCommands,
  LessonMarksRegistry,
  TrashCourseOutcome,
} from '@/features/courses'
import type {
  FencedBlockProps,
  FencedBlockRenderers,
  NoteAccessories,
  NoteAccessoryProps,
} from '@/features/notes'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import { pathKey, type ActivityKind } from '@/vault'
import { registerCommands } from './commands/registry'
import { formatShortcut } from './commands/shortcuts'
import { useEventsHost } from './events-host'
import { usePaneActions } from './panes/pane-actions'
import { companionOf, companionShown } from './panes/layout'
import { usePaneLayout, usePanes } from './panes/panes-host'
import { navigate, routeForFile, routeHref, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'
import { createReaderPrefs, type ReaderPrefsStore } from './course-reader-prefs'
import { createPretestStore } from './lesson-pretest'
import type { PretestControls } from '@/features/courses/reader/pretest'
import { settingsStrings } from '@/features/settings'
import { Switch } from '@/ui/Switch'
import { createCourseCatalog, type CourseCatalog } from './typed-notes'

// Courses for the whole app. The feature (screens, activities, import flows) loads on first use:
// it reads YAML, which stays out of the first load. What must exist before it is here: the
// components handed to the notes (activity blocks, the lesson bar, typed titles), which load the
// feature when a note first shows one; the dialogs' open state; and the palette commands.

type CoursesModule = typeof import('@/features/courses')

let modulePromise: Promise<CoursesModule> | null = null

function loadCoursesModule(): Promise<CoursesModule> {
  modulePromise ??= import('@/features/courses').catch((error: unknown) => {
    modulePromise = null
    throw error
  })
  return modulePromise
}

const LazyActivity = lazy(() =>
  loadCoursesModule().then((module) => ({ default: module.ActivityBlock })),
)
const LazyLessonBar = lazy(() =>
  loadCoursesModule().then((module) => ({ default: module.LessonBar })),
)

/**
 * The fence languages drawn as activities. Written out rather than taken from the vault's format
 * module, which would bring the problems module (and the YAML library behind it) into the first
 * load; the type keeps the list in step with ACTIVITY_KINDS.
 */
const ACTIVITY_LANGUAGES = ['quiz', 'exercise', 'card'] as const satisfies readonly ActivityKind[]

interface CoursesHost {
  ensure: () => Promise<CoursesModule>
  loaded: CoursesModule | null
  services: CoursesServices
  catalog: CourseCatalog
  /** Handed to the notes runtime: activity blocks, the lesson bar, typed titles. */
  slots: { blocks: FencedBlockRenderers; accessories: NoteAccessories }
  openNew: () => void
  openImport: () => void
  /** "Gerar esta aula" for the pending lesson `target` of the course in `dir`. */
  generate: (dir: VaultPath, target: string) => void
  /** Set by the shell (under the notes host): opens a route in a pane beside the focused one. */
  bridgeRef: { current: { openBeside: (route: Route) => Promise<void> } | null }
  /**
   * Set by the files host: moves a course folder to the trash as the notes delete a folder (saves
   * first, closes the tabs inside, sends the panes on the course back to Cursos, "Desfazer").
   */
  trashRef: { current: ((dir: VaultPath, title: string) => Promise<TrashCourseOutcome>) | null }
  /** What the course screen remembers on this device. */
  readerPrefs: ReaderPrefsStore
  /** "Antes de ler" on this device: on or off, and the lessons whose step is behind. */
  pretest: PretestControls
  /**
   * Where a file opens: a lesson of an outline on its course's screen, any other file as before.
   * A lesson the catalog does not know yet opens as a note (and redirects once it is known).
   */
  routeFor: (path: VaultPath) => Route
  /** The course screen at the lesson note at `path`; null when it is not a lesson of an outline. */
  lessonRoute: (path: VaultPath) => Extract<Route, { name: 'course' }> | null
  /**
   * "Editar aula": the lesson's note is about to open in the notes editor, which must not send it
   * back to the course screen. Kept until the note has its tab.
   */
  requestEdit: (path: VaultPath) => void
  editRequested: (path: VaultPath) => boolean
  forgetEdit: (path: VaultPath) => void
}

const CoursesHostContext = createContext<CoursesHost | null>(null)

/**
 * The pane a course was asked to go to the trash from, for the keyboard to land on its heading
 * after (what asked for it went with the course).
 */
function paneOf(element: Element | null): Element | null {
  return element?.closest('.app-pane') ?? document.querySelector('.app-pane[data-focused]')
}

export function CoursesHostProvider({
  local,
  apple,
  children,
}: {
  local: LocalStore
  /** ⌘ instead of Ctrl in shortcut hints. */
  apple: boolean
  children: ReactNode
}) {
  const session = useSession()
  const vault = useOpenVault()
  const announce = useAnnounce()
  const events = useEventsHost()
  const vaultId = vault.info.vaultId
  const bridgeRef = useRef<{ openBeside: (route: Route) => Promise<void> } | null>(null)
  const trashRef = useRef<CoursesHost['trashRef']['current']>(null)
  // "Mover curso para a lixeira": the course asked for, and the pane it was asked from.
  const [trashAsked, setTrashAsked] = useState<VaultPath | null>(null)
  const trashFrom = useRef<{ opener: Element | null; pane: Element | null }>({
    opener: null,
    pane: null,
  })
  const askTrash = useRef<(dir: VaultPath, opener: Element | null) => void>(() => undefined)
  const [loaded, setLoaded] = useState<CoursesModule | null>(null)

  const ensure = useCallback(() => {
    const promise = loadCoursesModule()
    promise.then(setLoaded, () => undefined)
    return promise
  }, [])

  const catalog = useMemo(() => createCourseCatalog(session), [session])
  useEffect(() => catalog.start(), [catalog])
  const readerPrefs = useMemo(() => createReaderPrefs(local), [local])
  const pretest = useMemo(() => createPretestStore(local, vaultId), [local, vaultId])
  const [edits] = useState(() => new Set<string>())
  const requestEdit = useCallback(
    (path: VaultPath) => {
      edits.add(pathKey(path))
    },
    [edits],
  )
  const editRequested = useCallback((path: VaultPath) => edits.has(pathKey(path)), [edits])
  const forgetEdit = useCallback(
    (path: VaultPath) => {
      edits.delete(pathKey(path))
    },
    [edits],
  )
  const lessonRoute = useCallback(
    (path: VaultPath): Extract<Route, { name: 'course' }> | null => {
      const found = catalog.lessonAt(path)
      return found === null
        ? null
        : { name: 'course', dir: found.course.dir, lesson: found.lesson.target }
    },
    [catalog],
  )
  const routeFor = useCallback(
    (path: VaultPath): Route => lessonRoute(path) ?? routeForFile(path),
    [lessonRoute],
  )

  // The services stay the same object for the open vault (the notes keep the components made
  // with them); what they call is the latest.
  const latest = useRef({ events, announce, session, routeFor, requestEdit })
  useLayoutEffect(() => {
    latest.current = { events, announce, session, routeFor, requestEdit }
  })
  const lessonMarks = useMemo<LessonMarksRegistry>(() => {
    const byPath = new Map<string, LessonMarksCommands>()
    return {
      set: (path, commands) => {
        if (commands === null) byPath.delete(pathKey(path))
        else byPath.set(pathKey(path), commands)
      },
      get: (path) => byPath.get(pathKey(path)) ?? null,
    }
  }, [])
  const services = useMemo<CoursesServices>(
    () => ({
      vaultId,
      lessonMarks,
      local,
      recordActivity: (input) =>
        latest.current.events.record((log, device) => log.newActivityEvent(input, device)),
      recordLessonDone: (input) =>
        latest.current.events.record((log, device) => log.newLessonDoneEvent(input, device)),
      recordMark: (input, made) =>
        latest.current.events.record((log, device) => {
          const event = log.newMarkEvent(input, device)
          made(event)
          return event
        }),
      recordMarkChange: (input, made) =>
        latest.current.events.record((log, device) => {
          const event = log.newMarkChangeEvent(input, device)
          made(event)
          return event
        }),
      announce: (message, tone = 'positive', options) => {
        latest.current.announce(message, tone, options ?? {})
      },
      courseHref: (dir) => routeHref({ name: 'course', dir }),
      openCourse: (dir, beside = false) => {
        const route: Route = { name: 'course', dir }
        if (beside && bridgeRef.current !== null) void bridgeRef.current.openBeside(route)
        else navigate(route)
      },
      lessonHref: (dir, target) => routeHref({ name: 'course', dir, lesson: target }),
      readLesson: (dir, target, beside = false) => {
        const route: Route = { name: 'course', dir, lesson: target }
        if (beside && bridgeRef.current !== null) void bridgeRef.current.openBeside(route)
        else navigate(route)
      },
      editLesson: (path, beside = false) => {
        latest.current.requestEdit(path)
        const route: Route = { name: 'note', path }
        if (beside && bridgeRef.current !== null) void bridgeRef.current.openBeside(route)
        else navigate(route)
      },
      openLink: (target, from, beside) => {
        const index = latest.current.session.index()
        const found = index === null ? Promise.resolve(null) : index.resolveLink(target, from)
        found.then(
          (path) => {
            if (path === null) {
              latest.current.announce(strings.courses.linkMissing(target), 'negative')
              return
            }
            const route = latest.current.routeFor(path)
            if (beside && bridgeRef.current !== null) void bridgeRef.current.openBeside(route)
            else navigate(route)
          },
          () => {
            latest.current.announce(strings.courses.linkMissing(target), 'negative')
          },
        )
      },
      runShortcut: {
        label: formatShortcut('Mod+Enter', apple),
        aria: apple ? 'Meta+Enter' : 'Control+Enter',
      },
      askTrashCourse: (dir, opener) => {
        askTrash.current(dir, opener ?? null)
      },
      trashCourse: (dir, title) =>
        trashRef.current === null
          ? Promise.resolve({ ok: false, reason: 'failed' })
          : trashRef.current(dir, title),
    }),
    [apple, lessonMarks, local, vaultId],
  )

  const slots = useMemo(() => {
    function ActivitySlot(props: FencedBlockProps) {
      return <LazyActivity {...props} services={services} />
    }
    function LessonSlot(props: NoteAccessoryProps) {
      return <LazyLessonBar {...props} services={services} />
    }
    const blocks: FencedBlockRenderers = Object.fromEntries(
      ACTIVITY_LANGUAGES.map((kind) => [kind, ActivitySlot]),
    )
    return { blocks, accessories: { lesson: LessonSlot } }
  }, [services])

  const [newOpen, setNewOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [lessonAsked, setLessonAsked] = useState<{ dir: VaultPath; target: string } | null>(null)
  const whenLoaded = useCallback(
    (open: () => void) => {
      ensure().then(open, () => {
        announce(strings.courses.loadFailed, 'negative')
      })
    },
    [announce, ensure],
  )
  const openNew = useCallback(() => {
    whenLoaded(() => {
      setNewOpen(true)
    })
  }, [whenLoaded])
  const openImport = useCallback(() => {
    whenLoaded(() => {
      setImportOpen(true)
    })
  }, [whenLoaded])
  const generate = useCallback(
    (dir: VaultPath, target: string) => {
      whenLoaded(() => {
        setLessonAsked({ dir, target })
      })
    },
    [whenLoaded],
  )
  useLayoutEffect(() => {
    askTrash.current = (dir, asked) => {
      const opener = asked ?? document.activeElement
      trashFrom.current = { opener, pane: paneOf(opener) }
      whenLoaded(() => {
        setTrashAsked(dir)
      })
    }
  })

  const host = useMemo<CoursesHost>(
    () => ({
      ensure,
      loaded,
      services,
      catalog,
      slots,
      openNew,
      openImport,
      generate,
      bridgeRef,
      trashRef,
      readerPrefs,
      pretest,
      routeFor,
      lessonRoute,
      requestEdit,
      editRequested,
      forgetEdit,
    }),
    [
      catalog,
      editRequested,
      ensure,
      forgetEdit,
      generate,
      lessonRoute,
      loaded,
      openImport,
      openNew,
      pretest,
      readerPrefs,
      requestEdit,
      routeFor,
      services,
      slots,
    ],
  )
  const openCourse = (dir: VaultPath, place?: { lesson?: string; write?: boolean }) => {
    navigate({
      name: 'course',
      dir,
      ...(place?.lesson === undefined ? {} : { lesson: place.lesson }),
      ...(place?.write === true ? { write: true } : {}),
    })
  }
  return (
    <CoursesHostContext value={host}>
      {children}
      {loaded === null ? null : (
        <>
          <loaded.CourseGuide
            key={vaultId}
            open={newOpen}
            onOpenChange={setNewOpen}
            services={services}
            onOpenCourse={openCourse}
          />
          <loaded.ImportPackageDialog
            open={importOpen}
            onOpenChange={setImportOpen}
            services={services}
            onOpenCourse={openCourse}
          />
          <loaded.TrashCourseDialog
            dir={trashAsked}
            onOpenChange={(open) => {
              if (!open) setTrashAsked(null)
            }}
            trash={services.trashCourse}
            onClosed={(moved) => {
              const { opener, pane } = trashFrom.current
              trashFrom.current = { opener: null, pane: null }
              // Back to what asked, while it is there; else the heading of its pane, which now
              // shows the courses (or kept showing them).
              requestAnimationFrame(() => {
                const back =
                  !moved && opener instanceof HTMLElement && opener.isConnected ? opener : null
                const heading =
                  back ??
                  (pane?.isConnected === true ? pane.querySelector('h1') : null) ??
                  document.querySelector('.app-sheet h1')
                if (heading instanceof HTMLElement) heading.focus()
              })
            }}
          />
          <loaded.LessonRequestDialog
            lesson={lessonAsked}
            onOpenChange={(open) => {
              if (!open) setLessonAsked(null)
            }}
            services={services}
            onOpenLesson={() => {
              // The lesson asked for, on its course's screen (its file is new to the catalog).
              if (lessonAsked !== null) {
                navigate({ name: 'course', dir: lessonAsked.dir, lesson: lessonAsked.target })
              }
            }}
          />
        </>
      )}
    </CoursesHostContext>
  )
}

export function useCoursesHost(): CoursesHost {
  const host = useContext(CoursesHostContext)
  if (host === null) throw new Error('useCoursesHost needs a CoursesHostProvider above it')
  return host
}

/** The courses commands of the palette, and the pane actions the courses use; in the shell. */
export function useCoursesCommands(): void {
  const { openNew, openImport, catalog, services, bridgeRef, readerPrefs } = useCoursesHost()
  const { flushPending } = useSession()
  const panes = usePanes()
  const actions = usePaneActions()
  useEffect(() => {
    bridgeRef.current = { openBeside: actions.openBeside }
    return () => {
      bridgeRef.current = null
    }
  }, [actions, bridgeRef])
  // Re-registered when the catalog learns something new, so "Concluir aula" is offered or not,
  // and when the topics fold or unfold, so the command says what it will do.
  useSyncExternalStore(
    (listener) => catalog.subscribe(listener),
    () => catalog.version(),
  )
  const prefs = useSyncExternalStore(readerPrefs.subscribe, readerPrefs.getSnapshot)
  // The command says whether it opens or closes the notes beside.
  const besideOpen = companionOf(usePaneLayout()) !== null

  useEffect(() => {
    const focusedRoute = () => {
      const layout = panes.store.getSnapshot()
      return layout.panes.find((pane) => pane.id === layout.focused)?.route
    }
    const focusedLesson = () => {
      const route = focusedRoute()
      if (route?.name === 'note') return catalog.lessonAt(route.path)
      if (route?.name === 'course' && route.lesson !== undefined) {
        return catalog.lessonIn(route.dir, route.lesson)
      }
      return null
    }
    const topicsCollapsed = () => readerPrefs.getSnapshot()?.collapsed ?? false
    /** The highlighter of the lesson read in the focused pane (not in write mode). */
    const focusedMarks = () => {
      const route = focusedRoute()
      if (route?.name !== 'course' || route.write === true) return null
      const path = focusedLesson()?.lesson.path
      return path == null ? null : services.lessonMarks.get(path)
    }
    return registerCommands([
      {
        id: 'nav.courses',
        title: strings.commands.goCourses,
        group: strings.commands.groups.navigation,
        keywords: ['cursos', 'aulas', 'courses', 'estudar'],
        run: () => {
          navigate({ name: 'courses' })
        },
      },
      {
        id: 'courses.new',
        title: strings.commands.newCourse,
        group: strings.commands.groups.courses,
        keywords: ['curso', 'novo', 'gerar', 'ia', 'assistente', 'course'],
        run: openNew,
      },
      {
        id: 'courses.import',
        title: strings.commands.importPackage,
        group: strings.commands.groups.courses,
        keywords: ['importar', 'pacote', 'zip', 'curso', 'problema', 'import'],
        run: openImport,
      },
      {
        id: 'courses.conclude',
        title: strings.commands.concludeLesson,
        group: strings.commands.groups.courses,
        keywords: ['concluir', 'aula', 'terminar', 'lesson'],
        run: async () => {
          const found = focusedLesson()
          const lesson = found?.lesson.id
          const course = found?.course.id
          if (found === null || lesson === undefined || course === undefined) return
          const result = await services.recordLessonDone({ lesson, course })
          if (result.status === 'failed')
            services.announce(strings.courses.recordFailed, 'negative')
          else if (result.status === 'queued') services.announce(strings.courses.lessonDoneQueued)
          else services.announce(strings.courses.lessonDone(found.lesson.title), 'positive')
        },
        when: () => {
          const found = focusedLesson()
          return (
            found !== null &&
            !found.lesson.done &&
            found.lesson.id !== undefined &&
            found.course.id !== undefined
          )
        },
      },
      {
        id: 'courses.write',
        title: strings.commands.writeCourse,
        group: strings.commands.groups.courses,
        keywords: ['escrever', 'editar', 'curso', 'aula', 'modo', 'write'],
        run: () => {
          const route = focusedRoute()
          if (route?.name === 'course') navigate({ ...route, write: true })
        },
        when: () => {
          const route = focusedRoute()
          return route?.name === 'course' && route.write !== true
        },
      },
      {
        id: 'courses.read',
        title: strings.commands.readCourse,
        group: strings.commands.groups.courses,
        keywords: ['ler', 'leitura', 'visualizar', 'curso', 'aula', 'modo', 'read'],
        run: async () => {
          const route = focusedRoute()
          if (route?.name !== 'course') return
          // Text not saved yet is saved before the lesson is read from its file.
          const lesson =
            route.lesson === undefined ? null : catalog.lessonIn(route.dir, route.lesson)
          if (lesson?.lesson.path != null) await flushPending(lesson.lesson.path)
          navigate({ ...route, write: false })
        },
        when: () => {
          const route = focusedRoute()
          return route?.name === 'course' && route.write === true
        },
      },
      {
        id: 'courses.mark',
        title: strings.commands.markSelection,
        group: strings.commands.groups.courses,
        keywords: ['marca-texto', 'marcar', 'destacar', 'grifar', 'trecho', 'highlight'],
        run: () => {
          focusedMarks()?.markSelection()
        },
        when: () => focusedMarks()?.hasSelection() === true,
      },
      {
        id: 'courses.comment',
        title: strings.commands.commentSelection,
        group: strings.commands.groups.courses,
        keywords: ['comentar', 'comentário', 'nota', 'trecho', 'marca-texto', 'comment'],
        run: () => {
          focusedMarks()?.commentSelection()
        },
        when: () => focusedMarks()?.hasSelection() === true,
      },
      {
        id: 'courses.marks',
        title: strings.commands.showMarks,
        group: strings.commands.groups.courses,
        keywords: ['marcas', 'marca-texto', 'comentários', 'destaques', 'lista'],
        run: () => {
          focusedMarks()?.showList()
        },
        when: () => focusedMarks() !== null,
      },
      {
        id: 'courses.notesBeside',
        title: besideOpen
          ? strings.commands.panes.closeNotesBeside
          : strings.commands.panes.notesBeside,
        group: strings.commands.groups.courses,
        keywords: [
          'notas ao lado',
          'bloco de notas',
          'dividir',
          'tela dividida',
          'anotar',
          'curso',
        ],
        run: () => {
          const layout = panes.store.getSnapshot()
          if (companionOf(layout) !== null && panes.capacity >= 2) {
            void actions.closeNotesBeside()
            return
          }
          const course = layout.panes.find(
            (pane) => pane.id === layout.focused && pane.route.name === 'course',
          )
          const target = course ?? companionOf(layout)?.course ?? null
          if (target !== null) void actions.openNotesBeside(target.id)
        },
        when: () =>
          focusedRoute()?.name === 'course' || companionOf(panes.store.getSnapshot()) !== null,
      },
      {
        id: 'courses.swapBeside',
        title: strings.commands.panes.swapNotesBeside,
        group: strings.commands.groups.courses,
        keywords: ['trocar', 'lado', 'notas ao lado', 'inverter', 'curso'],
        run: actions.swapNotesBeside,
        when: () => companionShown(panes.store.getSnapshot(), panes.capacity),
      },
      {
        id: 'courses.trash',
        title: strings.commands.trashCourse,
        group: strings.commands.groups.courses,
        keywords: ['apagar', 'excluir', 'deletar', 'remover', 'lixeira', 'curso', 'delete'],
        run: () => {
          const route = focusedRoute()
          if (route?.name === 'course') services.askTrashCourse(route.dir)
        },
        when: () => focusedRoute()?.name === 'course',
      },
      {
        id: 'courses.topics',
        title: topicsCollapsed() ? strings.commands.showTopics : strings.commands.hideTopics,
        group: strings.commands.groups.courses,
        keywords: ['tópicos', 'topicos', 'sumário', 'barra', 'curso', 'aulas'],
        run: () => {
          void readerPrefs.setCollapsed(!topicsCollapsed())
        },
        when: () => focusedRoute()?.name === 'course',
      },
    ])
  }, [
    actions,
    besideOpen,
    catalog,
    flushPending,
    openImport,
    openNew,
    panes.capacity,
    panes.store,
    prefs,
    readerPrefs,
    services,
  ])
}

/** Configurações › Revisão › Aulas: "Perguntar antes da aula", on this device. */
export function PretestSettingSlot() {
  const { pretest } = useCoursesHost()
  const state = useSyncExternalStore(pretest.subscribe, pretest.getSnapshot)
  return (
    <Switch
      checked={state?.enabled ?? true}
      disabled={state === null}
      label={settingsStrings.lessons.pretest}
      description={settingsStrings.lessons.pretestText}
      onCheckedChange={(enabled) => {
        void pretest.setEnabled(enabled)
      }}
    />
  )
}
