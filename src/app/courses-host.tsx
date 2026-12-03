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
import type { CoursesServices } from '@/features/courses'
import type {
  FencedBlockProps,
  FencedBlockRenderers,
  NoteAccessories,
  NoteAccessoryProps,
} from '@/features/notes'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useOpenVault, useSession } from '@/session'
import type { ActivityKind } from '@/vault'
import { registerCommands } from './commands/registry'
import { formatShortcut } from './commands/shortcuts'
import { useEventsHost } from './events-host'
import { usePaneActions } from './panes/pane-actions'
import { usePanes } from './panes/panes-host'
import { navigate, routeHref, type Route } from './router'
import { useAnnounce } from './shell/Announcer'
import { strings } from './strings'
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
}

const CoursesHostContext = createContext<CoursesHost | null>(null)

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
  const [loaded, setLoaded] = useState<CoursesModule | null>(null)

  const ensure = useCallback(() => {
    const promise = loadCoursesModule()
    promise.then(setLoaded, () => undefined)
    return promise
  }, [])

  const catalog = useMemo(() => createCourseCatalog(session), [session])
  useEffect(() => catalog.start(), [catalog])

  // The services stay the same object for the open vault (the notes keep the components made
  // with them); what they call is the latest.
  const latest = useRef({ events, announce, session })
  useLayoutEffect(() => {
    latest.current = { events, announce, session }
  })
  const services = useMemo<CoursesServices>(
    () => ({
      vaultId,
      local,
      recordActivity: (input) =>
        latest.current.events.record((log, device) => log.newActivityEvent(input, device)),
      recordLessonDone: (input) =>
        latest.current.events.record((log, device) => log.newLessonDoneEvent(input, device)),
      announce: (message, tone = 'positive') => {
        latest.current.announce(message, tone)
      },
      courseHref: (dir) => routeHref({ name: 'course', dir }),
      openCourse: (dir, beside = false) => {
        const route: Route = { name: 'course', dir }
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
            const route: Route = { name: 'note', path }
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
    }),
    [apple, local, vaultId],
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

  const host = useMemo<CoursesHost>(
    () => ({ ensure, loaded, services, catalog, slots, openNew, openImport, generate, bridgeRef }),
    [catalog, ensure, generate, loaded, openImport, openNew, services, slots],
  )
  const openCourse = (dir: VaultPath) => {
    navigate({ name: 'course', dir })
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
          <loaded.LessonRequestDialog
            lesson={lessonAsked}
            onOpenChange={(open) => {
              if (!open) setLessonAsked(null)
            }}
            services={services}
            onOpenLesson={(path) => {
              navigate({ name: 'note', path })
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
  const { openNew, openImport, catalog, services, bridgeRef } = useCoursesHost()
  const panes = usePanes()
  const actions = usePaneActions()
  useEffect(() => {
    bridgeRef.current = { openBeside: actions.openBeside }
    return () => {
      bridgeRef.current = null
    }
  }, [actions, bridgeRef])
  // Re-registered when the catalog learns something new, so "Concluir aula" is offered or not.
  useSyncExternalStore(
    (listener) => catalog.subscribe(listener),
    () => catalog.version(),
  )

  useEffect(() => {
    const focusedLesson = () => {
      const layout = panes.store.getSnapshot()
      const route = layout.panes.find((pane) => pane.id === layout.focused)?.route
      return route?.name === 'note' ? catalog.lessonAt(route.path) : null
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
    ])
  }, [catalog, openImport, openNew, panes.store, services])
}
