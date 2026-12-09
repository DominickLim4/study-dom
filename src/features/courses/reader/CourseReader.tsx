import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CircleCheck,
  FilePen,
  FileText,
  Folder,
  ArrowLeftRight,
  ListTree,
  NotebookPen,
  PanelLeftOpen,
  PanelRightOpen,
  PenLine,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react'
import type { VaultPath } from '@/platform/types'
import { useSession } from '@/session'
import {
  Button,
  IconButton,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MoreMenu,
  Notice,
  Spinner,
} from '@/ui'
import { decorativeMotion, reducedMotion } from '@/ui/motion'
import type { IndexedCourse, IndexedLesson } from '@/vault'
import { CategoryDialog } from '@/features/courses/course/CategoryDialog'
import { recordCourseOpened, useOpenedCourses } from '@/features/courses/list/device'
import { courseAt, useCoursesData } from '@/features/courses/data'
import { useConclude } from '@/features/courses/lesson/conclude'
import type { CoursesServices } from '@/features/courses/services'
import { coursesStrings } from '@/features/courses/strings'
import { useHighlighter } from '@/features/courses/marks/Highlighter'
import type { LessonAnnotations } from '@/features/courses/marks/useLessonMarks'
import { CourseOverview } from './CourseOverview'
import { LessonPretest } from './LessonPretest'
import { buildOutline, lessonPlace, type LessonPlace, type OutlineModule } from './outline'
import {
  DEFAULT_READER_PREFS,
  courseKey,
  moduleKey,
  type ReaderPrefsControls,
  type ReaderWidth,
} from './prefs'
import { pretestDecision, pretestKey, type PretestControls } from './pretest'
import { TopicsSidebar } from './TopicsSidebar'
import { ActivityTool, type WriterToolControls } from '@/features/courses/writer/ActivityTool'
import { CourseDetailsDialog } from '@/features/courses/writer/CourseDetailsDialog'
import { LessonPanel } from '@/features/courses/writer/LessonPanel'
import { storeLessonImage } from '@/features/courses/writer/lesson-image'
import { writerStrings } from '@/features/courses/writer/strings'
import { useCourseStructure, type StructureControls } from '@/features/courses/writer/useStructure'
import { WriteOverview } from '@/features/courses/writer/WriteOverview'
import { useCourseEditor, useCourseImageLoader } from '@/session/course-edit'
import './reader.css'
import '@/features/courses/writer/writer.css'

const text = coursesStrings.reader
const write = writerStrings

/** What the course screen hands the app's writer for a lesson (the notes' NoteWriter). */
export interface LessonWriterSlots {
  /** The lesson's title, for the editor's name. */
  title: string
  /** The lesson panel, above the toolbar, given the text's save state. */
  head: (parts: { status: ReactNode }) => ReactNode
  /** "Atividade" in the toolbar. */
  tools: (controls: WriterToolControls) => ReactNode
  /** Stores an image in the course's assets/ folder, for the lesson at `from`. */
  storeImage: (
    file: File,
    from: VaultPath,
  ) => Promise<
    { kind: 'saved'; path: VaultPath; ref: string } | { kind: 'refused'; message: string }
  >
  /** Images of courses' assets/ folders, read with the course's checks (see LessonImages). */
  images: LessonImages
}

/**
 * The images of a course's assets/ folder a lesson shows, read with the course's checks (as
 * useCourseImage reads them), in read and write mode alike; any other vault image the lesson
 * shows is read as a note shows it.
 */
export interface LessonImages {
  acquire(path: VaultPath): Promise<string>
  release(path: VaultPath): void
}

/** Below this width of the screen the topics are a drawer over the text instead of beside it. */
export const SIDE_TOPICS_MIN_WIDTH = 860
/** The same, with the notes beside the course (the topics are narrower there). */
export const SIDE_TOPICS_MIN_WIDTH_BESIDE = 720

/** "Notas ao lado": the course's notes in a pane beside it, as the app's panes have them. */
export interface NotesBesideControls {
  /** The notes are open beside this course (pressed). */
  open: boolean
  /** One pane at a time (a phone): the button goes to the notes instead of opening them beside. */
  phone: boolean
  /** Opens or closes the notes beside; on a phone, goes to them. */
  onToggle: () => void
  /** The course and its notes change sides. */
  onSwap: () => void
  /**
   * Beside the notes, the topics fold on their own (this device's "Notas ao lado" prefs), apart
   * from the course read alone: shown or not, and the change.
   */
  topics?: { open: boolean; onChange: (open: boolean) => void }
}

