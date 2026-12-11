import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
  type Ref,
} from 'react'
import { HomeScreen } from '@/features/home'
import { EntryMenu, NameField, notesViewFolderName, parentPath } from '@/features/notes/files'
import { SettingsScreen } from '@/features/settings'
import {
  CaptureField,
  HomeTodayTasks,
  TasksScreen,
  taskFacts,
  useTaskData,
  type TaskViewName,
} from '@/features/tasks'
import type { WorkspaceActions } from '@/features/problems'
import type { VaultPath } from '@/platform/types'
import { useIndexData, useOpenVault, useSession, useVaultIndex } from '@/session'
import type { LessonImages, LessonWriterSlots } from '@/features/courses/reader/CourseReader'
import type { ReaderAnnotations } from '@/features/notes'
import type { ReviewInput, VaultIndex } from '@/vault'
import type { LooseItem } from '@/features/review'
import { Button, Spinner } from '@/ui'
import { getCommands, isAvailable, useModules } from '@/kernel'
import { findByShortcut, formatShortcut } from './commands/shortcuts'
import { PretestSettingSlot, useCoursesHost } from './courses-host'
import { DeckRoute, DecksRoute } from './decks-routes'
import { QuestionsRoute } from './questions-host'
import { BlogRoute } from './blog-routes'
import { ProfileRoute } from './profile-host'
import { useDrawingsHost, type LoadedDrawings } from './drawings-host'
import { useEventsHost, useLogVersion } from './events-host'
import { loadReviewModule, useReviewMix, type ReviewModule } from './review-host'
import { loadLooseQuizzes, type LooseQuiz } from './loose-practice'
import { useTracksHost } from './tracks-host'
import { StudyRoute } from './study-host'
import { ModuleRoute } from './module-route'
import { useModuleSettingsRows } from './module-settings'
import { useModuleHomeBlocks } from './module-home'
import { HealthRoute } from './health-host'
import { setHomeEditing, useHomeEditing, useHomeLayout } from './home-host'
import { openDayClose, useDayClosed } from './day-close-host'
import { musicSettingsSlots } from './music-host'
import { AttentionSettingsSlot } from './attention-host'
import { ReadingSettingsSlot } from './reading-host'
import { GuidesSettingsSlot } from './guides/guides-host'
import { useFilesHost } from './files-host'
import { useNotesHost, type LoadedNotes } from './notes-host'
import { usePaneActions } from './panes/pane-actions'
import { useBesidePrefs, useCompanion, usePaneScope, usePanes } from './panes/panes-host'
import { useProblemsHost, type LoadedProblems } from './problems-host'
import { routeForFile, routeHref, type Route } from './router'
import { OfflineHint, useOfflineControls } from './offline/OfflineContext'
import { useAppUpdateControls } from './updates/AppUpdateContext'
import { useAnnounce } from './shell/Announcer'
import { FirstSteps } from './start/FirstSteps'
import { strings } from './strings'
import { useTasksHost } from './tasks-host'
import { useTheme, useThemeController } from './theme/ThemeContext'
import { isThemeChoice, isThemeKey, type ThemeSetting } from './theme/theme'
import { ThemeCreatorSlot } from './theme/creator-host'
import { fadeThemeChange } from '@/ui/motion'
import { faceInfo, type FaceId } from '@/ui'
import { useNoteFaces, useNoteFacesState } from './NoteFacesContext'
import { useNavMode, useNavModeState } from './NavModeContext'
import { useNavLayout } from './shell/nav-layout'

/**
 * "Áreas do app" in Configurações › Aparência loads apart: the first page never carries the reorder
 * list. If it cannot load (offline before it was ever fetched), the row stays empty.
 */
const NavAreasSetting = lazy<ComponentType>(() =>
  import('./shell/NavAreasSetting').then(
    (module) => ({ default: module.NavAreasSetting }),
    () => ({ default: () => null }),
  ),
)

export interface RouteViewProps {
  route: Route
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
  /** The pane's own controls, for screens whose top strip is the pane's header (the notes). */
  paneChrome?: ReactNode
}

/**
 * The screen for each route, in the pane it is drawn in. Screens get what they need from the app
 * as props; their navigation stays in their pane.
 */
