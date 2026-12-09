import { ChevronRight, CircleAlert, FileUp, Folder, Plus, Trash2 } from 'lucide-react'
import { useId, useMemo, type MouseEvent, type ReactNode, type Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button, EmptyState, IconButton, MenuItem, Meter, MoreMenu, Spinner } from '@/ui'
import { useEntrance } from '@/ui/motion'
import {
  categoryTree,
  findCategory,
  formatCourseCategory,
  itemsBelow,
  parseCourseCategory,
  type CategoryNode,
  type IndexedCourse,
} from '@/vault'
import { nextLesson, pendingCount, useCoursesData, type CoursesData } from '@/features/courses/data'
import { coursesStrings } from '@/features/courses/strings'

const text = coursesStrings

export interface CoursesScreenProps {
  headingRef?: Ref<HTMLHeadingElement>
  courseHref: (dir: VaultPath) => string
  noteHref: (path: VaultPath) => string
  /** Opens a course; `beside` when asked with a modifier. */
  onOpenCourse: (dir: VaultPath, beside: boolean) => void
  /** Opens a lesson note; `beside` when asked with a modifier. */
  onOpenLesson: (path: VaultPath, beside: boolean) => void
  /** Asks for a pending lesson to be written ("Gerar esta aula"). */
  onGenerate: (dir: VaultPath, target: string) => void
  onNew: () => void
  onImport: () => void
  /** "Mover para a lixeira" on a course's row: asks to move its folder to the trash. */
  onTrash: (dir: VaultPath, opener: Element) => void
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

type Tree = ReturnType<typeof categoryTree<IndexedCourse>>

/** What the screen shows: every course (grouped when some has a category), or one category. */
type Shown =
  | { kind: 'all'; tree: Tree }
  | { kind: 'category'; names: string[]; node: CategoryNode<IndexedCourse> | null }
  | { kind: 'none'; courses: IndexedCourse[] }

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** Cursos: every course of the vault, with its progress and the lesson to go on with. */
export function CoursesScreen(props: CoursesScreenProps) {
  const { headingRef, onNew, onImport, category } = props
  const { data, refresh } = useCoursesData()
  const courses = data.status === 'ready' ? data.courses : null
  const names = useMemo(
    () => (category === undefined || category === '' ? null : parseCourseCategory(category)),
    [category],
  )
  const shown = useMemo((): Shown | null => {
    if (courses === null) return null
    const tree = categoryTree(courses, (course) => course.category)
    if (category === '') return { kind: 'none', courses: tree.uncategorized }
    if (names === null) return { kind: 'all', tree }
    return { kind: 'category', names, node: findCategory(tree.root, names) }
  }, [category, courses, names])

  const title =
    category === undefined
      ? text.title
      : category === ''
        ? text.category.none
        : ((shown?.kind === 'category' ? shown.node?.names.at(-1) : null) ??
          names?.at(-1) ??
          text.title)
  const count =
    shown === null
      ? null
      : shown.kind === 'all'
        ? (courses?.length ?? 0)
        : shown.kind === 'none'
          ? shown.courses.length
          : (shown.node?.total ?? 0)

  return (
    <div className="crs-list">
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
          {count === null || (category === undefined && count === 0) ? null : (
            <p className="crs-list-count">{text.count(count)}</p>
          )}
        </div>
        <div className="crs-list-actions">
          <Button variant="primary" icon={<Plus />} data-tour="courses-new" onClick={onNew}>
            {text.newCourse}
          </Button>
          <MoreMenu label={text.more} data-tour="courses-more">
            <MenuItem icon={<FileUp aria-hidden="true" />} onSelect={onImport}>
              {text.importPackage}
            </MenuItem>
          </MoreMenu>
        </div>
      </header>
      <div className="crs-list-body" data-tour="courses-list">
        {courses === null || shown === null ? (
          <DataState data={data} refresh={refresh} />
        ) : courses.length === 0 && category === undefined ? (
          <EmptyState
            action={
              <Button icon={<Plus />} onClick={onNew}>
                {text.newCourse}
              </Button>
            }
          >
            {text.empty}
          </EmptyState>
        ) : (
          <ShownCourses shown={shown} {...props} />
        )}
      </div>
    </div>
  )
}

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

/** The names of a course's category below `depth` ('Python' under Backend), for its row. */
function categoryBelow(course: IndexedCourse, depth: number): string | null {
  const rest = course.category?.slice(depth) ?? []
  return rest.length === 0 ? null : formatCourseCategory(rest)
}

function Rows({
  courses,
  depth,
  label,
  ...props
}: CoursesScreenProps & { courses: IndexedCourse[]; depth: number; label: string }) {
  const entering = useEntrance()
  return (
    <ul className="crs-rows" aria-label={label} data-stagger={entering ? '' : undefined}>
      {courses.map((course) => (
        <CourseRow
          key={course.path}
          course={course}
          place={categoryBelow(course, depth)}
          {...props}
        />
      ))}
    </ul>
  )
}

/** A group of courses under its category's name, the name a link to the category's page. */
function Group({
  heading,
  category,
  courses,
  depth,
  ...props
}: CoursesScreenProps & {
  heading: string
  category: string
  courses: IndexedCourse[]
  depth: number
}) {
  const id = useId()
  return (
    <section className="crs-cat" aria-labelledby={id}>
      <h2 id={id} className="crs-cat-title">
        {categoryLink(
          props,
          category,
          <>
            {heading}
            <span className="crs-cat-count">{text.category.count(courses.length)}</span>
          </>,
        )}
      </h2>
      <Rows courses={courses} depth={depth} label={heading} {...props} />
    </section>
  )
}

function ShownCourses({ shown, ...props }: CoursesScreenProps & { shown: Shown }) {
  if (shown.kind === 'none') {
    return shown.courses.length === 0 ? (
      <EmptyState>{text.category.empty}</EmptyState>
    ) : (
      <Rows courses={shown.courses} depth={0} label={text.category.none} {...props} />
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
                  props,
                  formatCourseCategory(child.names),
                  <>
                    <Folder aria-hidden="true" />
                    {child.names.at(-1)}
                    <span className="crs-cat-count">{text.category.count(child.total)}</span>
                  </>,
                  'crs-narrower-link',
                )}
              </li>
            ))}
          </ul>
        )}
        <Rows courses={itemsBelow(node)} depth={node.names.length} label={label} {...props} />
      </>
    )
  }
  const { root, uncategorized } = shown.tree
  // No course has a category: the plain list, as before categories existed.
  if (root.children.length === 0) {
    return <Rows courses={uncategorized} depth={0} label={text.title} {...props} />
  }
  return (
    <div className="crs-cats">
      {root.children.map((node) => (
        <Group
          key={node.key}
          heading={node.names.at(-1) ?? ''}
          category={formatCourseCategory(node.names)}
          courses={itemsBelow(node)}
          depth={1}
          {...props}
        />
      ))}
      {uncategorized.length === 0 ? null : (
        <Group
          heading={text.category.none}
          category=""
          courses={uncategorized}
          depth={0}
          {...props}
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

function CourseRow({
  course,
  courseHref,
  onOpenCourse,
  onOpenLesson,
  onGenerate,
  onTrash,
  place,
}: CoursesScreenProps & { course: IndexedCourse; place: string | null }) {
  const next = nextLesson(course)
  const pending = pendingCount(course)
  const facts = [
    place,
    course.level === undefined ? null : text.level(course.level),
    course.language === undefined ? null : (text.language[course.language] ?? course.language),
    pending === 0 ? null : text.pending(pending),
  ].filter((fact): fact is string => fact !== null)

  return (
    <li className="crs-row ui-lift">
      <a
        className="crs-row-main"
        href={courseHref(course.dir)}
        onClick={(event) => {
          event.preventDefault()
          onOpenCourse(course.dir, withModifier(event))
        }}
      >
        <span className="crs-row-title">
          {course.title}
          {course.issues.length > 0 ? (
            <CircleAlert className="crs-row-alert" aria-label={text.broken} />
          ) : null}
        </span>
        <span className="crs-row-facts">{facts.join(' · ')}</span>
      </a>
      <div className="crs-row-progress">
        <Meter
          label={text.progressLabel(course.title)}
          value={course.done}
          max={course.total}
          valueText={text.progress(course.done, course.total)}
        />
        <span className="crs-row-count">{text.progress(course.done, course.total)}</span>
      </div>
      <div className="crs-row-next">
        {course.total === 0 ? (
          <span className="crs-quiet">{text.noLessons}</span>
        ) : next === null ? (
          <span className="crs-quiet">{text.allDone}</span>
        ) : (
          <>
            <span className="crs-row-next-title">{text.next(next.title)}</span>
            {next.path === null ? (
              <Button
                size="sm"
                onClick={() => {
                  onGenerate(course.dir, next.target)
                }}
              >
                {text.generateNext}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                onClick={(event) => {
                  if (next.path !== null) onOpenLesson(next.path, withModifier(event))
                }}
              >
                {text.continue}
              </Button>
            )}
          </>
        )}
      </div>
      <IconButton
        className="crs-row-trash"
        label={text.trash.row(course.title)}
        icon={<Trash2 />}
        onClick={(event) => {
          onTrash(course.dir, event.currentTarget)
        }}
      />
    </li>
  )
}