export interface CourseReaderProps {
  dir: VaultPath
  /** The lesson shown (its outline target); without it, the course's presentation. */
  lesson?: string
  /** A module of the outline to show on the presentation, by its heading. */
  module?: string
  /** Write mode: the lesson in the editor, the topics as the course's structure. */
  write?: boolean
  /** Switches between reading and writing, at the same place. */
  onMode: (write: boolean) => void
  /** The lesson's text in the notes' editor (the app's NoteWriter), for write mode. */
  renderWriter: (path: VaultPath, slots: LessonWriterSlots) => ReactNode
  headingRef?: Ref<HTMLHeadingElement> | undefined
  services: CoursesServices
  prefs: ReaderPrefsControls
  /** "Antes de ler" on this device: whether it is on, and the lessons whose step is behind. */
  pretest: PretestControls
  /**
   * The lesson's text, drawn by the app with the notes' reader (one editor in the app), not
   * editable; the activities in it are the app's blocks, as in any note.
   */
  renderLesson: (
    path: VaultPath,
    label: string,
    images: LessonImages,
    annotations?: LessonAnnotations,
  ) => ReactNode
  coursesHref: string
  categoryHref: (category: string) => string
  /** The course screen at a lesson, or at the presentation without one. */
  placeHref: (lesson: string | null) => string
  /** Shows a lesson of this course (or the presentation), here or in a pane beside. */
  onNavigate: (lesson: string | null, beside: boolean) => void
  onBack: () => void
  onOpenCategory: (category: string) => void
  onGenerate: (target: string) => void
  /** "Abrir no editor de notas": the lesson's (or course.md's) file in the notes area. */
  onOpenInNotes: (path: VaultPath, beside: boolean) => void
  announce: (message: string, tone?: 'positive' | 'negative') => void
  /**
   * Which edge the topics are on: 'end' when the notes are beside the course on its left, so the
   * topics stay on the outer edge and the lesson sits next to the notes.
   */
  topicsSide?: 'start' | 'end'
  notesBeside?: NotesBesideControls
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** Beside the text, or a drawer over it, by the width the screen has (a pane, a phone). */
function usePlacement(
  root: RefObject<HTMLElement | null>,
  minWidth: number,
): 'side' | 'drawer' | null {
  const [placement, setPlacement] = useState<'side' | 'drawer' | null>(null)
  useLayoutEffect(() => {
    const element = root.current
    if (element === null) return
    const measure = () => {
      const width = element.getBoundingClientRect().width
      if (width > 0) setPlacement(width >= minWidth ? 'side' : 'drawer')
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [minWidth, root])
  return placement
}

/** True for a place where Backspace deletes text: a text field or editable content. */
function typesText(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true
  if (!(target instanceof HTMLInputElement)) return false
  return !['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset'].includes(
    target.type,
  )
}

/** Where the reading column was scrolled, by course and lesson, while the page lives. */
const scrolled = new Map<string, number>()

/** Lessons seen not done while this page lives: one concluded afterwards gets its check popped. */
function useJustDone(course: IndexedCourse | null): ReadonlySet<string> {
  const seenOpen = useRef(new Set<string>())
  const [justDone, setJustDone] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (course === null) return
    const done = course.lessons.filter(
      (lesson) => lesson.done && seenOpen.current.has(lesson.target),
    )
    for (const lesson of course.lessons) {
      if (!lesson.done) seenOpen.current.add(lesson.target)
    }
    if (done.length === 0) return
    for (const lesson of done) seenOpen.current.delete(lesson.target)
    setJustDone((previous) => new Set([...previous, ...done.map((lesson) => lesson.target)]))
  }, [course])
  return justDone
}

/**
 * The course screen: the topics at the side (a drawer in a narrow pane or on a phone) and, in a
 * centered column, the course's presentation or a lesson to read, with the lessons before and
 * after it and "Concluir aula". Reading writes nothing: the lesson is shown by the notes' editor,
 * not editable; answering an activity writes only to the event log, as in any note.
 */
export function CourseReader(props: CourseReaderProps) {
  const { dir, lesson: target, prefs: prefsStore, coursesHref, headingRef, onBack } = props
  const { data, refresh } = useCoursesData()
  const course = data.status === 'ready' ? courseAt(data.courses, dir) : null
  const writing = props.write === true
  const session = useSession()
  const prefs = useSyncExternalStore(prefsStore.subscribe, prefsStore.getSnapshot)
  const root = useRef<HTMLDivElement>(null)
  const beside = props.notesBeside?.open === true && !props.notesBeside.phone
  const topicsSide = props.topicsSide ?? 'start'
  const placement = usePlacement(
    root,
    beside ? SIDE_TOPICS_MIN_WIDTH_BESIDE : SIDE_TOPICS_MIN_WIDTH,
  )
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const drawerId = useId()
  const showRef = useRef<HTMLButtonElement>(null)
  const hideRef = useRef<HTMLButtonElement>(null)
  const justDone = useJustDone(course)
  const place = course === null || target === undefined ? null : lessonPlace(course, target)
  const key = courseKey(dir)

  // Cursos remembers, on this device, the course opened last and the lesson it was open on: its
  // "Continuar de onde parei" goes back there.
  const found = course !== null
  const openedLesson = place?.lesson.target
  const { local, vaultId } = props.services
  useEffect(() => {
    if (found) recordCourseOpened(local, vaultId, dir, openedLesson)
  }, [dir, found, local, openedLesson, vaultId])

  const pairTopics = beside ? props.notesBeside?.topics : undefined
  const collapsed =
    pairTopics === undefined ? (prefs ?? DEFAULT_READER_PREFS).collapsed : !pairTopics.open
  const sideId = useId()
  const width: ReaderWidth = (prefs ?? DEFAULT_READER_PREFS).width
  const sideShown = placement === 'side' && !collapsed && prefs !== null
  const drawerShown = placement === 'drawer' && drawerOpen

  const outline = useMemo(
    () =>
      course === null
        ? null
        : buildOutline(course, {
            current: place?.lesson.target ?? null,
            filter,
            ...(prefs?.modules[key] === undefined ? {} : { opened: prefs.modules[key] }),
          }),
    [course, filter, key, place?.lesson.target, prefs],
  )

  // The current lesson's module opens by itself when the person arrives at that lesson (also
  // by a link or a reload); closing it afterwards is the person's choice, until they arrive again.
  const currentTarget = place?.lesson.target ?? null
  const currentModule =
    place === null || place.lesson.module < 0
      ? null
      : (course?.modules[place.lesson.module] ?? null)
  const prefsReady = prefs !== null
  useEffect(() => {
    if (currentTarget === null || currentModule === null || !prefsReady) return
    const remembered = prefsStore.getSnapshot()?.modules[key]?.[moduleKey(currentModule)]
    // Kept open from then on, as a module the person opened (it stays open when they move on).
    if (remembered !== true) void prefsStore.setModuleOpen(key, moduleKey(currentModule), true)
    // Only on arriving: not again when the person closes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTarget, key, prefsReady])

  const toggleModule = useCallback(
    (module: OutlineModule, open: boolean) => {
      void prefsStore.setModuleOpen(key, module.key, open)
    },
    [key, prefsStore],
  )

  const structure = useCourseStructure(dir, course, {
    refresh,
    announce: props.announce,
    onModuleRenamed: (from, to) => {
      void prefsStore.renameModule(key, from, to)
    },
  })
  const [detailsOpen, setDetailsOpen] = useState(false)

  // Where this screen is now (null once it is gone). A switch to reading waits for the save, and
  // the person may follow a link meanwhile: the later move wins, so the switch only happens while
  // the screen is still where it was asked.
  const where = `${dir}\n${target ?? ''}\n${String(writing)}`
  const here = useRef<string | null>(where)
  useLayoutEffect(() => {
    here.current = where
    return () => {
      here.current = null
    }
  }, [where])

  /** Reading and writing at the same place; text not saved yet is saved first. */
  const switchMode = (next: boolean) => {
    if (next === writing) return
    const path = place?.lesson.path ?? null
    if (next || path === null) {
      props.onMode(next)
      return
    }
    const asked = where
    void session.flushPending(path).finally(() => {
      if (here.current === asked) props.onMode(next)
    })
  }

  // WebKit goes back in history on Backspace outside a field (after a click on the lesson read,
  // the keyboard is on the page or the pane itself): on this screen Backspace only deletes typed text.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Backspace' || event.defaultPrevented || typesText(event.target)) return
      const target = event.target
      const reader = root.current
      // The page, the screen, or the pane holding it (where the keyboard lands when a button that
      // was used goes away, like "Voltar a ler").
      const here =
        target === document.body ||
        target === document.documentElement ||
        (target instanceof Node &&
          reader !== null &&
          (reader.contains(target) || target.contains(reader)))
      if (here) event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // ---- the topics: hidden, shown, and the drawer -------------------------------------------

  // A drawer that closes gives the keyboard back to its button, once the text is no longer inert.
  const focusShowButton = useRef(false)
  const closeDrawer = () => {
    focusShowButton.current = true
    setDrawerOpen(false)
  }
  const hideTopics = () => {
    if (placement === 'drawer') {
      closeDrawer()
      return
    }
    if (pairTopics !== undefined) {
      pairTopics.onChange(false)
      requestAnimationFrame(() => showRef.current?.focus())
      return
    }
    void prefsStore.setCollapsed(true).then(() => {
      requestAnimationFrame(() => showRef.current?.focus())
    })
  }
  const showTopics = () => {
    if (placement === 'drawer') {
      setDrawerOpen(true)
      return
    }
    if (pairTopics !== undefined) {
      pairTopics.onChange(true)
      requestAnimationFrame(() => hideRef.current?.focus())
      return
    }
    void prefsStore.setCollapsed(false).then(() => {
      requestAnimationFrame(() => hideRef.current?.focus())
    })
  }

  // A drawer that opens takes the keyboard to the current place in the topics; Escape closes it.
  useEffect(() => {
    if (!drawerShown) {
      if (focusShowButton.current) showRef.current?.focus()
      focusShowButton.current = false
      return
    }
    const drawer = document.getElementById(drawerId)
    const first =
      drawer?.querySelector<HTMLElement>('[aria-current="page"]') ??
      drawer?.querySelector<HTMLElement>('input')
    first?.focus({ preventScroll: true })
  }, [drawerId, drawerShown])
  // Back beside the text, the drawer is closed (it does not reopen when the pane narrows again).
  const [placedAs, setPlacedAs] = useState(placement)
  if (placedAs !== placement) {
    setPlacedAs(placement)
    if (placement === 'side') setDrawerOpen(false)
  }

  // ---- changing lessons: scroll, focus, motion ---------------------------------------------

  const scroller = useRef<HTMLDivElement>(null)
  const column = useRef<HTMLDivElement>(null)
  const sidebar = useRef<HTMLDivElement>(null)
  const placeKey = `${key}|${currentTarget ?? ''}`
  const shownPlace = useRef<{ key: string; index: number } | null>(null)
  const [spoken, setSpoken] = useState('')

  useLayoutEffect(() => {
    if (course === null) return
    const before = shownPlace.current
    const index = place?.index ?? -1
    shownPlace.current = { key: placeKey, index }
    if (before === null || before.key === placeKey) return
    const element = scroller.current
    if (element !== null) element.scrollTop = scrolled.get(placeKey) ?? 0
    // The new text slides in from the side it comes from (next from the right), briefly.
    if (!reducedMotion() && typeof column.current?.animate === 'function') {
      const from = index > before.index ? 16 : -16
      column.current.animate(
        [
          { opacity: 0.15, transform: `translateX(${String(from)}px)` },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      )
    }
    // Moving through the topics keeps the keyboard there (the new lesson is said); anything
    // else (the foot's links, a drawer, the palette) takes it to the new title.
    const active = document.activeElement
    const inTopics = sidebar.current?.contains(active) === true && placement === 'side'
    if (inTopics) {
      setSpoken(
        place === null
          ? course.title
          : text.nowReading(place.index + 1, course.lessons.length, place.lesson.title),
      )
    } else {
      setDrawerOpen(false)
    }
    // Only the keyboard of this screen (or of its pane, where WebKit leaves it after a click on a
    // link): one in another pane or in a dialog stays where it is.
    const here =
      active === null ||
      active === document.body ||
      root.current?.contains(active) === true ||
      (root.current !== null && active.contains(root.current))
    if (!inTopics && here) {
      requestAnimationFrame(() => {
        root.current
          ?.querySelector<HTMLElement>('.crs-write-heading, .crs-read-title')
          ?.focus({ preventScroll: true })
      })
    }
  }, [course, place, placeKey, placement])

  // ---- the header --------------------------------------------------------------------------

  const [categoryOpen, setCategoryOpen] = useState(false)
  const lessonPath = place?.lesson.path ?? null
  // The tools of the screen (mode, width) live in the "⋯" menu, out of the way of the text: the
  // bar keeps only where you are, the notes beside and the menu (owner, 2026-12-08: "mais clean").
  const moreMenu = (
    <MoreMenu label={text.more} data-tour="course-mode">
      <MenuLabel>{write.mode}</MenuLabel>
      <MenuRadioGroup<'read' | 'write'>
        label={write.mode}
        value={writing ? 'write' : 'read'}
        values={['read', 'write']}
        onValueChange={(next) => {
          switchMode(next === 'write')
        }}
      >
        <MenuRadioItem value="read" icon={<BookOpen aria-hidden="true" />}>
          {write.read}
        </MenuRadioItem>
        <MenuRadioItem value="write" icon={<PenLine aria-hidden="true" />}>
          {write.write}
        </MenuRadioItem>
      </MenuRadioGroup>
      <MenuSeparator />
      <MenuLabel>{text.width}</MenuLabel>
      <MenuRadioGroup<ReaderWidth>
        label={text.width}
        value={width}
        values={['comfortable', 'wide']}
        onValueChange={(next) => {
          void prefsStore.setWidth(next)
        }}
      >
        <MenuRadioItem value="comfortable" hint={text.comfortableHint}>
          {text.comfortable}
        </MenuRadioItem>
        <MenuRadioItem value="wide" hint={text.wideHint}>
          {text.wide}
        </MenuRadioItem>
      </MenuRadioGroup>
      {course === null ? null : (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<FilePen />}
            onSelect={() => {
              setDetailsOpen(true)
            }}
          >
            {write.details}
          </MenuItem>
          {writing ? null : (
            <MenuItem
              icon={<Folder />}
              onSelect={() => {
                setCategoryOpen(true)
              }}
            >
              {coursesStrings.category.set}
            </MenuItem>
          )}
          <MenuItem
            icon={<FileText />}
            onSelect={() => {
              props.onOpenInNotes(lessonPath ?? course.path, false)
            }}
          >
            {write.openInNotes}
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 />}
            tone="danger"
            onSelect={() => {
              // Back to the "⋯" if the course stays (Cancelar).
              const opener = root.current?.querySelector('[data-tour="course-mode"]') ?? null
              props.services.askTrashCourse(props.dir, opener)
            }}
          >
            {coursesStrings.trash.button}
          </MenuItem>
        </>
      )}
    </MoreMenu>
  )

  const showButton =
    placement === 'drawer' ? (
      <Button
        ref={showRef}
        size="sm"
        variant="ghost"
        icon={<ListTree />}
        aria-expanded={drawerOpen}
        aria-controls={drawerId}
        data-tour="course-topics-toggle"
        onClick={showTopics}
      >
        {text.topics}
      </Button>
    ) : placement === 'side' && collapsed ? (
      <IconButton
        ref={showRef}
        label={text.showTopics}
        icon={topicsSide === 'end' ? <PanelRightOpen /> : <PanelLeftOpen />}
        aria-expanded={false}
        data-tour="course-topics-toggle"
        onClick={showTopics}
      />
    ) : null

  const topics =
    course === null || outline === null ? null : (
      <TopicsSidebar
        course={course}
        outline={outline}
        variant={writing ? 'write' : 'read'}
        structure={{
          course,
          current: currentTarget,
          structure,
          opened: prefs?.modules[key],
          onToggleModule: (title, open) => {
            void prefsStore.setModuleOpen(key, moduleKey(title), open)
          },
          lessonHref: (lesson) => props.placeHref(lesson),
          onOpenLesson: (lesson, beside) => {
            props.onNavigate(lesson, beside)
          },
          onCreated: (lesson) => {
            props.onNavigate(lesson, false)
          },
          onCurrentRemoved: (next) => {
            props.onNavigate(next, false)
          },
        }}
        placement={placement === 'drawer' ? 'drawer' : 'side'}
        atOverview={target === undefined}
        filter={filter}
        onFilter={setFilter}
        onToggleModule={toggleModule}
        coursesHref={coursesHref}
        courseHref={props.placeHref(null)}
        lessonHref={(lesson) => props.placeHref(lesson)}
        onBack={onBack}
        onOpenOverview={(beside) => {
          props.onNavigate(null, beside)
        }}
        onOpenLesson={(lesson, beside) => {
          props.onNavigate(lesson, beside)
        }}
        onHide={hideTopics}
        hideRef={hideRef}
        edge={topicsSide}
        columnId={sideId}
        justDone={justDone}
      />
    )

  return (
    <div
      ref={root}
      className="crs-reader"
      data-placement={placement ?? undefined}
      data-topics-side={topicsSide}
      data-beside={beside ? '' : undefined}
      data-topics={sideShown ? 'side' : drawerShown ? 'drawer' : 'hidden'}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && drawerShown) {
          event.preventDefault()
          hideTopics()
        }
      }}
    >
      {sideShown ? (
        <div ref={sidebar} id={sideId} className="crs-reader-side">
          {topics}
        </div>
      ) : null}
      {drawerShown ? (
        <>
          <div className="crs-reader-scrim" aria-hidden="true" onClick={closeDrawer} />
          <div
            ref={sidebar}
            id={drawerId}
            className="crs-reader-drawer"
            role="dialog"
            aria-label={text.topicsLabel}
          >
            {topics}
          </div>
        </>
      ) : null}
      <div className="crs-reader-main" inert={drawerShown}>
        <div className="crs-reader-bar">
          {showButton}
          <PathTrail
            course={course}
            place={place}
            courseHref={props.placeHref(null)}
            onOpenOverview={(beside) => {
              props.onNavigate(null, beside)
            }}
          />
          <div className="crs-reader-actions">
            {writing ? (
              <div className="crs-reader-editing">
                <span className="crs-reader-editing-mark">
                  <PenLine aria-hidden="true" />
                  {text.editing}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<BookOpen />}
                  collapsible
                  onClick={() => {
                    switchMode(false)
                  }}
                >
                  {text.backToReading}
                </Button>
              </div>
            ) : null}
            {props.notesBeside === undefined ? null : (
              <NotesBesideButtons controls={props.notesBeside} />
            )}
            {moreMenu}
          </div>
        </div>
        <div
          ref={scroller}
          className="crs-reader-scroll"
          onScroll={(event) => {
            scrolled.set(placeKey, event.currentTarget.scrollTop)
          }}
        >
          <div ref={column} className="crs-reader-column" data-width={width}>
            <ReaderContent
              {...props}
              structure={structure}
              onPreview={() => {
                switchMode(false)
              }}
              onDetails={() => {
                setDetailsOpen(true)
              }}
              course={course}
              loading={data.status !== 'ready' && data.status !== 'error'}
              failed={data.status === 'error'}
              place={place}
              headingRef={headingRef}
              justDone={justDone}
            />
          </div>
        </div>
      </div>
      <p className="ui-visually-hidden" aria-live="polite">
        {spoken}
      </p>
      <CourseDetailsDialog
        course={detailsOpen ? course : null}
        onClose={() => {
          setDetailsOpen(false)
        }}
        onSave={structure.updateInfo}
        onOpenFile={() => {
          setDetailsOpen(false)
          if (course !== null) props.onOpenInNotes(course.path, false)
        }}
      />
      {categoryOpen && course !== null ? (
        <CategoryDialog
          open
          onOpenChange={setCategoryOpen}
          dir={course.dir}
          current={course.category}
          announce={props.announce}
        />
      ) : null}
    </div>
  )
}

