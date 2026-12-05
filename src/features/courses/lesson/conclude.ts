import { useState } from 'react'
import { coursesStrings } from '@/features/courses/strings'
import type { CoursesServices } from '@/features/courses/services'
import type { IndexedCourse, IndexedLesson } from '@/vault'

/**
 * "Concluir aula": records the lesson as done in the event log (never in the lesson's file). The
 * screens follow the index when the log is read again; `concluded` says so at once.
 */
export function useConclude(
  course: IndexedCourse | null,
  lesson: IndexedLesson | null,
  services: CoursesServices,
): { conclude: (() => void) | null; busy: boolean; concluded: boolean } {
  const [busy, setBusy] = useState(false)
  // The lesson recorded here, until the index says it is done.
  const [recorded, setRecorded] = useState<string | null>(null)
  const concluded = lesson?.id !== undefined && recorded === lesson.id
  if (course === null || lesson === null || lesson.done || concluded) {
    return { conclude: null, busy, concluded }
  }
  const courseId = course.id
  const lessonId = lesson.id
  if (courseId === undefined || lessonId === undefined) return { conclude: null, busy, concluded }
  return {
    busy,
    concluded,
    conclude: () => {
      setBusy(true)
      services
        .recordLessonDone({ lesson: lessonId, course: courseId })
        .then(
          (result) => {
            if (result.status === 'failed') {
              services.announce(coursesStrings.activity.notRecorded, 'negative')
              return
            }
            setRecorded(lessonId)
            if (result.status === 'queued') services.announce(coursesStrings.activity.queued)
            else services.announce(coursesStrings.lesson.concluded, 'positive')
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
