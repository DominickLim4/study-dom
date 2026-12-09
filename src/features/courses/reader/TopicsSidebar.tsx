import {
  ArrowLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDashed,
  PanelLeftClose,
  PanelRightClose,
  Search,
  X,
} from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { IconButton, Meter } from '@/ui'
import { decorativeMotion, reducedMotion, useEntrance } from '@/ui/motion'
import type { IndexedCourse } from '@/vault'
import { coursesStrings } from '@/features/courses/strings'
import type { Outline, OutlineLesson, OutlineModule } from './outline'
import {
  StructureTopics,
  type StructureTopicsProps,
} from '@/features/courses/writer/StructureTopics'
import { writerStrings } from '@/features/courses/writer/strings'

const text = coursesStrings.reader

/**
 * How the topics are used: to read and move between lessons, or (write mode) to edit the
 * course's structure: the same place, with the structure's controls.
 */
export type TopicsVariant = 'read' | 'write'

export interface TopicsSidebarProps {
  course: IndexedCourse
  outline: Outline
  variant: TopicsVariant
  /** Beside the text, or a drawer over it (a narrow pane, a phone). */
  placement: 'side' | 'drawer'
  /** The presentation is shown (the course's name is the current place). */
  atOverview: boolean
  filter: string
  onFilter: (filter: string) => void
  onToggleModule: (module: OutlineModule, open: boolean) => void
  coursesHref: string
  courseHref: string
  lessonHref: (target: string) => string
  onBack: () => void
  onOpenOverview: (beside: boolean) => void
  onOpenLesson: (target: string, beside: boolean) => void
  /** Folds the topics away (beside the text) or closes the drawer. */
  onHide: () => void
  /** The button that hides the topics, for the focus to come back to it. */
  hideRef?: RefObject<HTMLButtonElement | null>
  /** The text's edge the topics sit on (the end with the notes on the left of the course). */
  edge?: 'start' | 'end'
  /** The id of the column the hide button folds (beside the text). */
  columnId?: string
  /** Lessons concluded on this page since it opened: their check pops in. */
  justDone: ReadonlySet<string>
  /** The structure editor, shown instead of the outline in the write variant. */
  structure?: StructureTopicsProps
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** Moves the current lesson's bar from where it was to where it is now, in one glide. */
function useMarkerGlide(list: RefObject<HTMLElement | null>, current: string | null): void {
  const previous = useRef<{ target: string; top: number } | null>(null)
  useLayoutEffect(() => {
    const root = list.current
    if (root === null) return
    const bar = root.querySelector<HTMLElement>('[aria-current="page"] .crs-topic-bar')
    const top = bar?.getBoundingClientRect().top ?? null
    const before = previous.current
    if (
      bar !== null &&
      top !== null &&
      before !== null &&
      current !== null &&
      before.target !== current &&
      typeof bar.animate === 'function' &&
      !reducedMotion()
    ) {
      const distance = before.top - top
      if (Math.abs(distance) > 1 && Math.abs(distance) < root.clientHeight * 2) {
        bar.animate([{ transform: `translateY(${String(distance)}px)` }, { transform: 'none' }], {
          duration: 260,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        })
      }
    }
    previous.current = current === null || top === null ? null : { target: current, top }
  }, [current, list])
}

/**
 * The topics of a course, beside the text (or over it as a drawer): back to Cursos, the course
 * with its progress, a filter, and the outline, a disclosure navigation (modules are buttons that
 * show and hide their list of lesson links). The current lesson has the accent bar and
 * aria-current="page"; done lessons a check; lessons not written yet say so.
 */
export function TopicsSidebar(props: TopicsSidebarProps) {
  const {
    course,
    outline,
    placement,
    atOverview,
    filter,
    onFilter,
    coursesHref,
    courseHref,
    onBack,
    onOpenOverview,
    onHide,
    hideRef,
    edge = 'start',
    columnId,
  } = props
  const side = placement === 'side'
  const titleId = useId()
  const scroller = useRef<HTMLDivElement>(null)
  const current =
    [...outline.loose, ...outline.modules.flatMap((module) => module.lessons)].find(
      (item) => item.current,
    )?.lesson.target ?? null
  useMarkerGlide(scroller, current)
  const entering = useEntrance()

  // The current lesson is kept in sight in the list (opening on a lesson far down the outline).
  useEffect(() => {
    const link = scroller.current?.querySelector<HTMLElement>('[aria-current="page"]')
    link?.scrollIntoView({ block: 'nearest' })
  }, [current])

  return (
    <div className="crs-topics" data-tour="course-topics">
      <div className="crs-topics-head">
        <a
          className="crs-topics-back"
          href={coursesHref}
          onClick={(event) => {
            if (withModifier(event)) return
            event.preventDefault()
            onBack()
          }}
        >
          <ArrowLeft aria-hidden="true" />
          {text.back}
        </a>
        <IconButton
          ref={hideRef}
          className="crs-topics-hide"
          label={placement === 'drawer' ? text.closeTopics : text.hideTopics}
          icon={!side ? <X /> : edge === 'end' ? <PanelRightClose /> : <PanelLeftClose />}
          aria-expanded={side ? true : undefined}
          aria-controls={side ? columnId : undefined}
          data-tour={side ? 'course-topics-toggle' : undefined}
          onClick={onHide}
        />
      </div>
      <nav className="crs-topics-nav" aria-labelledby={titleId}>
        <h2 id={titleId} className="ui-visually-hidden">
          {props.variant === 'write' ? writerStrings.structure : text.topicsLabel}
        </h2>
        <a
          className="crs-topics-course"
          href={courseHref}
          aria-current={atOverview ? 'page' : undefined}
          onClick={(event) => {
            event.preventDefault()
            onOpenOverview(withModifier(event))
          }}
        >
          {course.title}
        </a>
        {props.variant === 'write' && props.structure !== undefined ? (
          <StructureTopics {...props.structure} />
        ) : (
          <>
            <div className="crs-topics-progress">
              <Meter
                label={coursesStrings.progressLabel(course.title)}
                value={outline.done}
                max={outline.total}
                valueText={coursesStrings.progress(outline.done, outline.total)}
              />
              <span className="crs-topics-count">
                {coursesStrings.progress(outline.done, outline.total)}
              </span>
            </div>
            <div className="crs-topics-filter">
              <Search aria-hidden="true" />
              <input
                type="search"
                className="crs-topics-filter-input"
                aria-label={text.filter}
                placeholder={text.filterPlaceholder}
                autoComplete="off"
                spellCheck={false}
                value={filter}
                onChange={(event) => {
                  onFilter(event.currentTarget.value)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && filter !== '') {
                    event.preventDefault()
                    event.stopPropagation()
                    onFilter('')
                  }
                }}
              />
            </div>
            <div ref={scroller} className="crs-topics-scroll">
              <ul className="crs-topics-list" data-stagger={entering ? '' : undefined}>
                {outline.loose.map((item) => (
                  <li key={item.lesson.target}>
                    <LessonLink {...props} item={item} />
                  </li>
                ))}
                {outline.modules.map((module) => (
                  <ModuleGroup key={module.index} {...props} module={module} />
                ))}
              </ul>
              {outline.empty ? (
                <p className="crs-topics-empty" role="status">
                  {text.noMatch(filter.trim())}
                </p>
              ) : course.lessons.length === 0 && course.modules.length === 0 ? (
                <p className="crs-topics-empty">{coursesStrings.noLessons}</p>
              ) : null}
            </div>
          </>
        )}
      </nav>
    </div>
  )
}