function NotesBesideButtons({ controls }: { controls: NotesBesideControls }) {
  if (controls.phone) {
    return (
      <Button
        size="sm"
        variant="ghost"
        icon={<NotebookPen />}
        collapsible
        onClick={controls.onToggle}
      >
        {text.toNotes}
      </Button>
    )
  }
  return (
    <div className="crs-reader-beside" data-tour="course-notes-beside">
      <Button
        size="sm"
        variant="ghost"
        icon={<NotebookPen />}
        collapsible
        aria-pressed={controls.open}
        onClick={controls.onToggle}
      >
        {text.notesBeside}
      </Button>
      {controls.open ? (
        <IconButton label={text.swapSides} icon={<ArrowLeftRight />} onClick={controls.onSwap} />
      ) : null}
    </div>
  )
}

function PathTrail({
  course,
  place,
  courseHref,
  onOpenOverview,
}: {
  course: IndexedCourse | null
  place: LessonPlace | null
  courseHref: string
  onOpenOverview: (beside: boolean) => void
}) {
  const module =
    course === null || place === null || place.lesson.module < 0
      ? null
      : (course.modules[place.lesson.module] ?? null)
  return (
    <nav className="crs-reader-path" aria-label={text.path}>
      <ol>
        {course === null ? null : (
          <li>
            <a
              href={courseHref}
              title={course.title}
              aria-current={place === null ? 'page' : undefined}
              onClick={(event) => {
                event.preventDefault()
                onOpenOverview(withModifier(event))
              }}
            >
              {course.title}
            </a>
          </li>
        )}
        {module === null ? null : (
          <li>
            <span title={module}>{module}</span>
          </li>
        )}
      </ol>
    </nav>
  )
}

