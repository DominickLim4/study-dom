import { ArrowLeft, ArrowRight, Check, CircleCheck } from 'lucide-react'
import { useState } from 'react'
import type { VaultPath } from '@/platform/types'
import { Button } from '@/ui'
import { lessonAt, useCoursesData } from '@/features/courses/data'
import { coursesStrings } from '@/features/courses/strings'
import type { CoursesServices } from '@/features/courses/services'
import type { IndexedCourse, IndexedLesson } from '@/vault'

const text = coursesStrings.lesson

export interface LessonBarProps {
  path: VaultPath
  /** Above the text (the course, the place, previous and next) or after it (conclude, next). */
  placement: 'top' | 'end'
  open: (path: VaultPath, options?: { beside?: boolean }) => void
  services: CoursesServices
}

/** Records the lesson as done; the bar follows the index when the log is read again. */
function useConclude(
  course: IndexedCourse | null,
  lesson: IndexedLesson | null,
  services: CoursesServices,
): { conclude: (() => void) | null; busy: boolean } {
  const [busy, setBusy] = useState(false)
  if (course === null || lesson === null || lesson.done) return { conclude: null, busy }
  const courseId = course.id
  const lessonId = lesson.id
  if (courseId === undefined || lessonId === undefined) return { conclude: null, busy }
  return {
    busy,
    conclude: () => {
      setBusy(true)
      services
        .recordLessonDone({ lesson: lessonId, course: courseId })
        .then(
          (result) => {
            if (result.status === 'failed') {
              services.announce(coursesStrings.activity.notRecorded, 'negative')
            } else if (result.status === 'queued') {
              services.announce(coursesStrings.activity.queued)
            } else services.announce(coursesStrings.lesson.concluded, 'positive')
          },
          () => {
            services.announce(coursesStrings.activity.notRecorded, 'negative')
          },
        )
        .finally(() => {
          setBusy(false)
        })
    },
  }
}

/**
 * The bar shown with a lesson: its course (a link back), its place in the outline, the lessons
 * before and after it, and "Concluir aula". Above the text it is a compact line; after the text
 * it offers to conclude and go on.
 */
export function LessonBar({ path, placement, open, services }: LessonBarProps) {
  const { data } = useCoursesData()
  const found = data.status === 'ready' ? lessonAt(data.courses, path) : null
  const { conclude, busy } = useConclude(found?.course ?? null, found?.lesson ?? null, services)
  if (found === null) return null
  const { course, lesson, index } = found
  const previous = course.lessons[index - 1] ?? null
  const next = course.lessons[index + 1] ?? null
  const missingIds = !lesson.done && (lesson.id === undefined || course.id === undefined)

  const go =
    (target: IndexedLesson | null) =>
    (event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
      if (target === null) return
      if (target.path === null) {
        services.openCourse(course.dir)
        return
      }
      open(target.path, { beside: event.metaKey || event.ctrlKey || event.shiftKey })
    }

  const concludeButton = lesson.done ? (
    <span className="crs-lesson-done" role="status">
      <CircleCheck aria-hidden="true" />
      {text.concluded}
    </span>
  ) : (
    <Button
      size="sm"
      variant={placement === 'end' ? 'primary' : 'secondary'}
      icon={<Check />}
      busy={busy}
      disabled={conclude === null}
      title={missingIds ? text.noIds : undefined}
      onClick={() => {
        conclude?.()
      }}
    >
      {text.conclude}
    </Button>
  )

  if (placement === 'end') {
    return (
      <nav className="crs-lesson-end" aria-label={text.barLabel}>
        {lesson.done ? null : <p className="crs-quiet">{text.endHint}</p>}
        <div className="crs-lesson-end-actions">
          {concludeButton}
          {next === null ? null : (
            <Button size="sm" variant="ghost" icon={<ArrowRight />} onClick={go(next)}>
              {next.path === null ? text.nextPending : `${text.next}: ${next.title}`}
            </Button>
          )}
        </div>
        {missingIds ? <p className="crs-quiet">{text.noIds}</p> : null}
      </nav>
    )
  }

  return (
    <nav className="crs-lesson-bar" aria-label={text.barLabel}>
      <a
        className="crs-lesson-course"
        href={services.courseHref(course.dir)}
        onClick={(event) => {
          event.preventDefault()
          services.openCourse(course.dir, event.metaKey || event.ctrlKey || event.shiftKey)
        }}
      >
        {course.title}
      </a>
      <span className="crs-lesson-place">{text.place(index + 1, course.lessons.length)}</span>
      <span className="crs-lesson-bar-spacer" />
      <div className="crs-lesson-steps">
        <button
          type="button"
          className="crs-step"
          aria-label={previous === null ? text.previous : `${text.previous}: ${previous.title}`}
          title={previous?.title}
          disabled={previous === null}
          onClick={go(previous)}
        >
          <ArrowLeft aria-hidden="true" />
        </button>
        <button
          type="button"
          className="crs-step"
          aria-label={
            next === null
              ? text.next
              : `${next.path === null ? text.nextPending : text.next}: ${next.title}`
          }
          title={next?.title}
          disabled={next === null}
          onClick={go(next)}
        >
          <ArrowRight aria-hidden="true" />
        </button>
      </div>
      {concludeButton}
    </nav>
  )
}
