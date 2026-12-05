import { ulid } from 'ulid'
import type { VaultFS, VaultPath } from '@/platform/types'
import { isInMetaDir } from './names'
import { normalizePath, pathKey } from './paths'
import { readSettingsFile, sectionOf, updateSettingsFile, type JsonObject } from './settings'

// How the first level of the notes tree is arranged: named separators the person creates
// ("Faculdade", "Trabalho"), the folders put under each in the order the person chose, and the
// order of the folders under no separator. It lives in the vault's shared settings
// (`.studydom/settings.json`, key `notesTree`), so it follows the vault to every device, with the
// settings file's discipline (conditional writes, reapplied over a concurrent change, other keys
// kept, an unreadable file never written over).
//
// "notesTree": {
//   "sections": [{ "id": "01JF…", "name": "Faculdade", "folders": ["notes/Cálculo", "notes/Física"] }],
//   "loose": ["notes/Pessoal"]
// }
//
// Folders are named by their vault path. A folder listed but no longer there is skipped when
// grouping (it comes back to its place if a folder of that name returns); a folder there but not
// listed is loose, after the listed loose ones. Renaming or moving a folder must be told
// (treeFolderMoved), or the folder comes back loose under its new name. Which separators are
// collapsed is a device preference, not stored here.

export const NOTES_TREE_LIMITS = {
  sections: 50,
  /** Folders in one list (a section's, or the loose order). */
  folders: 500,
  /** Characters of a separator's name, after cleaning. */
  nameLength: 60,
} as const

export interface TreeSection {
  /** Stable while the section exists (renaming keeps it); key device preferences by it. */
  id: string
  name: string
  /** The folders under it, in the manual order. */
  folders: VaultPath[]
}

export interface NotesTreeLayout {
  sections: TreeSection[]
  /** The manual order of folders under no separator (those not listed come after). */
  loose: VaultPath[]
}

export interface NotesTreeLayoutRead extends NotesTreeLayout {
  /** The settings file exists but is not JSON: nothing can be saved over it. */
  unreadable: boolean
}

export type NotesTreeErrorCode =
  /** A name that is not one (empty, too long, a line break), or a path that is not a folder's. */
  | 'invalid'
  /** Another separator already has that name. */
  | 'duplicate'
  /** No separator has that id (removed meanwhile elsewhere). */
  | 'not-found'
  /** As many separators, or folders in a list, as there may be. */
  | 'full'
  /** The settings file is not JSON; writing would replace what is in it. */
  | 'unreadable'

export class NotesTreeError extends Error {
  readonly code: NotesTreeErrorCode
  constructor(code: NotesTreeErrorCode) {
    super(`notes tree: ${code}`)
    this.name = 'NotesTreeError'
    this.code = code
  }
}

export function isNotesTreeError(
  error: unknown,
  code?: NotesTreeErrorCode,
): error is NotesTreeError {
  return error instanceof NotesTreeError && (code === undefined || error.code === code)
}

const KEY = 'notesTree'
const SECTION_ID = /^[0-9A-Za-z_-]{1,64}$/u

/** A separator's name as stored: spaces cleaned; null when it is not one. */
function cleanName(value: unknown): string | null {
  if (typeof value !== 'string' || /\p{Cc}/u.test(value)) return null
  const name = value.normalize('NFC').replace(/\s+/gu, ' ').trim()
  return name === '' || Array.from(name).length > NOTES_TREE_LIMITS.nameLength ? null : name
}

const nameKey = (name: string) => name.toLocaleLowerCase('pt-BR')

/** A folder's path as stored; null when the value is not a path of a folder of the person's. */
function folderPath(value: unknown): VaultPath | null {
  if (typeof value !== 'string') return null
  let path: VaultPath
  try {
    path = normalizePath(value)
  } catch {
    return null
  }
  return path === '' || isInMetaDir(path) ? null : path
}

function checkedFolder(value: VaultPath): VaultPath {
  const path = folderPath(value)
  if (path === null) throw new NotesTreeError('invalid')
  return path
}