function ReaderContent({
  course,
  loading,
  failed,
  place,
  headingRef,
  justDone,
  ...props
}: CourseReaderProps & {
  course: IndexedCourse | null
  loading: boolean
  failed: boolean
  place: LessonPlace | null
  justDone: ReadonlySet<string>
  structure: StructureControls
  onPreview: () => void
  onDetails: () => void
}) {
  const opened = useOpenedCourses(props.services.local, props.services.vaultId)
  if (course === null) {
    const folder = props.dir.slice(props.dir.indexOf('/') + 1)
    return (
      <div className="crs-read-state">
        <h1 ref={headingRef} tabIndex={-1} className="crs-read-title">
          {folder}
        </h1>
        {loading ? (
          <p className="crs-state" role="status">
            <Spinner size={14} label={null} />
            {coursesStrings.loading}
          </p>
        ) : (
          <Notice tone="warning">
            {failed ? coursesStrings.loadError : coursesStrings.course.notFound}
          </Notice>
        )}
      </div>
    )
  }
  if (props.lesson === undefined && props.write === true) {
    return (
      <WriteOverview
        course={course}
        structure={props.structure}
        headingRef={headingRef}
        onDetails={props.onDetails}
        onCreated={(lesson) => {
          props.onNavigate(lesson, false)
        }}
      />
    )
  }
  if (props.lesson === undefined) {
    return (
      <CourseOverview
        course={course}
        {...(props.module === undefined ? {} : { module: props.module })}
        {...(headingRef === undefined ? {} : { headingRef })}
        lessonHref={(lesson) => props.placeHref(lesson)}
        categoryHref={props.categoryHref}
        onOpenLesson={props.onNavigate}
        onOpenCategory={props.onOpenCategory}
        onGenerate={props.onGenerate}
        opened={opened?.[courseKey(props.dir)]}
      />
    )
  }
  if (place === null) {
    return (
      <div className="crs-read-state">
        <h1 ref={headingRef} tabIndex={-1} className="crs-read-title">
          {props.lesson}
        </h1>
        <Notice tone="warning">{text.notInOutline}</Notice>
        <a
          className="crs-read-link"
          href={props.placeHref(null)}
          onClick={(event) => {
            event.preventDefault()
            props.onNavigate(null, withModifier(event))
          }}
        >
          {text.toOverview}
        </a>
      </div>
    )
  }
  if (props.write === true) {
    return <LessonWriting {...props} course={course} place={place} headingRef={headingRef} />
  }
  return (
    <LessonView
      // A lesson's own state (its marks, its step before the text) starts anew with each lesson.
      key={place.lesson.target}
      {...props}
      course={course}
      place={place}
      headingRef={headingRef}
      justDone={justDone}
    />
  )
}

