import { isVaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { COURSES_DIR, COURSE_ASSETS_DIR, COURSE_FILE, isCoursePath } from './course-format'
import { deckMediaType, hasDeckMediaSignature, type DeckMediaType } from './deck-format'
import { attachmentFileName, createWithUniqueName, isLinkableName, splitExtension } from './names'
import { PACKAGE_LIMITS } from './package-format'
import { basename, dirname, joinPath, normalizePath, pathKey } from './paths'

// The images of a course's lessons: files in the course's own assets/ folder, so the course stays
// whole in one folder (and in a content package). The same rules as a flashcard pack's media:
// PNG, JPEG, WebP, GIF and SVG, checked by extension and by their first bytes; an SVG is only ever
// shown with an <img> element, where its scripts and outside loads do not run. A lesson shows an
// image with an embed relative to itself, `![[./assets/name.png]]`: the note editor draws it, the
// codec keeps it as written, it resolves in the lesson's own course even when another course has
// an image of the same name, and renaming the image rewrites it. Pure, no YAML library.

/**
 * Sizes of a course's images, kept within what a content package carries (PACKAGE_LIMITS), so
 * every image stored here can travel in a package: one image, and all of a course's together.
 */
export const COURSE_MEDIA_LIMITS = {
  maxImageBytes: PACKAGE_LIMITS.maxImageBytes,
  maxCourseMediaBytes: PACKAGE_LIMITS.maxTotalBytes,
} as const

/**
 * Why an image was not stored. place: `dir` is not a course folder with a course.md; type: the
 * extension is not an allowed image; content: the bytes are not that image (or none); too-large:
 * above COURSE_MEDIA_LIMITS.maxImageBytes; course-full: the course's images would pass
 * COURSE_MEDIA_LIMITS.maxCourseMediaBytes.
 */
export type CourseImageRefusal = 'place' | 'type' | 'content' | 'too-large' | 'course-full'

export type StoredCourseImage =
  | {
      kind: 'saved'
      path: VaultPath
      /** The link target, relative to the lesson: './assets/name.png'. */
      ref: string
      /** The text to put in the lesson: '![[./assets/name.png]]'. */
      embed: string
    }
  | { kind: 'refused'; reason: CourseImageRefusal }

/** 'courses/<folder>' when `dir` is a course folder's path (not checked against the vault). */
function courseFolder(dir: string): VaultPath | null {
  try {
    const folder = normalizePath(dir)
    return isCoursePath(joinPath(folder, COURSE_FILE)) ? folder : null
  } catch {
    return null
  }
}

/** The link from a note in `fromDir` to `path`: './a/b.png', '../a/b.png'. */
function relativeTarget(fromDir: VaultPath, path: VaultPath): string {
  const from = fromDir === '' ? [] : fromDir.split('/')
  const to = path.split('/')
  let common = 0
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++
  const rest = to.slice(common).join('/')
  const up = from.length - common
  return up === 0 ? `./${rest}` : `${'../'.repeat(up)}${rest}`
}

async function folderBytes(fs: VaultFS, dir: VaultPath): Promise<number> {
  try {
    return (await fs.list(dir, { recursive: true }))
      .filter((entry) => entry.kind === 'file')
      .reduce((sum, entry) => sum + entry.size, 0)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return 0
    throw error
  }
}

/**
 * Stores an image in the assets/ folder of the course in `dir` ('courses/<folder>') under a
 * usable, linkable, unique name made from `fileName` (whatever path it holds, only its last
 * part's letters are kept), and gives the embed to put in the lesson at `from` (by default a
 * lesson in the course folder). Never writes over a file. See CourseImageRefusal.
 */
export async function storeCourseImage(
  fs: VaultFS,
  dir: VaultPath,
  bytes: Uint8Array,
  fileName: string,
  from?: VaultPath,
): Promise<StoredCourseImage> {
  const folder = courseFolder(dir)
  if (folder === null || (await fs.stat(joinPath(folder, COURSE_FILE))) === null) {
    return { kind: 'refused', reason: 'place' }
  }
  if (deckMediaType(fileName) === null) return { kind: 'refused', reason: 'type' }
  if (bytes.length > COURSE_MEDIA_LIMITS.maxImageBytes) {
    return { kind: 'refused', reason: 'too-large' }
  }
  if (bytes.length === 0 || !hasDeckMediaSignature(fileName, bytes)) {
    return { kind: 'refused', reason: 'content' }
  }
  const assets = joinPath(folder, COURSE_ASSETS_DIR)
  if ((await folderBytes(fs, assets)) + bytes.length > COURSE_MEDIA_LIMITS.maxCourseMediaBytes) {
    return { kind: 'refused', reason: 'course-full' }
  }
  const name = attachmentFileName(fileName.replace(/^.*[/\\]/u, ''))
  const path = await createWithUniqueName(fs, assets, splitExtension(name), async (candidate) => {
    // The name is made of one cleaned part; the check stays in case that ever changes.
    if (dirname(candidate) !== assets || !isLinkableName(basename(candidate))) {
      throw new TypeError(`not a name in the assets folder: ${candidate}`)
    }
    await fs.write(candidate, bytes, { ifUnchanged: null })
    return candidate
  })
  const lessonDir = from === undefined ? folder : dirname(normalizePath(from))
  const ref = relativeTarget(lessonDir, path)
  return { kind: 'saved', path, ref, embed: `![[${ref}]]` }
}

/**
 * Why an image of a course cannot be shown. path: not a file in a course's assets/ folder (or not
 * a valid path); type: not an allowed image type; missing: no such file; too-large: above
 * COURSE_MEDIA_LIMITS.maxImageBytes; content: its first bytes are not those of its type.
 */
export interface CourseImageReadProblem {
  code: 'path' | 'type' | 'missing' | 'too-large' | 'content'
  message: string
}

/** True for 'courses/<folder>/assets/…/<name>', compared as the vault compares names. */
export function isCourseImagePath(path: VaultPath): boolean {
  const parts = path.split('/')
  return (
    parts.length >= 4 &&
    pathKey(parts[0] ?? '') === COURSES_DIR &&
    pathKey(parts[2] ?? '') === COURSE_ASSETS_DIR
  )
}

const problem = (code: CourseImageReadProblem['code'], message: string) => ({
  problem: { code, message },
})

/**
 * Reads an image of a course's assets/ folder at vault path `path` for an <img> element, with
 * every check: the place, the type, the size (from the stat before reading, and again after) and
 * the first bytes. Anything wrong is a problem, never an exception; storage failures other than a
 * missing file are thrown.
 */
export async function readCourseImage(
  fs: VaultFS,
  path: string,
): Promise<
  | { file: { path: VaultPath; bytes: Uint8Array; type: DeckMediaType } }
  | { problem: CourseImageReadProblem }
> {
  let normalized: VaultPath
  try {
    normalized = normalizePath(path)
  } catch {
    return problem('path', 'not a valid path')
  }
  if (!isCourseImagePath(normalized)) {
    return problem('path', `not in a course's ${COURSE_ASSETS_DIR}/ folder`)
  }
  const type = deckMediaType(normalized)
  if (type === null) return problem('type', 'only PNG, JPEG, WebP, GIF and SVG images are shown')
  const tooLarge = problem(
    'too-large',
    `larger than ${String(COURSE_MEDIA_LIMITS.maxImageBytes / (1024 * 1024))} MB`,
  )
  const missing = problem('missing', 'no image at this path')
  const stat = await fs.stat(normalized)
  if (stat === null) return missing
  if (stat.size > COURSE_MEDIA_LIMITS.maxImageBytes) return tooLarge
  let bytes: Uint8Array
  try {
    ;({ bytes } = await fs.readBytes(normalized))
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return missing
    throw error
  }
  if (bytes.length > COURSE_MEDIA_LIMITS.maxImageBytes) return tooLarge
  if (!hasDeckMediaSignature(normalized, bytes)) {
    return problem('content', 'the file is not the image its name says')
  }
  return { file: { path: normalized, bytes, type } }
}

/** An image a lesson embeds that will not show, or will not travel with its course. */
export interface CourseMediaProblem {
  /** The embed's target as written. */
  target: string
  /** The file it resolves to, or null. */
  path: VaultPath | null
  /**
   * missing: it resolves to no file; type: not an allowed image type; outside: the file is not in
   * the course's assets/ folder (it shows, but a package of the course would not carry it);
   * too-large: above COURSE_MEDIA_LIMITS.maxImageBytes.
   */
  code: 'missing' | 'type' | 'outside' | 'too-large'
  message: string
}

const IMAGE_LIKE = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|tiff?|ico|heic)$/iu