export function RouteView({ route, headingRef, apple, paneChrome }: RouteViewProps) {
  const theme = useThemeController()
  const { setting, theme: shown, systemDark, custom } = useTheme()
  const offline = useOfflineControls()
  const appUpdates = useAppUpdateControls()
  // On the computer the vault is a folder the person picks; linking a music account there would
  // need the window to leave for the provider's page, which the desktop app does not allow.
  const desktop = useSession().vaultFolders() !== null
  const faces = useNoteFaces()
  const facesState = useNoteFacesState()
  const navModeState = useNavModeState()
  const navMode = useNavMode()
  const modules = useModules()
  const moduleSettingsRows = useModuleSettingsRows()

  switch (route.name) {
    case 'home':
      return <HomeRoute headingRef={headingRef} />
    case 'tasks':
      return <TasksRoute view={route.view} headingRef={headingRef} />
    case 'notes':
    case 'note':
    case 'trash':
    case 'file':
      return (
        <NotesRoute route={route} headingRef={headingRef} apple={apple} paneChrome={paneChrome} />
      )
    case 'drawing':
      return (
        <DrawingRoute
          path={route.path}
          headingRef={headingRef}
          apple={apple}
          paneChrome={paneChrome}
        />
      )
    case 'problems':
      // A new topic or difficulty asked for from elsewhere starts the list over with it.
      return <ProblemsRoute key={routeHref(route)} route={route} headingRef={headingRef} />
    case 'questions':
      return <QuestionsRoute topic={route.topic} headingRef={headingRef} />
    case 'problem':
      return (
        <ProblemRoute
          dir={route.dir}
          headingRef={headingRef}
          apple={apple}
          paneChrome={paneChrome}
        />
      )
    case 'courses':
      return (
        <CoursesRoute
          {...(route.category === undefined ? {} : { category: route.category })}
          headingRef={headingRef}
        />
      )
    case 'course':
      return (
        <CourseRoute
          dir={route.dir}
          lesson={route.lesson}
          module={route.module}
          write={route.write === true}
          headingRef={headingRef}
          apple={apple}
        />
      )
    case 'review':
      return <ReviewRoute start={route.start} headingRef={headingRef} />
    case 'study':
      return <StudyRoute headingRef={headingRef} />
    case 'tracks':
      return <TracksRoute headingRef={headingRef} />
    case 'track':
      return <TrackRoute path={route.path} headingRef={headingRef} />
    case 'decks':
      return <DecksRoute category={route.category} headingRef={headingRef} />
    case 'deck':
      return <DeckRoute dir={route.dir} headingRef={headingRef} />
    case 'health':
      return <HealthRoute headingRef={headingRef} />
    case 'blog':
      return (
        <BlogRoute
          view={{ kind: 'home', label: route.label, month: route.month, page: route.page }}
          headingRef={headingRef}
        />
      )
    case 'post':
      return <BlogRoute view={{ kind: 'post', path: route.path }} headingRef={headingRef} />
    case 'profile':
      return <ProfileRoute headingRef={headingRef} />
    case 'module': {
      const definition = modules.byId(route.module)
      // A module no longer installed (its route's address is already Início's).
      if (definition?.route === undefined) return <HomeRoute headingRef={headingRef} />
      return (
        <ModuleRoute
          key={definition.id}
          definition={definition}
          route={definition.route}
          path={route.path}
          query={route.query}
          headingRef={headingRef}
          apple={apple}
          paneChrome={paneChrome}
        />
      )
    }
    case 'settings':
      return (
        <SettingsScreen
          section={route.section}
          sectionHref={(section) => routeHref({ name: 'settings', section })}
          healthHref={routeHref({ name: 'health' })}
          headingRef={headingRef}
          offline={offline}
          appUpdates={appUpdates}
          music={musicSettingsSlots({ accounts: !desktop })}
          accessibility={{
            attention: <AttentionSettingsSlot />,
            reading: <ReadingSettingsSlot />,
            guides: <GuidesSettingsSlot />,
          }}
          study={{ pretest: <PretestSettingSlot /> }}
          extraRows={moduleSettingsRows}
          appearance={{
            setting,
            shown,
            systemDark,
            onChoose: (choice, pointer) => {
              if (!isThemeChoice(choice)) return
              if (pointer) fadeThemeChange(() => theme.choose(choice))
              else void theme.choose(choice)
            },
            onChange: (next) => {
              const { choice, light, dark } = next
              if (!isThemeChoice(choice) || !isThemeKey(light) || !isThemeKey(dark)) return
              const value: ThemeSetting = { choice, light, dark }
              void theme.setSetting(value)
            },
            custom: custom.map(({ key, name, scheme }) => ({ key, name, scheme })),
            creator: <ThemeCreatorSlot />,
            faces: {
              override: facesOverride(custom.find((entry) => entry.key === shown)),
              value: faces,
              onChange: (next) => {
                void facesState.set(next)
              },
            },
            areas: (
              <Suspense fallback={null}>
                <NavAreasSetting />
              </Suspense>
            ),
            navigation: {
              value: navMode,
              onChange: (next) => {
                void navModeState.setMode(next)
              },
            },
          }}
        />
      )
  }
}

/** What the created theme on screen sets for notes' titles and text, said in Fontes das notas. */
function facesOverride(
  entry: { name: string; fonts: { titles: FaceId | null; text: FaceId | null } } | undefined,
) {
  if (entry === undefined || (entry.fonts.titles === null && entry.fonts.text === null)) return null
  return {
    theme: entry.name,
    title: entry.fonts.titles === null ? null : faceInfo(entry.fonts.titles).name,
    text: entry.fonts.text === null ? null : faceInfo(entry.fonts.text).name,
  }
}

/** Início, with today's tasks and the capture field handed in from the tasks feature. */
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

/** The reviews to do today, as the queue counts them: due items and new cards. */
const readReviewCount = (index: VaultIndex): Promise<number> =>
  index
    .reviewQueue(new Date().toISOString(), TIME_ZONE)
    .then((queue) => queue.counts.due + queue.fresh.length)

/** Where a note sits in "Minhas notas"; null for a lesson, a statement or a track. */
const notePlace = (path: VaultPath): string | null => notesViewFolderName(parentPath(path))
const isMyNote = (path: VaultPath): boolean => notePlace(path) !== null

function HomeRoute({ headingRef }: { headingRef: Ref<HTMLHeadingElement> }) {
  const { actions, today } = useTasksHost()
  const { local } = useFilesHost()
  const { data, refresh } = useTaskData()
  const reviews = useIndexData(readReviewCount)
  const logVersion = useLogVersion()
  const { layout, arrange } = useHomeLayout()
  const hiddenAreas = useNavLayout().hidden
  const moduleBlocks = useModuleHomeBlocks()
  const editing = useHomeEditing()
  const dayClosed = useDayClosed(today)
  const announce = useAnnounce()
  // Leaving Início leaves "Organizar Início" too: coming back shows the blocks.
  useEffect(
    () => () => {
      setHomeEditing(false)
    },
    [],
  )
  return (
    <HomeScreen
      headingRef={headingRef}
      today={today}
      taskCounts={data.status === 'ready' ? taskFacts(data.tasks, today) : null}
      reviews={reviews.status === 'ready' ? reviews.value : reviews.status === 'error' ? 0 : null}
      reviewHref={routeHref({ name: 'review', start: true })}
      studyHref={routeHref({ name: 'study' })}
      logVersion={logVersion}
      todayTasks={<HomeTodayTasks data={data} refresh={refresh} today={today} actions={actions} />}
      capture={<CaptureField writer={actions.writer} today={today} defaultDate="today" compact />}
      tasksHref={routeHref({ name: 'tasks', view: 'hoje' })}
      noteHref={noteHref}
      openNote={actions.openNote}
      notePlace={notePlace}
      start={<FirstSteps local={local} isMine={isMyNote} />}
      layout={layout}
      onArrange={arrange}
      editing={editing}
      onEditingChange={setHomeEditing}
      onCloseDay={openDayClose}
      dayClosed={dayClosed}
      announce={announce}
      hiddenAreas={hiddenAreas}
      extraBlocks={moduleBlocks}
    />
  )
}

