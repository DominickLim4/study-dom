import { CircleAlert, FileUp, Plus } from 'lucide-react'
import type { MouseEvent, Ref } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button, EmptyState, Meter, Spinner } from '@/ui'
import type { IndexedCourse } from '@/vault'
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
}

function withModifier(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey
}

/** Cursos: every course of the vault, with its progress and the lesson to go on with. */
export function CoursesScreen(props: CoursesScreenProps) {
  const { headingRef, onNew, onImport } = props
  const { data, refresh } = useCoursesData()
  const courses = data.status === 'ready' ? data.courses : null

  return (
    <div className="crs-list">
      <header className="crs-list-head">
        <div className="crs-list-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            {text.title}
          </h1>
          {courses === null || courses.length === 0 ? null : (
            <p className="crs-list-count">{text.count(courses.length)}</p>
          )}
        </div>
        <div className="crs-list-actions">
          <Button icon={<FileUp />} onClick={onImport}>
            {text.importPackage}
          </Button>
          <Button variant="primary" icon={<Plus />} onClick={onNew}>
            {text.newCourse}
          </Button>
        </div>
      </header>
      <div className="crs-list-body">
        {courses === null ? (
          <DataState data={data} refresh={refresh} />
        ) : courses.length === 0 ? (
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
          <ul className="crs-rows" aria-label={text.title}>
            {courses.map((course) => (
              <CourseRow key={course.path} course={course} {...props} />
            ))}
          </ul>
        )}
      </div>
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
}: CoursesScreenProps & { course: IndexedCourse }) {
  const next = nextLesson(course)
  const pending = pendingCount(course)
  const facts = [
    course.level === undefined ? null : text.level(course.level),
    course.language === undefined ? null : (text.language[course.language] ?? course.language),
    pending === 0 ? null : text.pending(pending),
  ].filter((fact): fact is string => fact !== null)

  return (
    <li className="crs-row">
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
    </li>
  )
}
