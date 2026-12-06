import { isVaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { isHue, type Hue } from './hues'
import { isInMetaDir } from './names'
import { basename, dirname, joinPath, normalizePath, pathKey } from './paths'

// A folder's appearance: the icon and the colour the notes tree shows it with. It is a small JSON
// file inside the folder itself, `<folder>/.folder.json`, so it goes wherever the folder goes
// (rename, move, trash and back, export and import, another device by sync) without anything
// having to follow it. The index never lists it as a file of the tree and never reads it as a note
// (see indexer/core.ts); Obsidian and file managers hide it as a dotfile.
//
// {"icon": "book-open", "color": "teal"}
//
// - icon: a Lucide icon name (lowercase words joined by '-'). Whether this version of the app draws
//   that icon is the interface's concern: a name it does not know shows the default folder icon.
// - color: one of the theme's seven hues (hues.ts), never a colour code, so it follows the theme.
// Anything else is the default, field by field; keys this version does not know are kept when the
// file is written.

export const FOLDER_APPEARANCE_FILE = '.folder.json'

export const FOLDER_APPEARANCE_LIMITS = {
  /** Characters of an icon name. */
  iconLength: 64,
  /** A file larger than this is not the app's: read as the default. */
  fileBytes: 4096,
} as const

export interface FolderAppearance {
  /** A Lucide icon name; null: the default folder icon. */
  icon: string | null
  /** One of the theme's hues; null: the default colour. */
  color: Hue | null
}

export const DEFAULT_FOLDER_APPEARANCE: Readonly<FolderAppearance> = Object.freeze({
  icon: null,
  color: null,
})

/** A value sets the field, null takes it back to the default, a missing key leaves it alone. */
export interface FolderAppearancePatch {
  icon?: string | null
  color?: Hue | null
}

const ICON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/**
 * Whether `value` is written as a Lucide icon name ('book-open', 'tv-2'). Names of the built-in
 * object properties ('constructor') are refused: the file comes from other devices, and such a
 * name would find the property instead of an icon wherever names index an object.
 */
export function isFolderIconName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= FOLDER_APPEARANCE_LIMITS.iconLength &&
    ICON_NAME.test(value) &&
    !(value in Object.prototype)
  )
}

function checkedFolder(folder: VaultPath): VaultPath {
  const path = normalizePath(folder)
  if (path === '' || isInMetaDir(path)) {
    throw new TypeError(`not a folder that takes an appearance: "${folder}"`)
  }
  return path
}

/** Where the appearance of `folder` is stored. Throws TypeError for the root and `.studydom`. */
export function folderAppearancePath(folder: VaultPath): VaultPath {
  return joinPath(checkedFolder(folder), FOLDER_APPEARANCE_FILE)
}

/** True for the appearance file of a folder (never for one at the root or in `.studydom`). */
export function isFolderAppearancePath(path: VaultPath): boolean {
  if (basename(path) !== FOLDER_APPEARANCE_FILE) return false
  const folder = dirname(path)
  return folder !== '' && !isInMetaDir(folder)
}

/**
 * True for a file named like a folder's appearance file, wherever it is: the index never lists
 * one, not even at the root (which has no appearance, so such a file there is only read as nothing).
 */
export function isFolderAppearanceName(path: VaultPath): boolean {
  return basename(path) === FOLDER_APPEARANCE_FILE
}

type JsonObject = Record<string, unknown>

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The file's object; null when it is not a JSON object or is far too large. */
function objectOf(text: string): JsonObject | null {
  if (text.length > FOLDER_APPEARANCE_LIMITS.fileBytes) return null
  try {
    const value: unknown = JSON.parse(text)
    return isPlainObject(value) ? value : null
  } catch {
    return null
  }
}

function own(object: JsonObject, key: string): unknown {
  return Object.hasOwn(object, key) ? object[key] : undefined
}

function appearanceOf(object: JsonObject): FolderAppearance {
  const icon = own(object, 'icon')
  const color = own(object, 'color')
  return { icon: isFolderIconName(icon) ? icon : null, color: isHue(color) ? color : null }
}

/** The appearance a file's text describes: the default, field by field, for anything else. */
export function parseFolderAppearance(text: string): FolderAppearance {
  const object = objectOf(text)
  return object === null ? { ...DEFAULT_FOLDER_APPEARANCE } : appearanceOf(object)
}

/** True when the appearance is the default one (nothing to show). */
export function isDefaultFolderAppearance(appearance: FolderAppearance): boolean {
  return appearance.icon === null && appearance.color === null
}

