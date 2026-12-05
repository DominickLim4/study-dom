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
import {
  createSharedImageUrls,
  imageUrl,
  revokeImageUrl,
  type ImageUrls,
  type SharedImageUrls,
} from './image-urls'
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
  /** `module`: the heading the screen shows at `index`; refused ('not-found') once it moved. */
  renameModule(
    module: { index: number; module?: string; name: string },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult>
  moveModule(
    move: { from: number; module?: string; to: number },
    options?: CourseEditOptions,
  ): Promise<CourseEditResult>
  removeModule(
    module: { index: number; module?: string },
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

/** An image of a course ready for an <img>: a URL of its checked bytes (see imageUrl), or its problem. */
export type CourseImage =
  | { status: 'loading' }
  | { status: 'ready'; url: string; type: string }
  | { status: 'problem'; problem: CourseImageReadProblem }
  | { status: 'error' }

/**
 * The image at vault path `path` (in a course's assets/ folder), read with every check of
 * readCourseImage and handed over as a URL for an <img> element (see imageUrl), never as markup: an SVG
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
        url = imageUrl(read.file.bytes, read.file.type)
        setImage({ key, value: { status: 'ready', url, type: read.file.type } })
      },
      () => {
        if (current) setImage({ key, value: { status: 'error' } })
      },
    )
    return () => {
      current = false
      if (url !== null) revokeImageUrl(url)
    }
  }, [vault, path, key])

  if (path === null) return { status: 'loading' }
  return image?.key === key ? image.value : { status: 'loading' }
}

/**
 * URLs for the images of a course's lessons, shown by the lesson editor: each read with
 * every check of readCourseImage (as useCourseImage reads them), so an image that is not allowed
 * is never drawn. Shared between views and revoked once none shows them; a refused image rejects
 * with its problem.
 */
export function createCourseImageLoader(session: Pick<Session, 'vaultFs'>): SharedImageUrls {
  return createSharedImageUrls(async (path) => {
    const fs = session.vaultFs()
    if (fs === null) throw new Error('no open vault')
    const read = await readCourseImage(fs, path)
    if ('problem' in read) throw new Error(read.problem.code)
    return { bytes: read.file.bytes, type: read.file.type }
  })
}

/** createCourseImageLoader for the open vault, let go of when the view leaves. */
export function useCourseImageLoader(): ImageUrls {
  const session = useSession()
  const images = useMemo(() => createCourseImageLoader(session), [session])
  useEffect(
    () => () => {
      images.dispose()
    },
    [images],
  )
  return images
}
