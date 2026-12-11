import type { TypedNote, TypedNotes } from '@/features/notes'
import type { VaultFS, VaultPath } from '@/platform/types'
import {
  frontmatterKeyValue,
  pathKey,
  trackIndexChanges,
  type IndexedCourse,
  type IndexedLesson,
  type VaultIndex,
} from '@/vault'

// What the app knows of typed notes (lessons, courses, problems, tracks) from the index: their
// frontmatter titles, for the notes' headers and tabs, and the courses, for the lesson bar's
// commands. Page code: the index answers from its worker, so no YAML is read here.

export interface CourseCatalog extends TypedNotes {
  /** The course and the place in its outline of the lesson note at `path`. */
  lessonAt(path: VaultPath): { course: IndexedCourse; lesson: IndexedLesson } | null
  /** The course in folder `dir` and its lesson with the outline target `target`. */
  lessonIn(dir: VaultPath, target: string): { course: IndexedCourse; lesson: IndexedLesson } | null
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
  let courses = new Map<string, IndexedCourse>()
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
      const [allCourses, problems, tracks] = await Promise.all([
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
      const nextCourses = new Map<string, IndexedCourse>()
      for (const course of allCourses) {
        nextCourses.set(pathKey(course.dir), course)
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
      courses = nextCourses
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
    // The progress of a scan changes nothing listed here: only changes, and the end of a scan.
    const changes = trackIndexChanges()
    stopIndex =
      next === null
        ? () => undefined
        : next.subscribe((event) => {
            if (changes(event)) schedule()
          })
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
    lessonIn(dir, target) {
      const course = courses.get(pathKey(dir))
      const key = target.normalize('NFC').toLowerCase()
      const lesson = course?.lessons.find(
        (candidate) => candidate.target.normalize('NFC').toLowerCase() === key,
      )
      return course === undefined || lesson === undefined ? null : { course, lesson }
    },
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

/** The blog's folder and settings note, written out: the blog's modules stay out of the first load. */
const BLOG_PREFIX = 'blog/'
const BLOG_SETTINGS = pathKey('blog/blog.md')

/**
 * The titles of the blog's posts (notes in blog/ with `type: post`), for the notes' headers and
 * tabs and for the post bar: read from the files themselves, line by line (no YAML library in the
 * first load), again whenever the index reports a change under blog/.
 */
export function createPostCatalog(source: {
  fs: () => VaultFS
  index: () => VaultIndex | null
  subscribeIndex: (listener: () => void) => () => void
}): TypedNotes & { start(): () => void } {
  let notes = new Map<string, TypedNote>()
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
      const tree = await current.tree()
      const fs = source.fs()
      const posts = tree.filter(
        (entry) =>
          entry.kind === 'file' &&
          pathKey(entry.path).startsWith(BLOG_PREFIX) &&
          pathKey(entry.path).endsWith('.md') &&
          pathKey(entry.path) !== BLOG_SETTINGS,
      )
      const next = new Map<string, TypedNote>()
      await Promise.all(
        posts.map(async (entry) => {
          const text = await fs.readText(entry.path).then(
            (read) => read.text,
            () => null,
          )
          if (text === null || frontmatterKeyValue(text, 'type') !== 'post') return
          const written = frontmatterKeyValue(text, 'title')?.trim() ?? ''
          const title =
            written === ''
              ? entry.path.slice(entry.path.lastIndexOf('/') + 1).replace(/\.md$/iu, '')
              : written
          const key = pathKey(entry.path)
          const previous = notes.get(key)
          next.set(key, previous?.title === title ? previous : { type: 'post', title })
        }),
      )
      if (mine !== generation || !running) return
      notes = next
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
    stopIndex =
      next === null
        ? () => undefined
        : next.subscribe((event) => {
            if (
              event.changed.some((path) => path === '' || pathKey(path).startsWith(BLOG_PREFIX))
            ) {
              schedule()
            }
          })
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

/** Sources of typed notes as one: each answers before the ones after it. */
export function combineTypedNotes(sources: readonly TypedNotes[]): TypedNotes {
  // A count of its own that goes up when any source's version differs from the last one read:
  // the same between changes (as useSyncExternalStore needs), with any number of sources.
  let seen: readonly number[] = []
  let version = 0
  return {
    get(path) {
      for (const source of sources) {
        const note = source.get(path)
        if (note !== null) return note
      }
      return null
    },
    version() {
      const now = sources.map((source) => source.version())
      if (now.some((each, at) => each !== seen[at])) {
        seen = now
        version++
      }
      return version
    },
    subscribe(listener) {
      const stops = sources.map((source) => source.subscribe(listener))
      return () => {
        for (const stop of stops) stop()
      }
    },
  }
}