/** A lesson in write mode: its panel, then its text in the editor (or a way to start it). */
function LessonWriting({
  course,
  place,
  headingRef,
  structure,
  renderWriter,
  onPreview,
  onGenerate,
  announce,
  dir,
}: CourseReaderProps & {
  course: IndexedCourse
  place: LessonPlace
  structure: StructureControls
  onPreview: () => void
}) {
  const { lesson, index } = place
  const editor = useCourseEditor(dir)
  const images = useCourseImageLoader()
  const panel = (status: ReactNode) => (
    <LessonPanel
      course={course}
      lesson={lesson}
      number={index + 1}
      structure={structure}
      status={status}
      headingRef={headingRef}
      onPreview={onPreview}
    />
  )
  const storeImage = useCallback<LessonWriterSlots['storeImage']>(
    (file, from) => storeLessonImage(editor, file, from),
    [editor],
  )
  if (lesson.path === null) {
    return (
      <article className="crs-writing">
        {panel(null)}
        <div className="crs-read-pending">
          <p className="crs-read-pending-title">{write.pendingTitle}</p>
          <p className="crs-quiet">{write.pendingText}</p>
          <div className="crs-write-pending-actions">
            <Button
              variant="primary"
              icon={<FilePen />}
              onClick={() => {
                void structure.writePending(lesson.target, lesson.title)
              }}
            >
              {write.createEmpty}
            </Button>
            <Button
              icon={<Sparkles />}
              onClick={() => {
                onGenerate(lesson.target)
              }}
            >
              {coursesStrings.course.generate}
            </Button>
          </div>
        </div>
      </article>
    )
  }
  return (
    <article className="crs-writing">
      {renderWriter(lesson.path, {
        title: lesson.title,
        head: ({ status }) => panel(status),
        tools: (controls) => <ActivityTool controls={controls} announce={announce} />,
        storeImage,
        images,
      })}
    </article>
  )
}