interface Parsed {
  layout: NotesTreeLayout
  /** Each valid section's object as stored, by id: keys this version does not know are kept. */
  objects: Map<string, JsonObject>
  /** Section entries that are not one (kept in the file, after the valid ones). */
  skipped: unknown[]
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parse(file: JsonObject): Parsed {
  const section = sectionOf(file, KEY)
  const rawSections = Array.isArray(section['sections']) ? (section['sections'] as unknown[]) : []
  const seenFolders = new Set<string>()
  const seenIds = new Set<string>()
  const objects = new Map<string, JsonObject>()
  const skipped: unknown[] = []
  const take = (values: unknown): VaultPath[] => {
    const folders: VaultPath[] = []
    for (const value of Array.isArray(values) ? (values as unknown[]) : []) {
      const path = folderPath(value)
      if (path === null || seenFolders.has(pathKey(path))) continue
      if (folders.length >= NOTES_TREE_LIMITS.folders) break
      seenFolders.add(pathKey(path))
      folders.push(path)
    }
    return folders
  }
  const sections: TreeSection[] = []
  for (const entry of rawSections) {
    const id = isObject(entry) ? entry['id'] : undefined
    const name = isObject(entry) ? cleanName(entry['name']) : null
    if (
      !isObject(entry) ||
      typeof id !== 'string' ||
      !SECTION_ID.test(id) ||
      seenIds.has(id) ||
      name === null ||
      sections.length >= NOTES_TREE_LIMITS.sections
    ) {
      skipped.push(entry)
      continue
    }
    seenIds.add(id)
    objects.set(id, entry)
    sections.push({ id, name, folders: take(entry['folders']) })
  }
  return { layout: { sections, loose: take(section['loose']) }, objects, skipped }
}

/** The layout in a settings file; empty when it has none. */
export function notesTreeLayoutOf(file: JsonObject): NotesTreeLayout {
  return parse(file).layout
}

/** The layout of the notes tree in the vault's settings. Storage errors are passed on. */
export async function readNotesTreeLayout(fs: VaultFS): Promise<NotesTreeLayoutRead> {
  const { file, unreadable } = await readSettingsFile(fs)
  return { ...notesTreeLayoutOf(file), unreadable }
}

function sameLayout(a: NotesTreeLayout, b: NotesTreeLayout): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** Writes the layout `apply` makes of the current one; nothing when it does not change it. */
function changeLayout(
  fs: VaultFS,
  apply: (layout: NotesTreeLayout) => NotesTreeLayout,
): Promise<NotesTreeLayout> {
  return updateSettingsFile(fs, (file, unreadable) => {
    if (unreadable) throw new NotesTreeError('unreadable')
    const parsed = parse(file)
    const layout = apply(parsed.layout)
    if (layout.sections.length > NOTES_TREE_LIMITS.sections) throw new NotesTreeError('full')
    for (const list of [layout.loose, ...layout.sections.map((section) => section.folders)]) {
      if (list.length > NOTES_TREE_LIMITS.folders) throw new NotesTreeError('full')
    }
    if (sameLayout(layout, parsed.layout)) return { next: null, result: parsed.layout }
    const sections = layout.sections.map((section) => ({
      ...(parsed.objects.get(section.id) ?? {}),
      id: section.id,
      name: section.name,
      folders: section.folders,
    }))
    const next = {
      ...file,
      [KEY]: {
        ...sectionOf(file, KEY),
        sections: [...sections, ...parsed.skipped],
        loose: layout.loose,
      },
    }
    return { next, result: parse(next).layout }
  })
}

function validName(name: string): string {
  const clean = cleanName(name)
  if (clean === null) throw new NotesTreeError('invalid')
  return clean
}

function checkFree(layout: NotesTreeLayout, name: string, except?: string): void {
  const key = nameKey(name)
  if (layout.sections.some((section) => section.id !== except && nameKey(section.name) === key)) {
    throw new NotesTreeError('duplicate')
  }
}

function sectionAt(layout: NotesTreeLayout, id: string): number {
  const at = layout.sections.findIndex((section) => section.id === id)
  if (at === -1) throw new NotesTreeError('not-found')
  return at
}

/** The layout with `folders` taken out of every list. */
function without(layout: NotesTreeLayout, folders: readonly VaultPath[]): NotesTreeLayout {
  const keys = new Set(folders.map(pathKey))
  const keep = (list: VaultPath[]) => list.filter((path) => !keys.has(pathKey(path)))
  return {
    sections: layout.sections.map((section) => ({ ...section, folders: keep(section.folders) })),
    loose: keep(layout.loose),
  }
}

/** The layout with the list of `section` (null: loose) replaced by what `change` makes of it. */
function withList(
  layout: NotesTreeLayout,
  section: string | null,
  change: (list: VaultPath[]) => VaultPath[],
): NotesTreeLayout {
  if (section === null) return { ...layout, loose: change(layout.loose) }
  const at = sectionAt(layout, section)
  return {
    ...layout,
    sections: layout.sections.map((item, index) =>
      index === at ? { ...item, folders: change(item.folders) } : item,
    ),
  }
}

/** Adds a separator at the end; returns its id with the layout as written. */
export async function addTreeSection(
  fs: VaultFS,
  name: string,
): Promise<{ layout: NotesTreeLayout; id: string }> {
  const clean = validName(name)
  const id = ulid()
  const layout = await changeLayout(fs, (current) => {
    checkFree(current, clean)
    if (current.sections.length >= NOTES_TREE_LIMITS.sections) throw new NotesTreeError('full')
    return { ...current, sections: [...current.sections, { id, name: clean, folders: [] }] }
  })
  return { layout, id }
}

/** Renames a separator (its id stays). */
export async function renameTreeSection(
  fs: VaultFS,
  id: string,
  name: string,
): Promise<NotesTreeLayout> {
  const clean = validName(name)
  return changeLayout(fs, (current) => {
    const at = sectionAt(current, id)
    checkFree(current, clean, id)
    return {
      ...current,
      sections: current.sections.map((section, index) =>
        index === at ? { ...section, name: clean } : section,
      ),
    }
  })
}

/** Removes a separator; its folders become loose, after the loose ones already ordered. */
export async function removeTreeSection(fs: VaultFS, id: string): Promise<NotesTreeLayout> {
  return changeLayout(fs, (current) => {
    const at = sectionAt(current, id)
    const removed = current.sections[at]
    return {
      sections: current.sections.filter((_, index) => index !== at),
      loose: [...current.loose, ...(removed?.folders ?? [])],
    }
  })
}

/**
 * Orders the separators as shown: `ids` first, in that order; separators added meanwhile elsewhere
 * keep their place after them; ids of separators that are gone are ignored.
 */
export async function orderTreeSections(
  fs: VaultFS,
  ids: readonly string[],
): Promise<NotesTreeLayout> {
  return changeLayout(fs, (current) => {
    const byId = new Map(current.sections.map((section) => [section.id, section]))
    const ordered = [...new Set(ids)].flatMap((id) => byId.get(id) ?? [])
    const rest = current.sections.filter((section) => !ids.includes(section.id))
    return { ...current, sections: [...ordered, ...rest] }
  })
}

/**
 * Puts `folder` under the separator `section` (null: under none), at `index` in its list (the end
 * when not given), taking it out of any other list.
 */
export async function placeTreeFolder(
  fs: VaultFS,
  folder: VaultPath,
  section: string | null,
  index?: number,
): Promise<NotesTreeLayout> {
  const path = checkedFolder(folder)
  return changeLayout(fs, (current) =>
    withList(without(current, [path]), section, (list) => {
      const at = index === undefined ? list.length : Math.max(0, Math.min(list.length, index))
      return [...list.slice(0, at), path, ...list.slice(at)]
    }),
  )
}

/**
 * Orders the folders of `section` (null: the loose ones) as shown: `folders` first, in that order,
 * taken out of any other list; folders the list had and `folders` leaves out keep their order
 * after them.
 */
export async function orderTreeFolders(
  fs: VaultFS,
  section: string | null,
  folders: readonly VaultPath[],
): Promise<NotesTreeLayout> {
  const paths = folders.map(checkedFolder)
  return changeLayout(fs, (current) => {
    const kept = withList(current, section, (list) => list)
    const own =
      section === null ? kept.loose : (kept.sections[sectionAt(kept, section)]?.folders ?? [])
    const unique = [...new Map(paths.map((path) => [pathKey(path), path])).values()]
    const keys = new Set(unique.map(pathKey))
    const rest = own.filter((path) => !keys.has(pathKey(path)))
    return withList(without(current, unique), section, () => [...unique, ...rest])
  })
}

/**
 * Tells the layout a folder was renamed or moved from `from` to `to` (null: deleted, or moved
 * where it is no longer at the first level): every listed path that is `from` or under it follows
 * it, keeping its separator and place. Nothing is written when nothing listed is under `from`.
 */
export async function treeFolderMoved(
  fs: VaultFS,
  from: VaultPath,
  to: VaultPath | null,
): Promise<NotesTreeLayout> {
  const source = checkedFolder(from)
  const target = to === null ? null : checkedFolder(to)
  const key = pathKey(source)
  const moved = (path: VaultPath): VaultPath | null => {
    const own = pathKey(path)
    if (own !== key && !own.startsWith(`${key}/`)) return path
    return target === null ? null : target + path.slice(source.length)
  }
  return changeLayout(fs, (current) => {
    const seen = new Set<string>()
    const follow = (list: VaultPath[]) =>
      list.flatMap((path) => {
        const next = moved(path)
        if (next === null || seen.has(pathKey(next))) return []
        seen.add(pathKey(next))
        return [next]
      })
    return {
      sections: current.sections.map((section) => ({
        ...section,
        folders: follow(section.folders),
      })),
      loose: follow(current.loose),
    }
  })
}

/**
 * Where the layout lists `folder`: its separator (null: the loose order) and its index in that
 * list; null when it is not listed. Kept before a folder goes to the trash, to put it back there.
 */
export function treeFolderPlacement(
  layout: NotesTreeLayout,
  folder: VaultPath,
): { section: string | null; index: number } | null {
  const key = pathKey(folder)
  const at = (list: VaultPath[]) => list.findIndex((path) => pathKey(path) === key)
  for (const section of layout.sections) {
    const index = at(section.folders)
    if (index !== -1) return { section: section.id, index }
  }
  const index = at(layout.loose)
  return index === -1 ? null : { section: null, index }
}

/** A separator with the folders under it, as the tree shows it. */
export interface GroupedSection<T> {
  id: string
  name: string
  items: T[]
}

/**
 * The top-level folders of the tree grouped by the layout: each separator with its folders in the
 * manual order (an empty separator included; listed folders that are not in `items` skipped), and
 * the loose ones: those the loose order lists, in that order, then the rest in the order given
 * (pass them sorted as the tree sorts). Paths are compared as the vault compares them.
 */
export function groupTopFolders<T>(
  items: readonly T[],
  pathOf: (item: T) => VaultPath,
  layout: NotesTreeLayout,
): { sections: GroupedSection<T>[]; loose: T[] } {
  const byKey = new Map<string, T>()
  for (const item of items) {
    const key = pathKey(pathOf(item))
    if (!byKey.has(key)) byKey.set(key, item)
  }
  const taken = new Set<string>()
  const pick = (paths: readonly VaultPath[]): T[] =>
    paths.flatMap((path) => {
      const key = pathKey(path)
      const item = byKey.get(key)
      if (item === undefined || taken.has(key)) return []
      taken.add(key)
      return [item]
    })
  const sections = layout.sections.map((section) => ({
    id: section.id,
    name: section.name,
    items: pick(section.folders),
  }))
  const loose = pick(layout.loose)
  for (const item of items) {
    const key = pathKey(pathOf(item))
    if (taken.has(key)) continue
    taken.add(key)
    loose.push(item)
  }
  return { sections, loose }
}
