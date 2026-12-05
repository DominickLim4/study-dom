import { useEffect, useMemo, useState } from 'react'
import type { VaultPath } from '@/platform/types'
import {
  COURSE_FILE,
  addCourseLesson,
  addCourseModule,
  joinPath,
  linkCourseLesson,
  moveCourseLesson,
  moveCourseModule,
  readCourseImage,
  removeCourseLesson,
  removeCourseModule,
  renameCourseLesson,
  renameCourseModule,
  storeCourseImage,
  undoRemoveCourseLesson,
  updateCourseInfo,
  writeCourseLessonFile,
  type AddLessonResult,
  type CourseEditOptions,
  type CourseEditFailure,
  type CourseEditResult,
  type CourseImageReadProblem,
  type CourseInfoChange,
  type NewCourseLesson,
  type RemovedLesson,
  type RemovedLessonFile,
  type StoredCourseImage,
} from '@/vault'
import { useOpenVault, useSession } from './react'
import type { Session } from './session'

// Editing a course's structure and its lesson images from the course screen, bound to the open
// vault. Every operation first saves what an open editor holds for the files it writes (course.md,
// and the lesson a rename or a removal touches) and stops ('unsaved') when that text could not be
// saved, so an edit never races a buffer. Imported as '@/session/course-edit' from the course
// screen, which is loaded on demand.