function LessonView({
  course,
  place,
  headingRef,
  justDone,
  services,
  renderLesson,
  placeHref,
  onNavigate,
  onGenerate,
  pretest,
}: CourseReaderProps & {
  course: IndexedCourse
  place: LessonPlace
  justDone: ReadonlySet<string>
}) {
  const { lesson, index, previous, next } = place
  const { conclude, busy, concluded } = useConclude(course, lesson, services)
  const done = lesson.done || concluded
  const missingIds = !done && (lesson.id === undefined || course.id === undefined)
  const popped = (justDone.has(lesson.target) || concluded) && decorativeMotion()
  const titleId = useId()
  const images = useCourseImageLoader()
  const pretestState = useSyncExternalStore(pretest.subscribe, pretest.getSnapshot)
  // The lesson whose step gave way on this screen: the text shows at once, before the device
  // has saved that it was seen (or without saving, when its quizzes could not be read).
  const [passed, setPassed] = useState<string | null>(null)
  const decision = passed === lesson.target || done ? 'text' : pretestDecision(lesson, pretestState)
  const bodyRef = useRef<HTMLDivElement>(null)
  // Marks need the lesson's and the course's ids (they name the lesson in the log).
  const highlighter = useHighlighter({
    lesson: lesson.path === null ? null : (lesson.id ?? null),
    course: course.id ?? null,
    path: lesson.path ?? course.path,
    services,
    root: bodyRef,
  })

  const goToText = (remember: boolean) => {
    const key = pretestKey(lesson)
    if (remember && key !== null) void pretest.markSeen(key)
    setPassed(lesson.target)
    // The keyboard goes to the lesson's title, right above its text.
    requestAnimationFrame(() => {
      document.getElementById(titleId)?.focus()
    })
  }

  let body: ReactNode
  if (lesson.path === null) {
    body = (
      <div className="crs-read-pending">
        <p className="crs-read-pending-title">{text.pendingTitle}</p>
        <p className="crs-quiet">{text.pendingText}</p>
        <Button
          icon={<Sparkles />}
          onClick={() => {
            onGenerate(lesson.target)
          }}
        >
          {coursesStrings.course.generate}
        </Button>
      </div>
    )
  } else if (decision === 'offer') {
    body = (
      <LessonPretest
        key={lesson.path}
        path={lesson.path}
        onDone={() => {
          goToText(true)
        }}
        onUnavailable={() => {
          setPassed(lesson.target)
        }}
      />
    )
  } else if (decision === 'wait') {
    body = null
  } else {
    body = renderLesson(
      lesson.path,
      text.lessonLabel(lesson.title),
      images,
      highlighter.annotations,
    )
  }

  return (
    <article className="crs-reading" aria-labelledby={titleId}>
      <header className="crs-read-head">
        <h1 ref={headingRef} id={titleId} tabIndex={-1} className="crs-read-title">
          {lesson.title}
        </h1>
        <p className="crs-read-meta">
          <span className="crs-read-place">{text.place(index + 1, course.lessons.length)}</span>
          {done ? (
            <span className="crs-read-done">
              <CircleCheck aria-hidden="true" data-pop={popped ? '' : undefined} />
              {text.concluded}
            </span>
          ) : null}
          {decision === 'text' ? highlighter.list : null}
        </p>
      </header>
      <div ref={bodyRef} className="crs-read-body" aria-busy={decision === 'wait' || undefined}>
        {body}
      </div>
      {decision === 'text' ? highlighter.layer : null}
      <nav className="crs-read-foot" aria-label={text.footLabel} data-tour="course-steps">
        <StepLink
          direction="previous"
          lesson={previous}
          href={previous === null ? null : placeHref(previous.target)}
          onOpen={(beside) => {
            if (previous !== null) onNavigate(previous.target, beside)
          }}
        />
        <div className="crs-read-conclude">
          {done ? (
            <span className="crs-read-concluded" role="status">
              <CircleCheck aria-hidden="true" data-pop={popped ? '' : undefined} />
              {coursesStrings.lesson.concluded}
            </span>
          ) : lesson.path === null || decision !== 'text' ? null : (
            // While the step before the text is on screen, its "Ler a aula" is the one main action.
            <Button
              variant="primary"
              icon={<Check />}
              busy={busy}
              disabled={conclude === null}
              title={missingIds ? coursesStrings.lesson.noIds : undefined}
              onClick={() => {
                conclude?.()
              }}
            >
              {coursesStrings.lesson.conclude}
            </Button>
          )}
          {missingIds && lesson.path !== null && decision === 'text' ? (
            <p className="crs-quiet">{coursesStrings.lesson.noIds}</p>
          ) : null}
        </div>
        <StepLink
          direction="next"
          lesson={next}
          href={next === null ? null : placeHref(next.target)}
          onOpen={(beside) => {
            if (next !== null) onNavigate(next.target, beside)
          }}
        />
      </nav>
    </article>
  )
}

function StepLink({
  direction,
  lesson,
  href,
  onOpen,
}: {
  direction: 'previous' | 'next'
  lesson: IndexedLesson | null
  href: string | null
  onOpen: (beside: boolean) => void
}) {
  const label = direction === 'previous' ? text.previous : text.next
  if (lesson === null || href === null) {
    return <span className="crs-step-link" data-direction={direction} data-empty="" />
  }
  const Arrow = direction === 'previous' ? ArrowLeft : ArrowRight
  return (
    <a
      className="crs-step-link"
      data-direction={direction}
      href={href}
      onClick={(event) => {
        event.preventDefault()
        onOpen(withModifier(event))
      }}
    >
      <Arrow aria-hidden="true" />
      <span className="crs-step-text">
        <span className="crs-step-label">{label}</span>
        <span className="crs-step-title">
          {lesson.title}
          {lesson.path === null ? (
            <span className="crs-lesson-pending">{coursesStrings.course.pending}</span>
          ) : null}
        </span>
      </span>
    </a>
  )
}