function ModuleGroup(props: TopicsSidebarProps & { module: OutlineModule }) {
  const { module, onToggleModule, outline } = props
  const listId = useId()
  const lessons: ReactNode =
    module.lessons.length === 0 ? (
      <p className="crs-topics-module-empty">{coursesStrings.course.moduleEmpty}</p>
    ) : (
      <ul className="crs-topics-sublist">
        {module.lessons.map((item) => (
          <li key={item.lesson.target}>
            <LessonLink {...props} item={item} />
          </li>
        ))}
      </ul>
    )
  return (
    <li className="crs-topics-module" data-current={module.current ? '' : undefined}>
      <button
        type="button"
        className="crs-topics-module-toggle"
        aria-expanded={module.open}
        aria-controls={listId}
        // While filtering, every module with a match is open; the button does not fold it then.
        aria-disabled={outline.filtering ? true : undefined}
        onClick={() => {
          if (!outline.filtering) onToggleModule(module, !module.open)
        }}
      >
        <ChevronRight className="crs-topics-caret" aria-hidden="true" />
        <span className="crs-topics-module-title">{module.title}</span>
        <span className="crs-topics-module-count" aria-hidden="true">
          {text.moduleCount(module.done, module.total)}
        </span>
        <span className="ui-visually-hidden">
          , {text.moduleCountSpoken(module.done, module.total)}
        </span>
      </button>
      <div
        id={listId}
        className="crs-topics-module-body"
        data-open={module.open ? '' : undefined}
        inert={!module.open}
      >
        <div className="crs-topics-module-inner">{lessons}</div>
      </div>
    </li>
  )
}

function LessonLink({
  item,
  lessonHref,
  onOpenLesson,
  justDone,
}: TopicsSidebarProps & { item: OutlineLesson }) {
  const { lesson, current, pending } = item
  const Mark = pending ? CircleDashed : lesson.done ? CircleCheck : Circle
  const popped = lesson.done && justDone.has(lesson.target) && decorativeMotion()
  return (
    <a
      className="crs-topic"
      href={lessonHref(lesson.target)}
      aria-current={current ? 'page' : undefined}
      data-done={lesson.done ? '' : undefined}
      data-pending={pending ? '' : undefined}
      onClick={(event) => {
        event.preventDefault()
        onOpenLesson(lesson.target, withModifier(event))
      }}
    >
      {current ? <span className="crs-topic-bar" aria-hidden="true" /> : null}
      <Mark
        key={lesson.done ? 'done' : 'open'}
        className="crs-topic-mark"
        aria-hidden="true"
        data-pop={popped ? '' : undefined}
      />
      <span className="crs-topic-title">{lesson.title}</span>
      {pending ? <span className="crs-topic-tag">{coursesStrings.course.pending}</span> : null}
      {lesson.done ? <span className="ui-visually-hidden">, {text.doneSpoken}</span> : null}
    </a>
  )
}
