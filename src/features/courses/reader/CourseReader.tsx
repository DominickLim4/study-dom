import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  FilePen,
  Folder,
  ListTree,
  PanelLeftOpen,
  Sparkles,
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
import { Button, IconButton, MenuItem, MoreMenu, Notice, SegmentedControl, Spinner } from '@/ui'
import { decorativeMotion, reducedMotion } from '@/ui/motion'
import type { IndexedCourse, IndexedLesson } from '@/vault'
import { CategoryDialog } from '@/features/courses/course/CategoryDialog'
import { courseAt, useCoursesData } from '@/features/courses/data'
import { useConclude } from '@/features/courses/lesson/conclude'
import type { CoursesServices } from '@/features/courses/services'
import { coursesStrings } from '@/features/courses/strings'
import { CourseOverview } from './CourseOverview'
import { buildOutline, lessonPlace, type LessonPlace, type OutlineModule } from './outline'
import {
  DEFAULT_READER_PREFS,
  courseKey,
  moduleKey,
  type ReaderPrefsControls,
  type ReaderWidth,
} from './prefs'
import { TopicsSidebar } from './TopicsSidebar'
import './reader.css'

const text = coursesStrings.reader

/** Below this width of the screen the topics are a drawer over the text instead of beside it. */
export const SIDE_TOPICS_MIN_WIDTH = 860

export interface CourseReaderProps {
  dir: VaultPath
  /** The lesson shown (its outline target); without it, the course's presentation. */
  lesson?: string
  /** A module of the outline to show on the presentation, by its heading. */
  module?: string
  headingRef?: Ref<HTMLHeadingElement> | undefined
  services: CoursesServices
  prefs: ReaderPrefsControls
  /**
   * The lesson's text, drawn by the app with the notes' reader (one editor in the app), not
   * editable; the activities in it are the app's blocks, as in any note.
   */
  renderLesson: (path: VaultPath, label: string) => ReactNode
  coursesHref: string
  categoryHref: (category: string) => string
  /** The course screen at a lesson, or at the presentation without one. */
  placeHref: (lesson: string | null) => string
  /** Shows a lesson of this course (or the presentation), here or in a pane beside. */
  onNavigate: (lesson: string | null, beside: boolean) => void
  onBack: () => void
  onOpenCategory: (category: string) => void
  onGenerate: (target: string) => void
  /** "Editar aula" and "Editar curso": the file in the notes editor, as it works today. */
  onEdit: (path: VaultPath, beside: boolean) => void
  announce: (message: string, tone?: 'positive' | 'negative') => void
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** Beside the text, or a drawer over it, by the width the screen has (a pane, a phone). */
function usePlacement(root: RefObject<HTMLElement | null>): 'side' | 'drawer' | null {
  const [placement, setPlacement] = useState<'side' | 'drawer' | null>(null)
  useLayoutEffect(() => {
    const element = root.current
    if (element === null) return
    const measure = () => {
      const width = element.getBoundingClientRect().width
      if (width > 0) setPlacement(width >= SIDE_TOPICS_MIN_WIDTH ? 'side' : 'drawer')
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [root])
  return placement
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
  const { data } = useCoursesData()
  const course = data.status === 'ready' ? courseAt(data.courses, dir) : null
  const prefs = useSyncExternalStore(prefsStore.subscribe, prefsStore.getSnapshot)
  const root = useRef<HTMLDivElement>(null)
  const placement = usePlacement(root)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const drawerId = useId()
  const showRef = useRef<HTMLButtonElement>(null)
  const hideRef = useRef<HTMLButtonElement>(null)
  const justDone = useJustDone(course)
  const place = course === null || target === undefined ? null : lessonPlace(course, target)
  const key = courseKey(dir)

  const collapsed = (prefs ?? DEFAULT_READER_PREFS).collapsed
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
    void prefsStore.setCollapsed(true).then(() => {
      requestAnimationFrame(() => showRef.current?.focus())
    })
  }
  const showTopics = () => {
    if (placement === 'drawer') {
      setDrawerOpen(true)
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
        root.current?.querySelector<HTMLElement>('.crs-read-title')?.focus({ preventScroll: true })
      })
    }
  }, [course, place, placeKey, placement])

  // ---- the header --------------------------------------------------------------------------

  const [categoryOpen, setCategoryOpen] = useState(false)
  const lessonPath = place?.lesson.path ?? null
  const moreMenu =
    course === null ? null : (
      <MoreMenu label={text.more}>
        {lessonPath === null ? null : (
          <MenuItem
            icon={<FilePen />}
            onSelect={() => {
              props.onEdit(lessonPath, false)
            }}
          >
            {text.editLesson}
          </MenuItem>
        )}
        <MenuItem
          icon={<FilePen />}
          onSelect={() => {
            props.onEdit(course.path, false)
          }}
        >
          {text.editCourse}
        </MenuItem>
        <MenuItem
          icon={<Folder />}
          onSelect={() => {
            setCategoryOpen(true)
          }}
        >
          {coursesStrings.category.set}
        </MenuItem>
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
        icon={<PanelLeftOpen />}
        data-tour="course-topics-toggle"
        onClick={showTopics}
      />
    ) : null

  const topics =
    course === null || outline === null ? null : (
      <TopicsSidebar
        course={course}
        outline={outline}
        variant="read"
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
        justDone={justDone}
      />
    )

  return (
    <div
      ref={root}
      className="crs-reader"
      data-placement={placement ?? undefined}
      data-topics={sideShown ? 'side' : drawerShown ? 'drawer' : 'hidden'}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && drawerShown) {
          event.preventDefault()
          hideTopics()
        }
      }}
    >
      {sideShown ? (
        <div ref={sidebar} className="crs-reader-side">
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
            <div className="crs-reader-width" data-tour="course-width">
              <SegmentedControl<ReaderWidth>
                label={text.width}
                value={width}
                options={[
                  { value: 'comfortable', label: text.comfortable },
                  { value: 'wide', label: text.wide },
                ]}
                onValueChange={(next) => {
                  void prefsStore.setWidth(next)
                }}
              />
            </div>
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
}) {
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
  return (
    <LessonView
      {...props}
      course={course}
      place={place}
      headingRef={headingRef}
      justDone={justDone}
    />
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
        </p>
      </header>
      <div className="crs-read-body">
        {lesson.path === null ? (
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
        ) : (
          renderLesson(lesson.path, text.lessonLabel(lesson.title))
        )}
      </div>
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
          ) : lesson.path === null ? null : (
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
          {missingIds && lesson.path !== null ? (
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
