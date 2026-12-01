import { useCallback, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import {
  pathKey,
  type IndexStatus,
  type IndexedCourse,
  type IndexedLesson,
  type VaultIndex,
} from '@/vault'
import { useIndexData } from '@/session'

export type CoursesData =
  | { status: 'loading' }
  /** The first reading of the vault is under way; courses come when it ends. */
  | { status: 'building'; indexed: number; total: number }
  | { status: 'error' }
  | { status: 'ready'; courses: IndexedCourse[] }

const readStatus = (index: VaultIndex): Promise<IndexStatus> => index.status()

/** Every course of the vault from the index, read again on every change it reports. */
export function useCoursesData(): { data: CoursesData; refresh: () => void } {
  const [version, setVersion] = useState(0)
  // A new reader for each `version`: useIndexData reads the index again when its reader changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const read = useMemo(() => (index: VaultIndex) => index.courses(), [version])
  const courses = useIndexData(read)
  const status = useIndexData(readStatus)
  const refresh = useCallback(() => {
    setVersion((value) => value + 1)
  }, [])

  let data: CoursesData
  if (courses.status === 'ready') data = { status: 'ready', courses: courses.value }
  else if (courses.status === 'error' || status.status === 'error') data = { status: 'error' }
  else if (status.status === 'ready' && status.value.phase === 'error') data = { status: 'error' }
  else if (status.status === 'ready' && status.value.phase === 'scanning') {
    data = { status: 'building', indexed: status.value.indexed, total: status.value.total }
  } else data = { status: 'loading' }
  return { data, refresh }
}

/** The course whose folder is `dir`, compared as the vault compares names. */
export function courseAt(courses: readonly IndexedCourse[], dir: VaultPath): IndexedCourse | null {
  const key = pathKey(dir)
  return courses.find((course) => pathKey(course.dir) === key) ?? null
}

/** The course and the place in its outline of the lesson note at `path`. */
export function lessonAt(
  courses: readonly IndexedCourse[],
  path: VaultPath,
): { course: IndexedCourse; lesson: IndexedLesson; index: number } | null {
  const key = pathKey(path)
  for (const course of courses) {
    const index = course.lessons.findIndex(
      (lesson) => lesson.path !== null && pathKey(lesson.path) === key,
    )
    const lesson = course.lessons[index]
    if (lesson !== undefined) return { course, lesson, index }
  }
  return null
}

/** Lessons of the outline that are not written yet. */
export function pendingCount(course: IndexedCourse): number {
  return course.lessons.filter((lesson) => lesson.path === null).length
}

/** The lesson `next` points at. */
export function nextLesson(course: IndexedCourse): IndexedLesson | null {
  if (course.next === null) return null
  const { target } = course.next
  return course.lessons.find((lesson) => lesson.target === target) ?? null
}
