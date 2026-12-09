import { decodeTime, ulid } from 'ulid'
import { z } from 'zod'
import {
  VaultFsError,
  isVaultFsError,
  type Entry,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { createWithUniqueName, isFolderPlaceholder, isInMetaDir, splitExtension } from './names'
import { basename, dirname, isValidName, joinPath, normalizePath, pathKey } from './paths'
import { META_DIR } from './vault'

/**
 * Layout of the trash: one folder per deleted item,
 *   .studydom/trash/<id>/manifest.json         what was deleted, when, and what it was
 *   .studydom/trash/<id>/files/<original path>  the deleted file or folder itself
 * The payload keeps its whole original path, so an item whose manifest is missing or unreadable
 * can still be listed and restored to the right place; `id` is a ULID of the deletion time.
 */
export const TRASH_DIR = joinPath(META_DIR, 'trash')
const MANIFEST = 'manifest.json'
const PAYLOAD = 'files'
const EPOCH = new Date(0).toISOString()

/** Where a top-level folder sat in the notes tree: its separator (null: none) and place there. */
export interface TrashPlacement {
  section: string | null
  index: number
}

export interface TrashItem {
  id: string
  originalPath: VaultPath
  deletedAt: string
  kind: 'file' | 'dir'
  /**
   * A folder's place in the tree when it was deleted, to put it back there on restore. Optional:
   * manifests written before it was kept have none, and a place that cannot be read is left out.
   */
  placement?: TrashPlacement
  /**
   * The item is a previous version of a file that is still there, kept by `keepPreviousVersion`
   * before it was written over, not a deletion: its restore lands beside the current file. Only
   * set when the manifest says `replaced: true`; a deletion, a manifest written before the field
   * and an item read from its payload alone have none.
   */
  replaced?: true
}

const manifestSchema = z.object({
  v: z.literal(1),
  originalPath: z.string(),
  deletedAt: z.iso.datetime({ offset: true }),
  kind: z.enum(['file', 'dir']),
  placement: z.unknown().optional(),
  replaced: z.unknown().optional(),
})

const placementSchema = z.object({
  section: z.string().min(1).nullable(),
  index: z.number().int().nonnegative(),
})

function itemDir(id: string): VaultPath {
  return joinPath(TRASH_DIR, id)
}

function payloadRoot(id: string): VaultPath {
  return joinPath(TRASH_DIR, id, PAYLOAD)
}

function validPath(text: string): VaultPath | null {
  try {
    const path = normalizePath(text)
    return path === '' ? null : path
  } catch {
    return null
  }
}

function newestFirst(a: TrashItem, b: TrashItem): number {
  if (a.deletedAt !== b.deletedAt) return a.deletedAt < b.deletedAt ? 1 : -1
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

function timeOfId(id: string): string {
  try {
    return new Date(decodeTime(id)).toISOString()
  } catch {
    return EPOCH
  }
}

/** The entry at `path` as stored, found in its parent listing whatever case the caller used. */
async function storedEntry(fs: VaultFS, path: VaultPath): Promise<Entry> {
  let siblings: Entry[] = []
  try {
    siblings = await fs.list(dirname(path))
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
  const found =
    siblings.find((entry) => entry.path === path) ??
    siblings.find((entry) => pathKey(entry.path) === pathKey(path))
  if (found === undefined) throw new VaultFsError('not-found', path)
  return found
}

/** What a manifest says, or null if it is missing, unreadable or does not match its payload. */
async function readManifest(
  fs: VaultFS,
  id: string,
  payload: Entry[],
): Promise<Omit<TrashItem, 'id'> | null> {
  let text: string
  try {
    text = (await fs.readText(joinPath(itemDir(id), MANIFEST))).text
  } catch (error) {
    if (error instanceof VaultFsError) return null
    throw error
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const parsed = manifestSchema.safeParse(data)
  if (!parsed.success) return null
  const originalPath = validPath(parsed.data.originalPath)
  if (originalPath === null) return null
  const { deletedAt, kind } = parsed.data
  const where = joinPath(payloadRoot(id), originalPath)
  const matches = payload.some((entry) => entry.path === where && entry.kind === kind)
  if (!matches) return null
  // A place that cannot be read costs only the place: the item is still the manifest's.
  const placement = placementSchema.safeParse(parsed.data.placement)
  return {
    originalPath,
    deletedAt,
    kind,
    ...(placement.success ? { placement: placement.data } : {}),
    // Anything but `true` reads as a deletion, as the field's absence does.
    ...(parsed.data.replaced === true ? { replaced: true as const } : {}),
  }
}

/**
 * Works an item out from its payload alone: follow the single child down from `files/` until a
 * file, a folder with several children, or a folder holding only its placeholder.
 */
function itemFromPayload(id: string, payload: Entry[]): TrashItem | null {
  const root = payloadRoot(id)
  let current = root
  let kind: TrashItem['kind'] = 'dir'
  for (;;) {
    const children = payload.filter((entry) => dirname(entry.path) === current)
    const [only] = children
    if (only === undefined || children.length !== 1) break
    if (only.kind === 'file') {
      if (!isFolderPlaceholder(only.path)) {
        current = only.path
        kind = 'file'
      }
      break
    }
    current = only.path
  }
  if (current === root) return null
  return { id, originalPath: current.slice(root.length + 1), deletedAt: timeOfId(id), kind }
}

/** The item with this id, or null when there is nothing in it that can be restored. */
async function readTrashItem(fs: VaultFS, id: string): Promise<TrashItem | null> {
  if (!isValidName(id)) return null
  let payload: Entry[]
  try {
    payload = await fs.list(payloadRoot(id), { recursive: true })
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return null
    throw error
  }
  if (payload.length === 0) return null
  const manifest = await readManifest(fs, id, payload)
  const item = manifest === null ? itemFromPayload(id, payload) : { id, ...manifest }
  return item === null || isInMetaDir(item.originalPath) ? null : item
}

/**
 * Moves a file or folder into the trash. The move comes first and the manifest second: a deletion
 * cut in between leaves an item that is still listed and restorable from its payload. A folder
 * moves whole or stays whole (see settleFolderMove), however many files it holds. A manifest
 * the storage refuses to write is not an error for the same reason. `placement` (a folder's place
 * in the notes tree) is kept in the manifest, for whoever restores it.
 */
export async function moveToTrash(
  fs: VaultFS,
  path: VaultPath,
  now: Date = new Date(),
  options: { placement?: TrashPlacement | null } = {},
): Promise<TrashItem> {
  const target = normalizePath(path)
  if (target === '' || isInMetaDir(target)) {
    throw new VaultFsError('invalid-path', target, { detail: 'not something that can be deleted' })
  }
  const entry = await storedEntry(fs, target)
  const item: TrashItem = {
    id: ulid(now.getTime()),
    originalPath: entry.path,
    deletedAt: now.toISOString(),
    kind: entry.kind,
    ...(options.placement === undefined || options.placement === null
      ? {}
      : { placement: options.placement }),
  }
  const payload = joinPath(payloadRoot(item.id), entry.path)
  const before = entry.kind === 'dir' ? await filesWithin(fs, entry.path) : null
  try {
    await fs.rename(entry.path, payload)
  } catch (error) {
    if (before === null) throw error
    await settleFolderMove(fs, item.id, entry.path, payload, before, error)
  }
  try {
    await fs.write(
      joinPath(itemDir(item.id), MANIFEST),
      `${JSON.stringify({ v: 1, ...item }, null, 2)}\n`,
      { ifUnchanged: null },
    )
  } catch (error) {
    if (!(error instanceof VaultFsError)) throw error
  }
  return item
}

/** The files under `dir` (never its folders), by their path inside it, with their sizes. */
async function filesWithin(fs: VaultFS, dir: VaultPath): Promise<Map<string, number>> {
  let entries: Entry[]
  try {
    entries = await fs.list(dir, { recursive: true })
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return new Map()
    throw error
  }
  return new Map(
    entries
      .filter((entry) => entry.kind === 'file')
      .map((entry) => [pathKey(entry.path.slice(dir.length)), entry.size]),
  )
}

function holdsAll(found: Map<string, number>, wanted: Map<string, number>): boolean {
  for (const [path, size] of wanted) if (found.get(path) !== size) return false
  return true
}

/**
 * A folder's move that failed part way (a storage that moves a folder by copying every file and
 * then removing the old folder, as Chromium's OPFS does): the folder ends whole in one place.
 * - The old folder still holds every file: the copy is what broke, so the copy goes and the
 *   error is passed on; the folder stays where it was.
 * - Only the copy holds every file: the removal of the old folder is what broke, so it is
 *   finished, and the folder is in the trash.
 * - Neither holds every file (not seen; a storage that moves file by file): both are kept, and
 *   the error is passed on.
 */
async function settleFolderMove(
  fs: VaultFS,
  id: string,
  source: VaultPath,
  payload: VaultPath,
  before: Map<string, number>,
  error: unknown,
): Promise<void> {
  const [left, copied] = await Promise.all([filesWithin(fs, source), filesWithin(fs, payload)])
  if (holdsAll(left, before)) {
    try {
      await fs.remove(itemDir(id))
    } catch (cleanup) {
      if (!(cleanup instanceof VaultFsError)) throw cleanup
    }
    throw error
  }
  if (!holdsAll(copied, before)) throw error
  try {
    await fs.remove(source)
  } catch (cleanup) {
    if (!isVaultFsError(cleanup, 'not-found')) throw cleanup
  }
}

/**
 * Keeps `text`, the version of the file at `path` that is about to be written over, as an item of
 * the trash, the same way a deletion is kept (`files/<path>` and a manifest), so the app's own
 * Lixeira lists it and its restore puts it back beside the current file ('Nome 2.md'), never over
 * it: both versions are kept. The file at `path` is not touched. The copy is written first and
 * must land (an error throws, and the caller must not replace the file then); the manifest says
 * `replaced: true` for a reader of the folder, and, as for a deletion, a manifest the storage
 * refuses still leaves an item restorable from its payload. Used by the MCP server before it
 * writes over a lesson, a course.md or a roadmap (docs/architecture.md, "Servidor MCP").
 */
export async function keepPreviousVersion(
  fs: VaultFS,
  path: VaultPath,
  text: string,
  now: Date = new Date(),
): Promise<TrashItem> {
  const target = normalizePath(path)
  if (target === '' || isInMetaDir(target)) {
    throw new VaultFsError('invalid-path', target, { detail: 'not a file of the vault' })
  }
  const item: TrashItem = {
    id: ulid(now.getTime()),
    originalPath: target,
    deletedAt: now.toISOString(),
    kind: 'file',
  }
  await fs.write(joinPath(payloadRoot(item.id), target), text, { ifUnchanged: null })
  try {
    await fs.write(
      joinPath(itemDir(item.id), MANIFEST),
      `${JSON.stringify({ v: 1, ...item, replaced: true }, null, 2)}\n`,
      { ifUnchanged: null },
    )
  } catch (error) {
    if (!(error instanceof VaultFsError)) throw error
  }
  return item
}

/**
 * The items in the trash, newest first. Reads only. An item with a missing or unreadable manifest
 * is listed from its payload; an item with nothing to restore is left out, never deleted.
 */
export async function listTrash(fs: VaultFS): Promise<TrashItem[]> {
  let entries: Entry[]
  try {
    entries = await fs.list(TRASH_DIR)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return []
    throw error
  }
  const items: TrashItem[] = []
  for (const entry of entries) {
    if (entry.kind !== 'dir') continue
    const item = await readTrashItem(fs, basename(entry.path))
    if (item !== null) items.push(item)
  }
  return items.sort(newestFirst)
}

/**
 * Moves an item back to its original path, or to a numbered name beside it if that place is
 * taken ('a 2.md', 'pasta 2'). Returns where it went. The emptied item folder is removed after;
 * if that fails the restore still happened and the leftover is never listed.
 */
export async function restoreFromTrash(fs: VaultFS, id: string): Promise<VaultPath> {
  const item = await readTrashItem(fs, id)
  if (item === null)
    throw new VaultFsError('not-found', joinPath(TRASH_DIR, isValidName(id) ? id : ''))
  const source = joinPath(payloadRoot(id), item.originalPath)
  const name =
    item.kind === 'file'
      ? splitExtension(basename(item.originalPath))
      : { stem: basename(item.originalPath), ext: '' }
  const restored = await createWithUniqueName(
    fs,
    dirname(item.originalPath),
    name,
    async (candidate) => {
      await fs.rename(source, candidate)
      return candidate
    },
  )
  try {
    await fs.remove(itemDir(id))
  } catch (error) {
    if (!(error instanceof VaultFsError)) throw error
  }
  return restored
}

/**
 * Deletes one item of the trash for good: the copy `keepPreviousVersion` kept when what it kept
 * was put back by an undo. An id that names no item (or no name at all) does nothing.
 */
export async function discardTrashItem(fs: VaultFS, id: string): Promise<void> {
  if (id === '' || id === '.' || id === '..' || !isValidName(id)) return
  try {
    await fs.remove(itemDir(id))
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
}

/** Deletes everything in the trash for good. */
export async function emptyTrash(fs: VaultFS): Promise<void> {
  try {
    await fs.remove(TRASH_DIR)
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
}
