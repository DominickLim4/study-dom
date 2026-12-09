import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  FileUp,
  Folder,
  FolderInput,
  PenLine,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react'
import type { LocalStore, VaultPath } from '@/platform/types'
import { useListPrefs, useListSearch } from '@/session'
import {
  Button,
  EmptyState,
  ListTools,
  MenuItem,
  MenuSeparator,
  Meter,
  MoreMenu,
  Spinner,
  withModifier,
} from '@/ui'
import { useEntrance } from '@/ui/motion'
import {
  DEFAULT_LIST_PREFS,
  LIST_FILTERS,
  LIST_SORTS,
  categoryTree,
  findCategory,
  formatCourseCategory,
  itemsBelow,
  organizeList,
  parseCourseCategory,
  pickInProgress,
  type ListPrefs,
} from '@/vault'
import { CategoryDialog } from '@/features/courses/course/CategoryDialog'
import { pendingCount, useCoursesData, type CoursesData } from '@/features/courses/data'
import { coursesStrings } from '@/features/courses/strings'
import { LIST_PREFS_KEY, searchKey, useCollapsedSections, useOpenedCourses } from './device'
import { courseEntry, courseKey, type CourseEntry } from './organize'
import { StepLine } from './step-line'
import './course-list.css'

const text = coursesStrings
const list = coursesStrings.list

export interface CoursesScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  courseHref: (dir: VaultPath) => string
  noteHref: (path: VaultPath) => string
  /** Opens a course; `beside` when asked with a modifier. */
  onOpenCourse: (dir: VaultPath, beside: boolean) => void
  /** Opens a course in write mode ("Escrever"). */
  onWriteCourse: (dir: VaultPath) => void
  /** Opens a lesson note; `beside` when asked with a modifier. */
  onOpenLesson: (path: VaultPath, beside: boolean) => void
  /** Asks for a pending lesson to be written ("Gerar a próxima aula"). */
  onGenerate: (dir: VaultPath, target: string) => void
  onNew: () => void
  onImport: () => void
  /** "Mover para a lixeira" in a card's menu: asks to move its folder to the trash. */
  onTrash: (dir: VaultPath, opener: Element) => void
  /** Says something in the app's status line (the category dialog's outcome). */
  announce: (message: string, tone?: 'positive' | 'negative') => void
  /** Where the list keeps its filter, order, closed sections and the courses opened. */
  local: LocalStore
  vaultId: string
  /**
   * The category shown ('Backend/Python'), with the courses filed in it and below; '' for the
   * courses without one; absent for every course, grouped by category.
   */
  category?: string
  /** Every course: the list's own address. */
  coursesHref: string
  categoryHref: (category: string) => string
  /** Shows a category's page ('' for "Sem categoria"), or every course for null. */
  onOpenCategory: (category: string | null) => void
}

type Tree = ReturnType<typeof categoryTree<CourseEntry>>

/** What the screen shows: every course (grouped when some has a category), or one category. */
type Shown =
  | { kind: 'all'; tree: Tree }
  | { kind: 'category'; names: string[]; node: ReturnType<typeof findCategory<CourseEntry>> }
  | { kind: 'none'; entries: CourseEntry[] }

/** The tools show from this many courses on (fewer are seen at a glance). */
const TOOLS_FROM = 4

function hueStyle(entry: CourseEntry): CSSProperties {
  return { '--crs-hue': `var(--${entry.hue})` } as CSSProperties
}