/**
 * The problem of an embed `target` in a lesson of the course in `dir`, given the file it resolves
 * to (and its size), or null when there is none or the embed is not an image (a note, a drawing).
 * The image's first bytes are checked only when it is read (readCourseImage).
 */
export function courseImageProblem(
  dir: VaultPath,
  target: string,
  resolved: { path: VaultPath; size: number } | null,
): CourseMediaProblem | null {
  const name = resolved?.path ?? target
  if (!IMAGE_LIKE.test(name)) return null
  const base = { target, path: resolved?.path ?? null }
  if (resolved === null) return { ...base, code: 'missing', message: 'no image at this link' }
  if (deckMediaType(resolved.path) === null) {
    return { ...base, code: 'type', message: 'only PNG, JPEG, WebP, GIF and SVG images are shown' }
  }
  const assets = `${pathKey(joinPath(dir, COURSE_ASSETS_DIR))}/`
  if (!pathKey(resolved.path).startsWith(assets)) {
    return { ...base, code: 'outside', message: `not in the course's ${COURSE_ASSETS_DIR}/ folder` }
  }
  if (resolved.size > COURSE_MEDIA_LIMITS.maxImageBytes) {
    return {
      ...base,
      code: 'too-large',
      message: `larger than ${String(COURSE_MEDIA_LIMITS.maxImageBytes / (1024 * 1024))} MB`,
    }
  }
  return null
}