export interface FolderAppearanceRead {
  appearance: FolderAppearance
  /** The file's stat; null when the folder has none. */
  stat: Stat | null
  /** The file exists but is not a JSON object: it reads as the default. */
  unreadable: boolean
}

async function readFile(
  fs: VaultFS,
  path: VaultPath,
): Promise<{ text: string; stat: Stat } | null> {
  try {
    return await fs.readText(path)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return null
    throw error
  }
}

/** The appearance of `folder`; the default when it has none. Storage errors are passed on. */
export async function readFolderAppearance(
  fs: VaultFS,
  folder: VaultPath,
): Promise<FolderAppearanceRead> {
  const read = await readFile(fs, folderAppearancePath(folder))
  if (read === null)
    return { appearance: { ...DEFAULT_FOLDER_APPEARANCE }, stat: null, unreadable: false }
  const object = objectOf(read.text)
  return object === null
    ? { appearance: { ...DEFAULT_FOLDER_APPEARANCE }, stat: read.stat, unreadable: true }
    : { appearance: appearanceOf(object), stat: read.stat, unreadable: false }
}

export type FolderAppearanceWriteResult =
  /** Written, or already as asked (then nothing was written); `stat` is null with no file. */
  | { status: 'saved'; appearance: FolderAppearance; stat: Stat | null }
  /** No such folder (it was renamed, moved or deleted); nothing was written. */
  | { status: 'missing' }
  /** The file is not JSON and `overwriteUnreadable` was not given; nothing was written. */
  | { status: 'unreadable' }

/** Writes tried in a row when another tab or device keeps changing the file meanwhile. */
const MAX_ATTEMPTS = 5

function checkPatch(patch: FolderAppearancePatch): void {
  if (patch.icon !== undefined && patch.icon !== null && !isFolderIconName(patch.icon)) {
    throw new TypeError(`not an icon name: ${String(patch.icon)}`)
  }
  if (patch.color !== undefined && patch.color !== null && !isHue(patch.color)) {
    throw new TypeError(`not one of the theme's hues: ${String(patch.color)}`)
  }
}

async function isFolder(fs: VaultFS, folder: VaultPath): Promise<boolean> {
  try {
    const key = pathKey(folder)
    const siblings = await fs.list(dirname(folder))
    return siblings.some((entry) => entry.kind === 'dir' && pathKey(entry.path) === key)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return false
    throw error
  }
}

/** The object with the patch applied: a field set to null (back to the default) leaves the file. */
function patched(object: JsonObject, patch: FolderAppearancePatch): JsonObject {
  const changes = Object.entries(patch).filter(
    ([key, value]) => (key === 'icon' || key === 'color') && value !== undefined,
  )
  const cleared = new Set(changes.filter(([, value]) => value === null).map(([key]) => key))
  return Object.fromEntries(
    Object.entries({ ...object, ...Object.fromEntries(changes) }).filter(
      ([key]) => !cleared.has(key),
    ),
  )
}

function sameJson(a: JsonObject, b: JsonObject): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * Sets the icon and/or colour of `folder` (null: back to the default). Each attempt reads the file
 * and writes it only over that version (`ifUnchanged`); when another tab or device changed it in
 * between, it is read again and the patch applied to the newer version, so their change to another
 * field, and keys this version does not know, are kept. The file is never removed (a folder that
 * holds only it would vanish); with nothing left it holds `{}`. Values that are not an icon name or
 * a hue, the root and `.studydom` throw TypeError before anything is written.
 */
export async function writeFolderAppearance(
  fs: VaultFS,
  folder: VaultPath,
  patch: FolderAppearancePatch,
  options: { overwriteUnreadable?: boolean } = {},
): Promise<FolderAppearanceWriteResult> {
  checkPatch(patch)
  const path = folderAppearancePath(folder)
  for (let attempt = 1; ; attempt++) {
    if (!(await isFolder(fs, checkedFolder(folder)))) return { status: 'missing' }
    const read = await readFile(fs, path)
    const current = read === null ? {} : objectOf(read.text)
    if (current === null && options.overwriteUnreadable !== true) return { status: 'unreadable' }
    const before = current ?? {}
    const next = patched(before, patch)
    const appearance = appearanceOf(next)
    if (current !== null && sameJson(before, next)) {
      return { status: 'saved', appearance, stat: read?.stat ?? null }
    }
    try {
      const stat = await fs.write(path, `${JSON.stringify(next, null, 2)}\n`, {
        ifUnchanged: read?.stat ?? null,
      })
      return { status: 'saved', appearance, stat }
    } catch (error) {
      const conflict = isVaultFsError(error, 'changed') || isVaultFsError(error, 'exists')
      if (!conflict || attempt >= MAX_ATTEMPTS) throw error
    }
  }
}