/** Cursos: where you stopped, then every course as a card, by category, to search and sort. */
export function CoursesScreen(props: CoursesScreenProps) {
  const { headingRef, onNew, onImport, category, local, vaultId } = props
  const { data, refresh } = useCoursesData()
  const opened = useOpenedCourses(local, vaultId)
  const [prefs, setPrefs] = useListPrefs(local, LIST_PREFS_KEY)
  const view: ListPrefs = prefs ?? DEFAULT_LIST_PREFS
  const [query, setQuery] = useListSearch(searchKey(vaultId))
  const [categoryFor, setCategoryFor] = useState<CourseEntry | null>(null)
  const root = useRef<HTMLDivElement>(null)

  const entries = useMemo(
    () =>
      data.status !== 'ready' || opened === null
        ? null
        : data.courses.map((course) => courseEntry(course, opened[courseKey(course.dir)])),
    [data, opened],
  )
  const names = useMemo(
    () => (category === undefined || category === '' ? null : parseCourseCategory(category)),
    [category],
  )
  const visible = useMemo(
    () => (entries === null ? null : organizeList(entries, { ...view, query })),
    [entries, query, view],
  )
  const shown = useMemo((): Shown | null => {
    if (visible === null) return null
    const tree = categoryTree(visible, (entry) => entry.course.category)
    if (category === '') return { kind: 'none', entries: tree.uncategorized }
    if (names === null) return { kind: 'all', tree }
    return { kind: 'category', names, node: findCategory(tree.root, names) }
  }, [category, names, visible])
  // Every course of the place shown, whatever the tools say: the counts and the sections' totals.
  const totals = useMemo(() => {
    const all = entries ?? []
    const tree = categoryTree(all, (entry) => entry.course.category)
    const byKey = new Map<string, number>([['', tree.uncategorized.length]])
    for (const node of tree.root.children) byKey.set(node.key, node.total)
    return byKey
  }, [entries])

  const resume = useMemo(
    () => (entries === null || category !== undefined ? null : pickInProgress(entries)),
    [category, entries],
  )
  const resuming = resume?.main != null

  const title =
    category === undefined
      ? text.title
      : category === ''
        ? text.category.none
        : ((shown?.kind === 'category' ? shown.node?.names.at(-1) : null) ??
          names?.at(-1) ??
          text.title)
  const count = entries === null ? null : entries.length
  // The search or a filter leave courses out; the order only moves them, so it narrows nothing.
  const narrowing = query !== '' || view.filter !== 'all'
  const showTools = entries !== null && (entries.length >= TOOLS_FROM || narrowing)
  // How many courses the place shown has after the tools (the status line, "Mostrar todos").
  const shownCount =
    shown === null
      ? 0
      : shown.kind === 'all'
        ? (visible?.length ?? 0)
        : shown.kind === 'none'
          ? shown.entries.length
          : (shown.node?.total ?? 0)

  // The props change only when the app re-renders the screen, not as the search is typed: the
  // cards (memo) keep their menus as they are.
  const actions: CardActions = useMemo(() => ({ ...props, onSetCategory: setCategoryFor }), [props])

  // "Mover para categoria…" from a card's "⋯": the keyboard goes back to that "⋯", and again once
  // the course shows in its new section (the card is made anew there); to the heading if the
  // course left this page.
  const refocus = useRef<{ key: string; before: string } | null>(null)
  const focusCard = (key: string): boolean => {
    const more = root.current?.querySelector<HTMLElement>(
      `[data-course="${CSS.escape(key)}"] .crs-card-more`,
    )
    if (more === null || more === undefined) return false
    more.focus()
    return true
  }
  useEffect(() => {
    const wanted = refocus.current
    if (wanted === null || entries === null) return
    const now = entries.find((entry) => courseKey(entry.course.dir) === wanted.key)
    const category =
      now?.course.category === undefined ? '' : formatCourseCategory(now.course.category)
    if (now !== undefined && category === wanted.before) return
    refocus.current = null
    const lost = document.activeElement === null || document.activeElement === document.body
    if (lost && !focusCard(wanted.key)) root.current?.querySelector<HTMLElement>('h1')?.focus()
  }, [entries])

  return (
    <div className="crs-list" ref={root}>
      {category === undefined ? null : (
        <CategoryPath
          names={shown?.kind === 'category' ? (shown.node?.names ?? shown.names) : names}
          none={category === ''}
          {...props}
        />
      )}
      <header className="crs-list-head">
        <div className="crs-list-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            {title}
          </h1>
          {count === null || category !== undefined || count === 0 ? null : (
            <p className="crs-list-count">{text.count(count)}</p>
          )}
        </div>
        <div className="crs-list-actions">
          {/* "Continuar" is the screen's one main action while there is a course to go on with. */}
          <Button
            variant={resuming ? 'secondary' : 'primary'}
            icon={<Plus />}
            data-tour="courses-new"
            onClick={onNew}
          >
            {text.newCourse}
          </Button>
          <MoreMenu label={text.more} data-tour="courses-more">
            <MenuItem icon={<FileUp aria-hidden="true" />} onSelect={onImport}>
              {text.importPackage}
            </MenuItem>
          </MoreMenu>
        </div>
      </header>
      {resume?.main == null ? null : (
        <Resume main={resume.main} others={resume.others} {...props} />
      )}
      {showTools ? (
        <ListTools
          label={list.tools}
          search={{
            label: list.search,
            placeholder: list.searchPlaceholder,
            value: query,
            onChange: setQuery,
          }}
          status={narrowing ? list.results(shownCount) : ''}
          filter={{
            label: list.filter,
            value: view.filter,
            options: LIST_FILTERS.map((value) => ({ value, label: list.filters[value] })),
            onChange: (filter) => {
              setPrefs((current) => ({ ...current, filter }))
            },
          }}
          sort={{
            label: list.sort,
            value: view.sort,
            options: LIST_SORTS.map((value) => ({ value, label: list.sorts[value] })),
            onChange: (sort) => {
              setPrefs((current) => ({ ...current, sort }))
            },
          }}
        />
      ) : null}
      <div className="crs-list-body" data-tour="courses-list">
        {entries === null || shown === null ? (
          <DataState data={data} refresh={refresh} />
        ) : entries.length === 0 && category === undefined ? (
          <EmptyState
            action={
              <Button icon={<Plus />} onClick={onNew}>
                {text.newCourse}
              </Button>
            }
          >
            {text.empty}
          </EmptyState>
        ) : shownCount === 0 && narrowing ? (
          <EmptyState
            action={
              <Button
                onClick={() => {
                  setQuery('')
                  setPrefs((current) => ({ ...current, filter: 'all' }))
                }}
              >
                {list.showAll}
              </Button>
            }
          >
            {list.noMatch(query, view.filter === 'all' ? null : list.filters[view.filter])}
          </EmptyState>
        ) : (
          <ShownCourses shown={shown} totals={totals} actions={actions} />
        )}
      </div>
      {categoryFor === null ? null : (
        <CategoryDialog
          open
          onOpenChange={(open) => {
            if (!open) setCategoryFor(null)
          }}
          dir={categoryFor.course.dir}
          current={categoryFor.course.category}
          announce={props.announce}
          onSaved={() => {
            const { course } = categoryFor
            refocus.current = {
              key: courseKey(course.dir),
              before: course.category === undefined ? '' : formatCourseCategory(course.category),
            }
          }}
          onCloseAutoFocus={(event) => {
            // The menu item that opened the dialog is gone: back to the card's "⋯".
            event.preventDefault()
            if (!focusCard(courseKey(categoryFor.course.dir))) {
              root.current?.querySelector<HTMLElement>('h1')?.focus()
            }
          }}
        />
      )}
    </div>
  )
}

