import type { TypedNote, TypedNotes } from '@/features/notes'
import type { VaultPath } from '@/platform/types'
import { pathKey, type IndexedCourse, type IndexedLesson, type VaultIndex } from '@/vault'

// What the app knows of typed notes (lessons, courses, problems, tracks) from the index: their
// frontmatter titles, for the notes' headers and tabs, and the courses, for the lesson bar's
// commands. Page code: the index answers from its worker, so no YAML is read here.

export interface CourseCatalog extends TypedNotes {
  /** The course and the place in its outline of the lesson note at `path`. */
  lessonAt(path: VaultPath): { course: IndexedCourse; lesson: IndexedLesson } | null
  /** Follows the index until the returned function is called; may be started again. */
  start(): () => void
}

/** How long to wait after a change of the index before reading it again (changes come in runs). */
const REFRESH_DELAY_MS = 120

export function createCourseCatalog(source: {
  index: () => VaultIndex | null
  subscribeIndex: (listener: () => void) => () => void
}): CourseCatalog {
  let notes = new Map<string, TypedNote>()
  let lessons = new Map<string, { course: IndexedCourse; lesson: IndexedLesson }>()
  let version = 0
  let generation = 0
  let index: VaultIndex | null = null
  let stopIndex: () => void = () => undefined
  let timer: ReturnType<typeof setTimeout> | null = null
  let running = false
  const listeners = new Set<() => void>()

  const read = async () => {
    const mine = ++generation
    const current = index
    if (current === null) return
    try {
      const [courses, problems, tracks] = await Promise.all([
        current.courses(),
        current.problems(),
        current.tracks(),
      ])
      if (mine !== generation || !running) return
      const nextNotes = new Map<string, TypedNote>()
      const nextLessons = new Map<string, { course: IndexedCourse; lesson: IndexedLesson }>()
      const keep = (path: VaultPath, note: TypedNote) => {
        const key = pathKey(path)
        const previous = notes.get(key)
        // The same object while nothing changed: the notes compare what they get.
        nextNotes.set(
          key,
          previous?.type === note.type && previous.title === note.title ? previous : note,
        )
      }
      for (const course of courses) {
        keep(course.path, { type: 'course', title: course.title })
        for (const lesson of course.lessons) {
          if (lesson.path === null) continue
          keep(lesson.path, { type: 'lesson', title: lesson.title })
          nextLessons.set(pathKey(lesson.path), { course, lesson })
        }
      }
      for (const problem of problems) keep(problem.path, { type: 'problem', title: problem.title })
      for (const track of tracks) keep(track.path, { type: 'track', title: track.title })
      notes = nextNotes
      lessons = nextLessons
      version++
      for (const listener of [...listeners]) listener()
    } catch {
      // The index failed or was replaced; the next index or change reads again.
    }
  }

  const schedule = () => {
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void read()
    }, REFRESH_DELAY_MS)
  }

  const attach = () => {
    const next = source.index()
    if (next === index) return
    stopIndex()
    index = next
    stopIndex = next === null ? () => undefined : next.subscribe(schedule)
    void read()
  }

  return {
    get: (path) => notes.get(pathKey(path)) ?? null,
    version: () => version,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    lessonAt: (path) => lessons.get(pathKey(path)) ?? null,
    start() {
      running = true
      const stopSource = source.subscribeIndex(attach)
      attach()
      return () => {
        running = false
        generation++
        if (timer !== null) clearTimeout(timer)
        timer = null
        stopSource()
        stopIndex()
        stopIndex = () => undefined
        index = null
      }
    },
  }
}
