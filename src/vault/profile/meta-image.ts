import { isVaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { deckMediaType, hasDeckMediaSignature, type DeckMediaType } from '@/vault/deck-format'
import { splitExtension } from '@/vault/names'
import { joinPath, pathKey } from '@/vault/paths'
import { META_DIR } from '@/vault/vault'
import { ProfileInputError } from './errors'

// An image of the profile stored as `.studydom/<stem>.<ext>` (the avatar, the banner). Images are
// untrusted input, by the flashcard image rules: PNG, JPEG, WebP, GIF or SVG, told by the extension
// and confirmed by the file's first bytes, never larger than `maxBytes`; an SVG is only ever shown
// with an <img> element (its scripts never run), never put into the page. The name given never
// chooses where the file goes, only its type. With several copies (a sync), the newest counts;
// replacing with another type removes the other.

export interface MetaImage {
  /** 'avatar' for `.studydom/avatar.png`. */
  stem: string
  maxBytes: number
}

export interface MetaImageFile {
  path: VaultPath
  bytes: Uint8Array
  type: DeckMediaType
}

/**
 * Why a stored image cannot be shown: `too-large` (above the limit) or `content` (its first bytes
 * are not those of the type its name says). The profile still works.
 */
export interface MetaImageProblem {
  code: 'too-large' | 'content'
  path: VaultPath
}

/** True for a path the image of `stem` may be stored at ('.studydom/avatar.png' and the like). */
export function isMetaImagePath(stem: string, path: VaultPath): boolean {
  const name = path.slice(META_DIR.length + 1)
  if (!path.startsWith(`${META_DIR}/`) || name.includes('/')) return false
  return splitExtension(name).stem.toLowerCase() === stem && deckMediaType(name) !== null
}

/** Every stored file of the image, the newest first (by mtime, then path). */
async function filesOf(
  fs: VaultFS,
  stem: string,
): Promise<{ path: VaultPath; size: number; mtime: number }[]> {
  let entries
  try {
    entries = await fs.list(META_DIR)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return []
    throw error
  }
  return entries
    .filter((entry) => entry.kind === 'file' && isMetaImagePath(stem, entry.path))
    .map(({ path, size, mtime }) => ({ path, size, mtime }))
    .sort((a, b) => b.mtime - a.mtime || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * The image, read and checked: null when there is none. Anything wrong with it is a problem, never
 * an exception; storage failures other than a missing file are passed on.
 */
export async function readMetaImage(
  fs: VaultFS,
  image: MetaImage,
): Promise<{ file: MetaImageFile } | { problem: MetaImageProblem } | null> {
  const [found] = await filesOf(fs, image.stem)
  if (found === undefined) return null
  const { path } = found
  const type = deckMediaType(path)
  if (type === null) return null
  if (found.size > image.maxBytes) return { problem: { code: 'too-large', path } }
  let bytes: Uint8Array
  try {
    ;({ bytes } = await fs.readBytes(path))
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return null
    throw error
  }
  if (bytes.length > image.maxBytes) return { problem: { code: 'too-large', path } }
  if (!hasDeckMediaSignature(path, bytes)) return { problem: { code: 'content', path } }
  return { file: { path, bytes, type } }
}

function megabytes(bytes: number): string {
  return `${String(Math.round(bytes / (1024 * 1024)))} MB`
}

/**
 * Checks `bytes` as an image of the type `fileName`'s extension says, throwing ProfileInputError
 * (`type`, `content` or `too-large`) when it is not one this accepts. Nothing is read or written.
 */
export function checkMetaImage(image: MetaImage, bytes: Uint8Array, fileName: string): void {
  if (deckMediaType(fileName) === null) {
    throw new ProfileInputError('type', 'only PNG, JPEG, WebP, GIF and SVG images are accepted')
  }
  if (bytes.length > image.maxBytes) {
    throw new ProfileInputError(
      'too-large',
      `the image is larger than ${megabytes(image.maxBytes)}`,
    )
  }
  if (!hasDeckMediaSignature(fileName, bytes)) {
    throw new ProfileInputError('content', 'the file is not the image its name says')
  }
}

/**
 * Stores `bytes` as the image (see checkMetaImage for what is refused, before anything is
 * written). The new file is written first, then any copy of another type removed. Returns its path.
 */
export async function writeMetaImage(
  fs: VaultFS,
  image: MetaImage,
  bytes: Uint8Array,
  fileName: string,
): Promise<VaultPath> {
  checkMetaImage(image, bytes, fileName)
  const ext = splitExtension(fileName.slice(fileName.lastIndexOf('/') + 1)).ext.toLowerCase()
  const path = joinPath(META_DIR, `${image.stem}${ext}`)
  const before = await fs.stat(path)
  await fs.write(path, bytes, { ifUnchanged: before })
  for (const other of await filesOf(fs, image.stem)) {
    // On a store that ignores case, 'AVATAR.PNG' is the file just written.
    if (pathKey(other.path) !== pathKey(path)) await removeIfPresent(fs, other.path)
  }
  return path
}

async function removeIfPresent(fs: VaultFS, path: VaultPath): Promise<void> {
  try {
    await fs.remove(path)
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
}

/** Removes every stored file of the image. */
export async function removeMetaImage(fs: VaultFS, stem: string): Promise<void> {
  for (const file of await filesOf(fs, stem)) await removeIfPresent(fs, file.path)
}