/** Tarefas; without a view in the address, the one used last on this device. */
function TasksRoute({
  view,
  headingRef,
}: {
  view: TaskViewName | null
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { actions, today, lastView, rememberView, setCaptureOpen } = useTasksHost()
  const { navigate } = usePaneScope()

  useEffect(() => {
    if (view !== null) {
      if (view !== lastView && lastView !== undefined) rememberView(view)
      return
    }
    if (lastView === undefined) return
    navigate({ name: 'tasks', view: lastView ?? 'hoje' }, { replace: true })
  }, [view, lastView, rememberView, navigate])

  return (
    <TasksScreen
      view={view ?? lastView ?? 'hoje'}
      onViewChange={(next: TaskViewName) => {
        navigate({ name: 'tasks', view: next })
      }}
      today={today}
      actions={actions}
      headingRef={headingRef}
      onCapture={() => {
        setCaptureOpen(true)
      }}
    />
  )
}

function noteHref(path: VaultPath): string {
  return routeHref({ name: 'note', path })
}

type Loading =
  { status: 'loading' } | { status: 'ready'; loaded: LoadedNotes } | { status: 'error' }

/** The notes area, loaded on first use; a real loading state stands in until it is ready. */
function NotesRoute({
  route,
  headingRef,
  apple,
  paneChrome,
}: {
  route: Extract<Route, { name: 'notes' | 'note' | 'trash' | 'file' }>
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
  paneChrome: ReactNode
}) {
  const { ensure, loaded } = useNotesHost()
  const pane = usePaneScope()
  const panes = usePaneActions()
  const { navigate } = pane
  const goTo = useCallback(
    (path: VaultPath | null, options?: { replace?: boolean }) => {
      const route: Route = path === null ? { name: 'notes', resume: false } : routeForFile(path)
      // A drawing reached from a note (its embed, a link) opens beside the note.
      if (route.name === 'drawing') void panes.openBeside(route)
      else navigate(route, options)
    },
    [navigate, panes],
  )
  const onElsewhere = useCallback(
    (path: VaultPath, group: string) => {
      panes.reveal(pane.id, path, group)
    },
    [pane.id, panes],
  )
  const { actions } = useFilesHost()
  const announce = useAnnounce()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const redirect = useLessonRedirect(route, loaded)

  useEffect(() => {
    let current = true
    ensure().catch(() => {
      if (current) setFailed(true)
    })
    return () => {
      current = false
    }
  }, [ensure, attempt])

  useEffect(() => {
    if (redirect !== null && redirect !== 'wait') navigate(redirect, { replace: true })
  }, [navigate, redirect])

  const announceNotes = useCallback(
    (message: string, tone: 'positive' | 'negative' = 'positive') => {
      announce(message, tone)
    },
    [announce],
  )

  const state: Loading =
    loaded !== null && redirect === null
      ? { status: 'ready', loaded }
      : failed
        ? { status: 'error' }
        : { status: 'loading' }

  if (state.status !== 'ready') {
    return (
      <div className="notes-loading" aria-busy={state.status === 'loading'}>
        <div className="notes-loading-tabs">{paneChrome}</div>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {strings.notes.title}
          </h1>
          {state.status === 'loading' ? (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.notes.loading}
            </p>
          ) : (
            <div className="notes-loading-status" role="alert">
              <p>{strings.notes.loadFailed}</p>
              <OfflineHint
                onOnline={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              />
              <Button
                size="sm"
                onClick={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              >
                {strings.notes.retry}
              </Button>
            </div>
          )}
          <div className="notes-loading-lines" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>
    )
  }

  const { module, runtime } = state.loaded
  const NotesScreen = module.NotesScreen
  return (
    <NotesScreen
      runtime={runtime}
      route={
        route.name === 'note'
          ? { kind: 'note', path: route.path }
          : route.name === 'trash'
            ? { kind: 'trash' }
            : route.name === 'file'
              ? { kind: 'file', path: route.path }
              : { kind: 'list', resume: route.resume }
      }
      group={pane.id}
      onElsewhere={onElsewhere}
      openBeside={(path) => {
        void panes.openBeside(routeForFile(path))
      }}
      {...(paneChrome === null || paneChrome === undefined ? {} : { tabbarEnd: paneChrome })}
      files={actions}
      noteHref={noteHref}
      listHref={routeHref({ name: 'notes', resume: false })}
      navigate={goTo}
      headingRef={headingRef}
      apple={apple}
      announce={announceNotes}
    />
  )
}

/** How long a note of courses/ waits for the catalog of lessons before it opens as a note. */
const LESSON_WAIT_MS = 3000

/**
 * The course screen a lesson's note address leads to: a lesson of an outline is read on its
 * course's screen, unless it is being edited ("Editar aula", or a tab of it is open in the notes).
 * 'wait' while that cannot be told yet (the notes or the catalog of lessons still loading, for a
 * note under courses/); null to show the note.
 */
function useLessonRedirect(
  route: Extract<Route, { name: 'notes' | 'note' | 'trash' | 'file' }>,
  loaded: LoadedNotes | null,
): Route | 'wait' | null {
  const { catalog, lessonRoute, editRequested, forgetEdit } = useCoursesHost()
  const version = useSyncExternalStore(
    (listener) => catalog.subscribe(listener),
    () => catalog.version(),
  )
  const path = route.name === 'note' ? route.path : null
  const [waitedOut, setWaitedOut] = useState<string | null>(null)
  const underCourses = path?.toLowerCase().startsWith('courses/') === true
  const known = version > 0 || waitedOut === path
  useEffect(() => {
    if (path === null || known || !underCourses) return
    const timer = setTimeout(() => {
      setWaitedOut(path)
    }, LESSON_WAIT_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [known, path, underCourses])
  const editing =
    path !== null && (editRequested(path) || loaded?.runtime.workspace.groupOf(path) !== null)
  // A requested edit is over once the note has its tab (closing it goes back to reading).
  const hasTab = path !== null && loaded !== null && loaded.runtime.workspace.groupOf(path) !== null
  useEffect(() => {
    if (path !== null && hasTab) forgetEdit(path)
  }, [forgetEdit, hasTab, path])
  if (path === null || editing) return null
  if (loaded === null || (underCourses && !known)) return underCourses ? 'wait' : null
  return lessonRoute(path)
}

type DrawingsLoading =
  { status: 'loading' } | { status: 'ready'; loaded: LoadedDrawings } | { status: 'error' }

/** A drawing, with the drawings feature loaded on first use. */
const DRAWING_FILE = /\.excalidraw$/i

function DrawingRoute({
  path,
  headingRef,
  apple,
  paneChrome,
}: {
  path: VaultPath
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
  paneChrome: ReactNode
}) {
  const { ensure, loaded } = useDrawingsHost()
  const { resolved } = useTheme()
  const pane = usePaneScope()
  const panes = usePanes()
  const announce = useAnnounce()
  const { actions: files } = useFilesHost()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  /** The drawing being renamed in its title; another path (after the rename) is not. */
  const [renaming, setRenaming] = useState<VaultPath | null>(null)

  useEffect(() => {
    let current = true
    ensure().catch(() => {
      if (current) setFailed(true)
    })
    return () => {
      current = false
    }
  }, [ensure, attempt])

  // Keys pressed in the canvas reach the app's commands first (the palette, saving, the sidebar):
  // the same shortcuts as everywhere else, and nothing Excalidraw would do with them instead.
  const onAppShortcut = useCallback(
    (event: KeyboardEvent) => {
      const command = findByShortcut(event, getCommands().filter(isAvailable), apple)
      if (command === undefined) return false
      void command.run()
      return true
    },
    [apple],
  )
  const onShowElsewhere = useCallback(
    (shown: VaultPath) => {
      const other = panes.store
        .getSnapshot()
        .panes.find(
          (candidate) =>
            candidate.id !== pane.id &&
            candidate.route.name === 'drawing' &&
            candidate.route.path === shown,
        )
      if (other === undefined) return false
      panes.focus(other.id)
      return true
    },
    [pane.id, panes],
  )
  const announceDrawing = useCallback(
    (message: string, tone: 'positive' | 'negative' = 'positive') => {
      announce(message, tone)
    },
    [announce],
  )

  const state: DrawingsLoading =
    loaded !== null
      ? { status: 'ready', loaded }
      : failed
        ? { status: 'error' }
        : { status: 'loading' }

  if (state.status !== 'ready') {
    return (
      <div className="notes-loading" aria-busy={state.status === 'loading'}>
        <div className="notes-loading-tabs">{paneChrome}</div>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {path.slice(path.lastIndexOf('/') + 1).replace(/\.excalidraw$/i, '')}
          </h1>
          {state.status === 'loading' ? (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.drawings.loading}
            </p>
          ) : (
            <div className="notes-loading-status" role="alert">
              <p>{strings.drawings.loadFailed}</p>
              <OfflineHint
                onOnline={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              />
              <Button
                size="sm"
                onClick={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              >
                {strings.notes.retry}
              </Button>
            </div>
          )}
        </div>
      </div>
    )
  }

  const { module, runtime } = state.loaded
  const DrawingScreen = module.DrawingScreen
  const fileName = path.slice(path.lastIndexOf('/') + 1)
  const title = fileName.replace(DRAWING_FILE, '')
  return (
    <DrawingScreen
      runtime={runtime}
      path={path}
      theme={resolved}
      headingRef={headingRef}
      {...(paneChrome === null || paneChrome === undefined ? {} : { chrome: paneChrome })}
      fileMenu={
        renaming === path ? null : (
          <EntryMenu
            path={path}
            kind="file"
            title={title}
            files={files}
            onRename={() => {
              setRenaming(path)
            }}
          />
        )
      }
      renameField={
        renaming === path ? (
          <NameField
            kind="file"
            className="drawing-title-field"
            initial={title}
            label={strings.drawings.renameLabel}
            onCommit={async (typed) => {
              // The name is typed without '.excalidraw', which the file keeps: it stays a drawing.
              const name = DRAWING_FILE.test(typed.trim()) ? typed : `${typed.trim()}.excalidraw`
              const outcome = await files.rename(path, 'file', name)
              if (outcome.ok) setRenaming(null)
              return outcome.ok
            }}
            onCancel={() => {
              setRenaming(null)
            }}
          />
        ) : null
      }
      onRename={() => {
        setRenaming(path)
      }}
      onAppShortcut={onAppShortcut}
      announce={announceDrawing}
      onFollow={(next) => {
        pane.navigate({ name: 'drawing', path: next }, { replace: true })
      }}
      onShowElsewhere={onShowElsewhere}
    />
  )
}

type ProblemsLoading =
  { status: 'loading' } | { status: 'ready'; loaded: LoadedProblems } | { status: 'error' }

/** The problems feature, loaded on first use, with a loading state and a retry. */
function useProblemsLoaded(): { state: ProblemsLoading; retry: () => void } {
  const { ensure, loaded } = useProblemsHost()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    ensure().catch(() => {
      if (current) setFailed(true)
    })
    return () => {
      current = false
    }
  }, [ensure, attempt])
  const state: ProblemsLoading =
    loaded !== null
      ? { status: 'ready', loaded }
      : failed
        ? { status: 'error' }
        : { status: 'loading' }
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])
  return { state, retry }
}

function ProblemsLoadingView({
  title,
  status,
  retry,
  headingRef,
  paneChrome,
}: {
  title: string
  status: 'loading' | 'error'
  retry: () => void
  headingRef: Ref<HTMLHeadingElement>
  paneChrome?: ReactNode
}) {
  return (
    <div className="notes-loading" aria-busy={status === 'loading'}>
      {paneChrome === undefined ? null : <div className="notes-loading-tabs">{paneChrome}</div>}
      <div className="notes-loading-body">
        <h1 ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        {status === 'loading' ? (
          <p className="notes-loading-status" role="status">
            <Spinner size={14} label={null} />
            {strings.problems.loading}
          </p>
        ) : (
          <div className="notes-loading-status" role="alert">
            <p>{strings.problems.loadFailed}</p>
            <OfflineHint onOnline={retry} />
            <Button size="sm" onClick={retry}>
              {strings.notes.retry}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

/** Problemas: the list, with "Novo problema" from the app's dialog. */
function ProblemsRoute({
  route,
  headingRef,
}: {
  route: Extract<Route, { name: 'problems' }>
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { openNew } = useProblemsHost()
  const courses = useCoursesHost()
  const { state, retry } = useProblemsLoaded()
  const pane = usePaneScope()
  const panes = usePaneActions()
  if (state.status !== 'ready') {
    return (
      <ProblemsLoadingView
        title={strings.nav.problems}
        status={state.status}
        retry={retry}
        headingRef={headingRef}
      />
    )
  }
  const { ProblemsScreen } = state.loaded.module
  return (
    <ProblemsScreen
      headingRef={headingRef}
      problemHref={(dir) => routeHref({ name: 'problem', dir })}
      onOpen={(dir, beside) => {
        const route: Route = { name: 'problem', dir }
        if (beside) void panes.openBeside(route)
        else pane.navigate(route)
      }}
      onNew={openNew}
      onImport={courses.openImport}
      initialFilters={{
        ...(route.topic === undefined ? {} : { topic: route.topic }),
        ...(route.difficulty === undefined ? {} : { difficulty: route.difficulty }),
      }}
    />
  )
}

type CoursesLoading =
  | { status: 'loading' }
  | { status: 'ready'; module: NonNullable<ReturnType<typeof useCoursesHost>['loaded']> }
  | { status: 'error' }

/** The courses feature, loaded on first use, with a loading state and a retry. */
function useCoursesLoaded(): { state: CoursesLoading; retry: () => void } {
  const { ensure, loaded } = useCoursesHost()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    ensure().catch(() => {
      if (current) setFailed(true)
    })
    return () => {
      current = false
    }
  }, [ensure, attempt])
  const state: CoursesLoading =
    loaded !== null
      ? { status: 'ready', module: loaded }
      : failed
        ? { status: 'error' }
        : { status: 'loading' }
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])
  return { state, retry }
}

function CoursesLoadingView({
  title,
  status,
  retry,
  headingRef,
}: {
  title: string
  status: 'loading' | 'error'
  retry: () => void
  headingRef: Ref<HTMLHeadingElement>
}) {
  return (
    <div className="notes-loading" aria-busy={status === 'loading'}>
      <div className="notes-loading-body">
        <h1 ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        {status === 'loading' ? (
          <p className="notes-loading-status" role="status">
            <Spinner size={14} label={null} />
            {strings.courses.loading}
          </p>
        ) : (
          <div className="notes-loading-status" role="alert">
            <p>{strings.courses.loadFailed}</p>
            <OfflineHint onOnline={retry} />
            <Button size="sm" onClick={retry}>
              {strings.notes.retry}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

/** Opens a lesson (a note) or a course here, or beside this pane. */
function useCourseNavigation() {
  const pane = usePaneScope()
  const panes = usePaneActions()
  return useMemo(
    () => ({
      open: (route: Route, beside: boolean) => {
        if (beside) void panes.openBeside(route)
        else pane.navigate(route)
      },
    }),
    [pane, panes],
  )
}

/** Cursos: the list, with "Novo curso" and "Importar curso…" from the app's dialogs. */
function CoursesRoute({
  category,
  headingRef,
}: {
  category?: string
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { openNew, openImport, generate, routeFor, services } = useCoursesHost()
  const { state, retry } = useCoursesLoaded()
  const { open } = useCourseNavigation()
  const pane = usePaneScope()
  if (state.status !== 'ready') {
    return (
      <CoursesLoadingView
        title={strings.nav.courses}
        status={state.status}
        retry={retry}
        headingRef={headingRef}
      />
    )
  }
  const { CoursesScreen } = state.module
  return (
    <CoursesScreen
      headingRef={headingRef}
      courseHref={(dir) => routeHref({ name: 'course', dir })}
      noteHref={noteHref}
      onOpenCourse={(dir, beside) => {
        open({ name: 'course', dir }, beside)
      }}
      onWriteCourse={(dir) => {
        pane.navigate({ name: 'course', dir, write: true })
      }}
      onOpenLesson={(path, beside) => {
        open(routeFor(path), beside)
      }}
      onGenerate={generate}
      onNew={openNew}
      onImport={openImport}
      onTrash={services.askTrashCourse}
      announce={services.announce}
      local={services.local}
      vaultId={services.vaultId}
      {...(category === undefined ? {} : { category })}
      coursesHref={routeHref({ name: 'courses' })}
      categoryHref={(next) => routeHref({ name: 'courses', category: next })}
      onOpenCategory={(next) => {
        pane.navigate(next === null ? { name: 'courses' } : { name: 'courses', category: next })
      }}
    />
  )
}

/**
 * The course screen: topics beside a lesson to read, or the course's presentation. The lesson's
 * text is drawn by the notes' reader (the notes feature loads with it), not editable.
 */
function CourseRoute({
  dir,
  lesson,
  module,
  write,
  headingRef,
  apple,
}: {
  dir: VaultPath
  lesson: string | undefined
  module: string | undefined
  /** The screen's write mode (the lesson in the editor). */
  write: boolean
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
}) {
  const { generate, services, readerPrefs, pretest, routeFor, requestEdit } = useCoursesHost()
  const notes = useNotesHost()
  const announce = useAnnounce()
  const { state, retry } = useCoursesLoaded()
  const { open } = useCourseNavigation()
  const pane = usePaneScope()
  const paneActions = usePaneActions()
  const { capacity, beside: besideStore } = usePanes()
  const { companion, shown: besideShown } = useCompanion()
  const mine = companion?.course.id === pane.id
  const besidePrefs = useBesidePrefs()
  const [notesFailed, setNotesFailed] = useState(false)
  const [notesAttempt, setNotesAttempt] = useState(0)
  const { ensure } = notes
  const wantsText = lesson !== undefined || write
  useEffect(() => {
    if (!wantsText) return
    let current = true
    ensure().catch(() => {
      if (current) setNotesFailed(true)
    })
    return () => {
      current = false
    }
  }, [ensure, notesAttempt, wantsText])

  const announceCourse = useCallback(
    (message: string, tone: 'positive' | 'negative' = 'positive') => {
      announce(message, tone)
    },
    [announce],
  )
  const openFromText = useCallback(
    (path: VaultPath, options?: { beside?: boolean }) => {
      open(routeFor(path), options?.beside === true)
    },
    [open, routeFor],
  )
  const loaded = notes.loaded
  const renderLesson = useCallback(
    (
      path: VaultPath,
      label: string,
      images?: LessonImages,
      annotations?: ReaderAnnotations,
    ): ReactNode => {
      if (loaded === null) {
        return (
          <div className="crs-read-loading" aria-busy={!notesFailed}>
            {notesFailed ? (
              <div className="notes-loading-status" role="alert">
                <p>{strings.courses.lessonLoadFailed}</p>
                <OfflineHint
                  onOnline={() => {
                    setNotesFailed(false)
                    setNotesAttempt((value) => value + 1)
                  }}
                />
                <Button
                  size="sm"
                  onClick={() => {
                    setNotesFailed(false)
                    setNotesAttempt((value) => value + 1)
                  }}
                >
                  {strings.notes.retry}
                </Button>
              </div>
            ) : (
              <p className="notes-loading-status" role="status">
                <Spinner size={14} label={null} />
                {strings.courses.lessonLoading}
              </p>
            )}
          </div>
        )
      }
      const { NoteReader } = loaded.module
      return (
        <NoteReader
          key={path}
          runtime={loaded.runtime}
          path={path}
          label={label}
          open={openFromText}
          announce={announceCourse}
          apple={apple}
          {...(images === undefined ? {} : { courseImages: images })}
          {...(annotations === undefined ? {} : { annotations })}
        />
      )
    },
    [announceCourse, apple, loaded, notesFailed, openFromText],
  )
  // A course image's link text in its lesson: relative to the lesson ('./assets/x.png').
  const imageRefs = useMemo(() => new Map<VaultPath, string>(), [])
  const renderWriter = useCallback(
    (path: VaultPath, slots: LessonWriterSlots): ReactNode => {
      if (loaded === null) return renderLesson(path, slots.title)
      const { NoteWriter, AttachmentRefusal } = loaded.module
      return (
        <NoteWriter
          key={path}
          runtime={loaded.runtime}
          path={path}
          title={slots.title}
          apple={apple}
          open={openFromText}
          announce={announceCourse}
          head={slots.head}
          tools={slots.tools}
          attachments={{
            store: async (file, from) => {
              const stored = await slots.storeImage(file, from)
              if (stored.kind === 'refused') throw new AttachmentRefusal(stored.message)
              imageRefs.set(stored.path, stored.ref)
              return stored.path
            },
            linkText: (target, from) => {
              const known = imageRefs.get(target)
              if (known !== undefined) return known
              const folder = from.slice(0, from.lastIndexOf('/') + 1)
              return target.startsWith(folder) ? `./${target.slice(folder.length)}` : target
            },
            images: slots.images,
          }}
        />
      )
    },
    [announceCourse, apple, imageRefs, loaded, openFromText, renderLesson],
  )
  const courseRoute = (target: string | null, writing: boolean): Route => {
    const route: Route =
      target === null ? { name: 'course', dir } : { name: 'course', dir, lesson: target }
    if (writing) route.write = true
    return route
  }

  if (state.status !== 'ready') {
    return (
      <CoursesLoadingView
        title={dir.slice(dir.indexOf('/') + 1)}
        status={state.status}
        retry={retry}
        headingRef={headingRef}
      />
    )
  }
  const { CourseReader } = state.module
  return (
    <CourseReader
      dir={dir}
      {...(lesson === undefined ? {} : { lesson })}
      {...(module === undefined ? {} : { module })}
      headingRef={headingRef}
      services={services}
      prefs={readerPrefs}
      pretest={pretest}
      renderLesson={renderLesson}
      write={write}
      renderWriter={renderWriter}
      onMode={(next) => {
        pane.navigate(courseRoute(lesson ?? null, next))
      }}
      coursesHref={routeHref({ name: 'courses' })}
      categoryHref={(category) => routeHref({ name: 'courses', category })}
      placeHref={(target) => routeHref(courseRoute(target, write))}
      onNavigate={(target, beside) => {
        open(courseRoute(target, write), beside)
      }}
      onBack={() => {
        pane.navigate({ name: 'courses' })
      }}
      onOpenCategory={(category) => {
        pane.navigate({ name: 'courses', category })
      }}
      onGenerate={(target) => {
        generate(dir, target)
      }}
      onOpenInNotes={(path, beside) => {
        requestEdit(path)
        open({ name: 'note', path }, beside)
      }}
      announce={announceCourse}
      topicsSide={mine && besideShown && companion.notesSide === 'left' ? 'end' : 'start'}
      notesBeside={{
        // Pressed while they are beside it; behind a maximized pane they are shown again.
        open: mine && besideShown,
        phone: capacity < 2,
        onToggle: () => {
          if (mine && besideShown) void paneActions.closeNotesBeside()
          else void paneActions.openNotesBeside(pane.id)
        },
        onSwap: paneActions.swapNotesBeside,
        topics: {
          open: besidePrefs.topics,
          onChange: (open) => {
            besideStore.set({ topics: open })
          },
        },
      }}
    />
  )
}

/** The tracks feature, loaded on first use. */
function useTracksLoaded(): {
  module: ReturnType<typeof useTracksHost>['loaded']
  failed: boolean
  retry: () => void
} {
  const { ensure, loaded } = useTracksHost()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    ensure().catch(() => {
      if (current) setFailed(true)
    })
    return () => {
      current = false
    }
  }, [ensure, attempt])
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((value) => value + 1)
  }, [])
  return { module: loaded, failed, retry }
}

function TracksLoadingView({
  title,
  failed,
  retry,
  headingRef,
}: {
  title: string
  failed: boolean
  retry: () => void
  headingRef: Ref<HTMLHeadingElement>
}) {
  return (
    <div className="notes-loading" aria-busy={!failed}>
      <div className="notes-loading-body">
        <h1 ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        {failed ? (
          <div className="notes-loading-status" role="alert">
            <p>{strings.tracks.loadFailed}</p>
            <OfflineHint onOnline={retry} />
            <Button size="sm" onClick={retry}>
              {strings.notes.retry}
            </Button>
          </div>
        ) : (
          <p className="notes-loading-status" role="status">
            <Spinner size={14} label={null} />
            {strings.tracks.loading}
          </p>
        )}
      </div>
    </div>
  )
}

/** Roadmaps: the list, with "Novo roadmap" and "Importar roadmap…" from the app's guide. */
function TracksRoute({ headingRef }: { headingRef: Ref<HTMLHeadingElement> }) {
  const {
    services,
    openNew,
    openImport,
    local: device,
    newCategoryPending,
    newCategoryShown,
  } = useTracksHost()
  const { module, failed, retry } = useTracksLoaded()
  const local = useLocalTrackServices(services)
  if (module === null) {
    return (
      <TracksLoadingView
        title={strings.nav.tracks}
        failed={failed}
        retry={retry}
        headingRef={headingRef}
      />
    )
  }
  const { TracksScreen } = module
  return (
    <TracksScreen
      headingRef={headingRef}
      services={local}
      onNew={openNew}
      onImport={openImport}
      local={device}
      newCategoryPending={newCategoryPending}
      onNewCategoryShown={newCategoryShown}
    />
  )
}

/** A track, with its items opening in this pane (or beside it with the modifier). */
function TrackRoute({
  path,
  headingRef,
}: {
  path: VaultPath
  headingRef: Ref<HTMLHeadingElement>
}) {
  const { services, local: device } = useTracksHost()
  const { module, failed, retry } = useTracksLoaded()
  const local = useLocalTrackServices(services)
  const pane = usePaneScope()
  if (module === null) {
    return (
      <TracksLoadingView
        title={path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')}
        failed={failed}
        retry={retry}
        headingRef={headingRef}
      />
    )
  }
  const { TrackScreen } = module
  return (
    <TrackScreen
      path={path}
      headingRef={headingRef}
      tracksHref={routeHref({ name: 'tracks' })}
      onBack={() => {
        pane.navigate({ name: 'tracks' })
      }}
      services={local}
      local={device}
    />
  )
}

/** The tracks' services with navigation kept in the pane they are shown in. */
function useLocalTrackServices(
  services: ReturnType<typeof useTracksHost>['services'],
): ReturnType<typeof useTracksHost>['services'] {
  const pane = usePaneScope()
  const panes = usePaneActions()
  return useMemo(() => {
    const go = (route: Route, beside: boolean) => {
      if (beside) void panes.openBeside(route)
      else pane.navigate(route)
    }
    return {
      ...services,
      openTrack: (path, beside) => {
        go({ name: 'track', path }, beside)
      },
      editTrack: (path, beside) => {
        go({ name: 'note', path }, beside)
      },
      openItem: (target, beside) => {
        go(
          target.kind === 'problem'
            ? { name: 'problem', dir: target.dir }
            : target.kind === 'course'
              ? target.module === undefined
                ? { name: 'course', dir: target.dir }
                : { name: 'course', dir: target.dir, module: target.module }
              : routeForFile(target.path),
          beside,
        )
      },
    }
  }, [pane, panes, services])
}

/** The loose quizzes of mixed sessions, by key: a session outlives its screen while the page lives. */
const looseQuizzes = new Map<string, LooseQuiz>()

/** Revisão: the queue, the session and its summary, with the feature loaded on first use. */
function ReviewRoute({
  start,
  headingRef,
}: {
  start: boolean
  headingRef: Ref<HTMLHeadingElement>
}) {
  const [module, setModule] = useState<ReviewModule | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const vault = useOpenVault()
  const events = useEventsHost()
  const pane = usePaneScope()
  const panes = usePaneActions()
  const announce = useAnnounce()
  // Links between notes in a card open as the activities' do (beside, as the card's source).
  const { services: courses, slots: courseSlots, ensure: ensureCourses } = useCoursesHost()
  const { local } = useFilesHost()
  const mix = useReviewMix(local)
  const index = useVaultIndex()
  const loose = useMemo(
    () => ({
      load: async (): Promise<LooseItem[]> => {
        if (index === null || module === null) return []
        // The quiz is drawn by the courses' activity block: load it with the quizzes.
        const [courseList] = await Promise.all([index.courses(), ensureCourses()])
        const found = await loadLooseQuizzes(vault.fs, module.pickLooseQuizzes(courseList))
        for (const quiz of found) looseQuizzes.set(quiz.key, quiz)
        return found.map(({ key, lesson, course }) => ({ key, lesson, course }))
      },
      render: (item: LooseItem) => {
        const quiz = looseQuizzes.get(item.key)
        const Quiz = courseSlots.blocks['quiz']
        if (quiz === undefined || Quiz === undefined) return null
        return <Quiz language="quiz" source={quiz.source} path={quiz.path} topLevel earlier={[]} />
      },
    }),
    [courseSlots, ensureCourses, index, module, vault.fs],
  )

  useEffect(() => {
    let current = true
    loadReviewModule().then(
      (loaded) => {
        if (current) setModule(loaded)
      },
      () => {
        if (current) setFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [attempt])

  const onAutoStarted = useCallback(() => {
    pane.navigate({ name: 'review', start: false }, { replace: true })
  }, [pane])
  const recordReview = useCallback(
    (input: ReviewInput, at: Date) =>
      events.record((log, device) => log.newReviewEvent(input, device, at)),
    [events],
  )
  const announceReview = useCallback(
    (message: string, tone: 'positive' | 'negative' = 'positive') => {
      announce(message, tone)
    },
    [announce],
  )

  if (module === null) {
    return (
      <div className="notes-loading" aria-busy={!failed}>
        <div className="notes-loading-body">
          <h1 ref={headingRef} tabIndex={-1}>
            {strings.nav.review}
          </h1>
          {failed ? (
            <div className="notes-loading-status" role="alert">
              <p>{strings.review.loadFailed}</p>
              <OfflineHint
                onOnline={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              />
              <Button
                size="sm"
                onClick={() => {
                  setFailed(false)
                  setAttempt((value) => value + 1)
                }}
              >
                {strings.notes.retry}
              </Button>
            </div>
          ) : (
            <p className="notes-loading-status" role="status">
              <Spinner size={14} label={null} />
              {strings.review.loading}
            </p>
          )}
        </div>
      </div>
    )
  }
  const { ReviewScreen } = module
  return (
    <ReviewScreen
      headingRef={headingRef}
      vaultId={vault.info.vaultId}
      autoStart={start}
      onAutoStarted={onAutoStarted}
      recordReview={recordReview}
      openSource={(path) => {
        void panes.openBeside({ name: 'note', path })
      }}
      openProblem={(dir) => {
        void panes.openBeside({ name: 'problem', dir })
      }}
      openLink={(target, from) => {
        courses.openLink(target, from, true)
      }}
      announce={announceReview}
      {...(mix === undefined ? {} : { mix })}
      loose={loose}
    />
  )
}

/** Problems whose statement this page already opened beside them, by pane: once is enough. */
const statementShown = new Set<string>()

/** A problem's workspace; its statement (a note) opens in the pane beside it when there is room. */
function ProblemRoute({
  dir,
  headingRef,
  apple,
  paneChrome,
}: {
  dir: VaultPath
  headingRef: Ref<HTMLHeadingElement>
  apple: boolean
  paneChrome: ReactNode
}) {
  const { registerWorkspace, areas } = useProblemsHost()
  const { state, retry } = useProblemsLoaded()
  const pane = usePaneScope()
  const panes = usePanes()
  const actions = usePaneActions()
  const notes = useNotesHost()
  const announce = useAnnounce()
  const statement: VaultPath = `${dir}/problem.md`
  const beside = panes.capacity >= 2

  const openStatement = useCallback(() => {
    const route: Route = { name: 'note', path: statement }
    // A tab of this pane's own notes holds the statement: opening it beside would move this pane
    // away from the workspace, so it opens here instead.
    const ownTab = notes.loaded?.runtime.workspace.groupOf(statement) === pane.id
    if (!beside || ownTab) {
      pane.navigate(route)
      return
    }
    void actions.openBeside(route).then(() => {
      // The workspace keeps the focus: the statement is there to read beside the code.
      panes.focus(pane.id)
    })
  }, [actions, beside, notes.loaded, pane, panes, statement])

  const ready = state.status === 'ready'
  useEffect(() => {
    if (!ready || !beside) return
    const key = `${pane.id}:${dir}`
    if (statementShown.has(key)) return
    statementShown.add(key)
    const shown = panes.store
      .getSnapshot()
      .panes.some((other) => other.route.name === 'note' && other.route.path === statement)
    if (shown || notes.loaded?.runtime.workspace.groupOf(statement) === pane.id) return
    openStatement()
  }, [beside, dir, notes.loaded, openStatement, pane.id, panes.store, ready, statement])

  const register = useCallback(
    (workspace: WorkspaceActions) => registerWorkspace(pane.id, workspace),
    [pane.id, registerWorkspace],
  )
  const onShowElsewhere = useCallback(() => {
    const other = panes.store
      .getSnapshot()
      .panes.find(
        (candidate) =>
          candidate.id !== pane.id &&
          candidate.route.name === 'problem' &&
          candidate.route.dir === dir,
      )
    if (other === undefined) return false
    panes.focus(other.id)
    return true
  }, [dir, pane.id, panes])
  const announceProblem = useCallback(
    (
      message: string,
      tone: 'positive' | 'negative' = 'positive',
      options?: { action?: { label: string; run: () => void } },
    ) => {
      announce(message, tone, options?.action === undefined ? {} : { action: options.action })
    },
    [announce],
  )

  if (state.status !== 'ready') {
    return (
      <ProblemsLoadingView
        title={dir.slice(dir.lastIndexOf('/') + 1)}
        status={state.status}
        retry={retry}
        headingRef={headingRef}
        paneChrome={paneChrome}
      />
    )
  }
  const { module, runtime } = state.loaded
  const ProblemWorkspace = module.ProblemWorkspace
  return (
    <ProblemWorkspace
      runtime={runtime}
      dir={dir}
      headingRef={headingRef}
      {...(paneChrome === null || paneChrome === undefined ? {} : { chrome: paneChrome })}
      announce={announceProblem}
      statementHref={routeHref({ name: 'note', path: statement })}
      listHref={routeHref({ name: 'problems' })}
      statementBeside={beside}
      onOpenStatement={openStatement}
      onShowElsewhere={onShowElsewhere}
      registerActions={register}
      areas={areas}
      runShortcut={{
        label: formatShortcut('Mod+Enter', apple),
        aria: apple ? 'Meta+Enter' : 'Control+Enter',
      }}
    />
  )
}