// ---- where you stopped ---------------------------------------------------------------------------

function Resume({
  main,
  others,
  courseHref,
  onOpenCourse,
  onOpenLesson,
  onGenerate,
}: CoursesScreenProps & { main: CourseEntry; others: CourseEntry[] }) {
  const { course, step } = main
  const titleId = useId()
  return (
    <section className="crs-resume" aria-label={list.resume} style={hueStyle(main)} data-rise="">
      <div className="crs-resume-main">
        <p className="crs-resume-label">{list.resume}</p>
        <p className="crs-resume-title" id={titleId}>
          <a
            href={courseHref(course.dir)}
            onClick={(event) => {
              event.preventDefault()
              onOpenCourse(course.dir, withModifier(event))
            }}
          >
            {course.title}
          </a>
        </p>
        {step === null ? null : <StepLine step={step} className="crs-resume-step" />}
        <div className="crs-resume-foot">
          <div className="crs-resume-meter">
            <Meter
              label={text.progressLabel(course.title)}
              value={course.done}
              max={course.total}
              valueText={text.progress(course.done, course.total)}
            />
            <span className="crs-count">{text.progress(course.done, course.total)}</span>
          </div>
          {step === null ? null : step.path === null ? (
            <Button
              variant="primary"
              icon={<Sparkles />}
              onClick={() => {
                onGenerate(course.dir, step.target)
              }}
            >
              {list.generateAction}
            </Button>
          ) : (
            <Button
              variant="primary"
              aria-describedby={titleId}
              onClick={(event) => {
                if (step.path !== null) onOpenLesson(step.path, withModifier(event))
              }}
            >
              {list.resumeAction}
            </Button>
          )}
        </div>
      </div>
      {others.length === 0 ? null : (
        <div className="crs-resume-others">
          <p className="crs-resume-others-title">{list.others}</p>
          <ul aria-label={list.othersLabel}>
            {others.map((other) => (
              <li key={other.course.path} style={hueStyle(other)}>
                <a
                  href={courseHref(other.course.dir)}
                  onClick={(event) => {
                    event.preventDefault()
                    onOpenCourse(other.course.dir, withModifier(event))
                  }}
                >
                  {other.course.title}
                </a>
                <span className="crs-count">
                  {text.progress(other.course.done, other.course.total)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

// ---- categories --------------------------------------------------------------------------------

function categoryLink(
  props: CoursesScreenProps,
  category: string | null,
  children: ReactNode,
  className?: string,
) {
  return (
    <a
      className={className}
      href={category === null ? props.coursesHref : props.categoryHref(category)}
      onClick={(event) => {
        event.preventDefault()
        props.onOpenCategory(category)
      }}
    >
      {children}
    </a>
  )
}

/** "Cursos › Backend › Python": the way back up from a category's page. */
function CategoryPath(props: CoursesScreenProps & { names: string[] | null; none: boolean }) {
  const { names, none } = props
  const crumbs: { label: string; category: string | null }[] = [
    { label: text.category.all, category: null },
  ]
  if (none) crumbs.push({ label: text.category.none, category: '' })
  else {
    ;(names ?? []).forEach((_, index) => {
      const upTo = (names ?? []).slice(0, index + 1)
      crumbs.push({ label: upTo.at(-1) ?? '', category: formatCourseCategory(upTo) })
    })
  }
  return (
    <nav className="crs-path" aria-label={text.category.path}>
      <ol>
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1
          return (
            <li key={`${String(index)}-${crumb.label}`}>
              {last ? (
                <span aria-current="page">{crumb.label}</span>
              ) : (
                <>
                  {categoryLink(props, crumb.category, crumb.label)}
                  <ChevronRight aria-hidden="true" />
                </>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

interface CardActions extends CoursesScreenProps {
  onSetCategory: (entry: CourseEntry) => void
}

/** The names of a course's category below `depth` ('Python' under Backend), for its card. */
function categoryBelow(entry: CourseEntry, depth: number): string | null {
  const rest = entry.course.category?.slice(depth) ?? []
  return rest.length === 0 ? null : rest.join(' › ')
}

function Cards({
  entries,
  depth,
  label,
  actions,
  hidden = false,
  id,
}: {
  entries: CourseEntry[]
  depth: number
  label: string
  actions: CardActions
  hidden?: boolean
  id?: string
}) {
  // The cards deal in when the grid first shows (the list opening, or a section opened); a filter
  // or a search changes them at once.
  const entering = useEntrance(!hidden)
  return (
    <ul
      className="crs-cards"
      aria-label={label}
      hidden={hidden}
      {...(id === undefined ? {} : { id })}
      data-stagger={entering ? '' : undefined}
    >
      {entries.map((entry) => (
        <CourseCard
          key={entry.course.path}
          entry={entry}
          place={categoryBelow(entry, depth)}
          actions={actions}
        />
      ))}
    </ul>
  )
}

/** A top category's section: its name (a button that closes and opens it) and its cards. */
function Section({
  heading,
  sectionKey,
  entries,
  total,
  depth,
  actions,
}: {
  heading: string
  sectionKey: string
  entries: CourseEntry[]
  total: number
  depth: number
  actions: CardActions
}) {
  const id = useId()
  const { collapsed, toggle } = useCollapsedSections(actions.local, actions.vaultId)
  const open = !(collapsed ?? []).includes(sectionKey)
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <section className="crs-section" aria-labelledby={`${id}-name`}>
      <h2 className="crs-section-title">
        <button
          type="button"
          className="crs-section-toggle"
          aria-expanded={open}
          aria-controls={`${id}-cards`}
          onClick={() => {
            toggle(sectionKey)
          }}
        >
          <Chevron className="crs-section-chevron" aria-hidden="true" />
          <span id={`${id}-name`}>{heading}</span>
          <span className="crs-section-count">{list.sectionCount(entries.length, total)}</span>
        </button>
      </h2>
      <Cards
        id={`${id}-cards`}
        hidden={!open || collapsed === null}
        entries={entries}
        depth={depth}
        label={heading}
        actions={actions}
      />
    </section>
  )
}

function ShownCourses({
  shown,
  totals,
  actions,
}: {
  shown: Shown
  totals: ReadonlyMap<string, number>
  actions: CardActions
}) {
  if (shown.kind === 'none') {
    return shown.entries.length === 0 ? (
      <EmptyState>{text.category.empty}</EmptyState>
    ) : (
      <Cards entries={shown.entries} depth={0} label={text.category.none} actions={actions} />
    )
  }
  if (shown.kind === 'category') {
    const { node } = shown
    if (node === null || node.total === 0) return <EmptyState>{text.category.empty}</EmptyState>
    const label = node.names.at(-1) ?? text.title
    return (
      <>
        {node.children.length === 0 ? null : (
          <ul className="crs-narrower" aria-label={text.category.narrower}>
            {node.children.map((child) => (
              <li key={child.key}>
                {categoryLink(
                  actions,
                  formatCourseCategory(child.names),
                  <>
                    <Folder aria-hidden="true" />
                    {child.names.at(-1)}
                    <span className="crs-section-count">{text.category.count(child.total)}</span>
                  </>,
                  'crs-narrower-link',
                )}
              </li>
            ))}
          </ul>
        )}
        <Cards
          entries={itemsBelow(node)}
          depth={node.names.length}
          label={label}
          actions={actions}
        />
      </>
    )
  }
  const { root, uncategorized } = shown.tree
  // No course has a category: one grid, as before categories existed.
  if (totals.size === 1) {
    return <Cards entries={uncategorized} depth={0} label={text.title} actions={actions} />
  }
  return (
    <div className="crs-sections">
      {root.children.map((node) => (
        <Section
          key={node.key}
          sectionKey={node.key}
          heading={node.names.at(-1) ?? ''}
          entries={itemsBelow(node)}
          total={totals.get(node.key) ?? node.total}
          depth={1}
          actions={actions}
        />
      ))}
      {uncategorized.length === 0 ? null : (
        <Section
          sectionKey=""
          heading={text.category.none}
          entries={uncategorized}
          total={totals.get('') ?? uncategorized.length}
          depth={0}
          actions={actions}
        />
      )}
    </div>
  )
}

function DataState({ data, refresh }: { data: CoursesData; refresh: () => void }) {
  if (data.status === 'error') {
    return (
      <div className="crs-state" role="alert">
        <p>{text.loadError}</p>
        <Button size="sm" onClick={refresh}>
          {text.retry}
        </Button>
      </div>
    )
  }
  return (
    <p className="crs-state" role="status">
      <Spinner size={14} label={null} />
      {data.status === 'building' ? text.building(data.indexed, data.total) : text.loading}
    </p>
  )
}

// ---- a card ------------------------------------------------------------------------------------

/**
 * A course: its colour, title, level and language, how much is done and the step to go on with.
 * The whole card opens the course (its title is the link, stretched over the card); the "⋯" sits
 * above it, a button of its own, never inside the link.
 */
const CourseCard = memo(function CourseCard({
  entry,
  place,
  actions,
}: {
  entry: CourseEntry
  place: string | null
  actions: CardActions
}) {
  const { course, step } = entry
  const id = useId()
  const card = useRef<HTMLLIElement>(null)
  const pending = pendingCount(course)
  const facts = [
    place,
    course.level === undefined ? null : text.level(course.level),
    course.language === undefined ? null : (text.language[course.language] ?? course.language),
  ].filter((fact): fact is string => fact !== null)
  const opener = () =>
    card.current?.querySelector('.crs-card-more') ?? card.current ?? document.body

  return (
    <li
      ref={card}
      className="crs-card ui-lift"
      data-state={entry.state}
      data-course={courseKey(course.dir)}
      style={hueStyle(entry)}
    >
      <span className="crs-card-band" aria-hidden="true" />
      <div className="crs-card-head">
        <a
          className="crs-card-link"
          href={actions.courseHref(course.dir)}
          aria-describedby={`${id}-about`}
          onClick={(event) => {
            event.preventDefault()
            actions.onOpenCourse(course.dir, withModifier(event))
          }}
        >
          {course.title}
        </a>
        {course.issues.length > 0 ? (
          <CircleAlert className="crs-card-alert" role="img" aria-label={text.broken} />
        ) : null}
        <MoreMenu label={list.cardMore(course.title)} className="crs-card-more">
          <MenuItem
            icon={<BookOpen aria-hidden="true" />}
            onSelect={() => {
              actions.onOpenCourse(course.dir, false)
            }}
          >
            {list.open}
          </MenuItem>
          <MenuItem
            icon={<PenLine aria-hidden="true" />}
            onSelect={() => {
              actions.onWriteCourse(course.dir)
            }}
          >
            {list.write}
          </MenuItem>
          {step?.path === null ? (
            <MenuItem
              icon={<Sparkles aria-hidden="true" />}
              onSelect={() => {
                actions.onGenerate(course.dir, step.target)
              }}
            >
              {list.generateAction}
            </MenuItem>
          ) : null}
          <MenuItem
            icon={<FolderInput aria-hidden="true" />}
            onSelect={() => {
              actions.onSetCategory(entry)
            }}
          >
            {list.moveTo}
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            icon={<Trash2 aria-hidden="true" />}
            tone="danger"
            onSelect={() => {
              actions.onTrash(course.dir, opener())
            }}
          >
            {list.trash}
          </MenuItem>
        </MoreMenu>
      </div>
      <div id={`${id}-about`} className="crs-card-about">
        {facts.length === 0 ? null : (
          <p className="crs-card-facts">
            {facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </p>
        )}
        <div className="crs-card-foot">
          <div className="crs-card-progress">
            <Meter
              label={text.progressLabel(course.title)}
              value={course.done}
              max={course.total}
              valueText={text.progress(course.done, course.total)}
            />
            <span className="crs-count">{text.progress(course.done, course.total)}</span>
          </div>
          {course.total === 0 ? (
            <p className="crs-card-next">{text.noLessons}</p>
          ) : step === null ? (
            <p className="crs-card-next" data-done="">
              {text.allDone}
            </p>
          ) : (
            <p className="crs-card-next">
              {step.kind === 'resume' ? text.resumeAt(step.title) : text.next(step.title)}
              {pending === 0 ? null : (
                <span className="crs-card-pending">{text.pending(pending)}</span>
              )}
            </p>
          )}
        </div>
      </div>
    </li>
  )
})