export interface CourseEditor {
  addLesson(lesson: NewCourseLesson, options?: CourseEditOptions): Promise<AddLessonResult>
  /** Links a lesson file of the course folder that addLesson created but could not link. */
  linkLesson(
    lesson: NewCourseLesson & { path: VaultPath },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult<{ target: string }>>
  /** `path`: the lesson's file as the screen knows it, so an open editor saves it first. */
  renameLesson(
    change: { target: string; title: string; path?: VaultPath | null },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult<{ lesson: VaultPath | null }>>
  moveLesson(
    move: { target: string; module: number; position: number },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult>
  removeLesson(
    remove: { target: string; path?: VaultPath | null },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult<{ undo: RemovedLesson; file: RemovedLessonFile }>>
  undoRemoveLesson(undo: RemovedLesson): Promise<CourseEditResult<{ path: VaultPath | null }>>
  addModule(
    module: { name: string; position: number },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult>
  renameModule(
    module: { index: number; name: string },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult>
  moveModule(
    move: { from: number; to: number },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult>
  removeModule(
    module: { index: number },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult<{ into: number; lessons: number }>>
  updateInfo(change: CourseInfoChange, options?: CourseEditOptions): Promise<CourseEditResult>
  /** Writes the file of a pending lesson (see writeCourseLessonFile); the outline stays. */
  writeLessonFile(lesson: {
    target: string
    title: string
  }): Promise<{ kind: 'saved'; path: VaultPath } | CourseEditFailure>
  /** Stores an image for the lesson at `from` (see storeCourseImage); nothing to save first. */
  storeImage(bytes: Uint8Array, fileName: string, from?: VaultPath): Promise<StoredCourseImage>
}

const unsaved = { kind: 'refused', reason: 'unsaved' } as const

/** The course editor of the course in `dir` ('courses/<folder>') over `session`'s open vault. */
export function createCourseEditor(
  session: Pick<Session, 'vaultFs' | 'flushPending'>,
  dir: VaultPath,
): CourseEditor {
  const coursePath = joinPath(dir, COURSE_FILE)
  const fs = () => {
    const open = session.vaultFs()
    if (open === null) throw new Error('the course editor needs an open vault')
    return open
  }
  /** Saves open editors of course.md and `lesson`; false when some text could not be saved. */
  const saved = async (lesson?: VaultPath | null): Promise<boolean> => {
    const course = await session.flushPending(coursePath)
    const own = lesson === undefined || lesson === null ? true : await session.flushPending(lesson)
    return course && own
  }
  return {
    async addLesson(lesson, options) {
      return (await saved()) ? addCourseLesson(fs(), dir, lesson, options) : unsaved
    },
    async linkLesson(lesson, options) {
      return (await saved()) ? linkCourseLesson(fs(), dir, lesson, options) : unsaved
    },
    async renameLesson({ path, ...change }, options) {
      return (await saved(path)) ? renameCourseLesson(fs(), dir, change, options) : unsaved
    },
    async moveLesson(move, options) {
      return (await saved()) ? moveCourseLesson(fs(), dir, move, options) : unsaved
    },
    async removeLesson({ path, ...remove }, options) {
      return (await saved(path)) ? removeCourseLesson(fs(), dir, remove, options) : unsaved
    },
    async undoRemoveLesson(undo) {
      return (await saved()) ? undoRemoveCourseLesson(fs(), undo) : unsaved
    },
    async addModule(module, options) {
      return (await saved()) ? addCourseModule(fs(), dir, module, options) : unsaved
    },
    async renameModule(module, options) {
      return (await saved()) ? renameCourseModule(fs(), dir, module, options) : unsaved
    },
    async moveModule(move, options) {
      return (await saved()) ? moveCourseModule(fs(), dir, move, options) : unsaved
    },
    async removeModule(module, options) {
      return (await saved()) ? removeCourseModule(fs(), dir, module, options) : unsaved
    },
    async updateInfo(change, options) {
      return (await saved()) ? updateCourseInfo(fs(), dir, change, options) : unsaved
    },
    writeLessonFile(lesson) {
      return writeCourseLessonFile(fs(), dir, lesson)
    },
    storeImage(bytes, fileName, from) {
      return storeCourseImage(fs(), dir, bytes, fileName, from)
    },
  }
}

/** The course editor of the course in `dir`, for the open vault. */
export function useCourseEditor(dir: VaultPath): CourseEditor {
  const session = useSession()
  return useMemo(() => createCourseEditor(session, dir), [session, dir])
}

/** An image of a course ready for an <img>: an object URL of its checked bytes, or its problem. */
export type CourseImage =
  | { status: 'loading' }
  | { status: 'ready'; url: string; type: string }
  | { status: 'problem'; problem: CourseImageReadProblem }
  | { status: 'error' }

/**
 * The image at vault path `path` (in a course's assets/ folder), read with every check of
 * readCourseImage and handed over as an object URL for an <img> element, never as markup: an SVG
 * shown this way runs no script. The URL is revoked when the image changes or the screen leaves.
 * `version` reads the file again when it changes.
 */
export function useCourseImage(path: VaultPath | null, version?: unknown): CourseImage {
  const vault = useOpenVault()
  const [image, setImage] = useState<{ key: string; value: CourseImage } | null>(null)
  const key = `${path ?? ''}\n${String(version)}`

  useEffect(() => {
    if (path === null) return
    let current = true
    let url: string | null = null
    readCourseImage(vault.fs, path).then(
      (read) => {
        if (!current) return
        if ('problem' in read) {
          setImage({ key, value: { status: 'problem', problem: read.problem } })
          return
        }
        // A copy into a fresh buffer: Blob wants an ArrayBuffer, not a view of a shared one.
        const bytes = new Uint8Array(read.file.bytes)
        url = URL.createObjectURL(new Blob([bytes], { type: read.file.type }))
        setImage({ key, value: { status: 'ready', url, type: read.file.type } })
      },
      () => {
        if (current) setImage({ key, value: { status: 'error' } })
      },
    )
    return () => {
      current = false
      if (url !== null) URL.revokeObjectURL(url)
    }
  }, [vault, path, key])

  if (path === null) return { status: 'loading' }
  return image?.key === key ? image.value : { status: 'loading' }
}

/**
 * Object URLs for the images of a course's lessons, shown by the lesson editor: each read with
 * every check of readCourseImage (as useCourseImage reads them), so an image that is not allowed
 * is never drawn. Shared between views and revoked once none shows them; a refused image rejects
 * with its problem.
 */
export function createCourseImageLoader(session: Pick<Session, 'vaultFs'>): {
  acquire(path: VaultPath): Promise<string>
  release(path: VaultPath): void
  dispose(): void
} {
  const entries = new Map<VaultPath, { count: number; url: Promise<string> }>()
  const revoke = (url: Promise<string>) => {
    url.then(
      (value) => {
        URL.revokeObjectURL(value)
      },
      () => undefined,
    )
  }
  return {
    acquire(path) {
      let entry = entries.get(path)
      if (entry === undefined) {
        const fs = session.vaultFs()
        const url =
          fs === null
            ? Promise.reject(new Error('no open vault'))
            : readCourseImage(fs, path).then((read) => {
                if ('problem' in read) throw new Error(read.problem.code)
                const bytes = new Uint8Array(read.file.bytes)
                return URL.createObjectURL(new Blob([bytes], { type: read.file.type }))
              })
        entry = { count: 0, url }
        entries.set(path, entry)
        // A file that could not be read is tried again by the next view that asks.
        url.catch(() => {
          if (entries.get(path)?.url === url) entries.delete(path)
        })
      }
      entry.count++
      return entry.url
    },
    release(path) {
      const entry = entries.get(path)
      if (entry === undefined) return
      entry.count--
      if (entry.count > 0) return
      entries.delete(path)
      revoke(entry.url)
    },
    dispose() {
      for (const entry of entries.values()) revoke(entry.url)
      entries.clear()
    },
  }
}
