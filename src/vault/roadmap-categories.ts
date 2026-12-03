import type { VaultFS, VaultPath } from '@/platform/types'
import {
  CATEGORY_FIELD,
  categoryKey,
  parseCourseCategory,
  writeCategoryLine,
  type CategoryWriteResult,
} from './course-category'
import {
  frontmatterKeyValue,
  setFrontmatterText,
  type FrontmatterRefusal,
} from './frontmatter-edit'
import { readSettingsFile, sectionOf, updateSettingsFile, type JsonObject } from './settings'
import { isTrackPath } from './tracks'

// Roadmap categories. A roadmap's category is the `category: Linguagens` line of its note's
// frontmatter: one name (no '/' levels, unlike a course's), with the same name rules as a course's.
// The order the person chose, and categories that have no roadmap yet, are a list in the vault's
// shared settings (`.studydom/settings.json`, `roadmaps.categories`). Categories some roadmap uses
// but the list does not name come after the listed ones, by name. Pure text rules: page code reads
// and writes it.

export const ROADMAP_CATEGORY_LIMITS = {
  /** Categories kept in the list (a list far longer is not one a person made). */
  maxListed: 200,
} as const

/** The name of a roadmap category in a value, spaces cleaned; null when it is not one. */
export function parseRoadmapCategory(value: unknown): string | null {
  const names = parseCourseCategory(value)
  return names?.length === 1 ? (names[0] ?? null) : null
}

/** The key two spellings of a name share ('python' and 'Python' are one category). */
export function roadmapCategoryKey(name: string): string {
  return categoryKey([name])
}

/** The category written in a roadmap's text (its frontmatter `category`), or null. */
export function roadmapCategoryOf(text: string): string | null {
  return parseRoadmapCategory(frontmatterKeyValue(text, CATEGORY_FIELD))
}

/**
 * The text of a roadmap with its category set to `name`, or removed (null), changing only the
 * `category` line of the frontmatter; refused when that line cannot be edited on its own.
 */
export function withRoadmapCategory(
  text: string,
  name: string | null,
): { ok: true; text: string; changed: boolean } | { ok: false; reason: FrontmatterRefusal } {
  return setFrontmatterText(text, CATEGORY_FIELD, name)
}

function checkedName(name: string): string {
  const parsed = parseRoadmapCategory(name)
  if (parsed === null) throw new TypeError(`not a roadmap category: ${name}`)
  return parsed
}

/**
 * Sets the category of the roadmap at `path` (null: none), changing only its `category` line and
 * writing over the version just read, never over one changed meanwhile. With `expect`, the write
 * is refused as 'changed' unless the file's category is still that one (null: none): a rename
 * never moves a roadmap that was put in another category elsewhere. Other storage errors throw.
 */
export async function writeRoadmapCategory(
  fs: VaultFS,
  path: VaultPath,
  name: string | null,
  options: { expect?: string | null } = {},
): Promise<CategoryWriteResult> {
  if (!isTrackPath(path)) throw new TypeError(`not a roadmap: ${path}`)
  const value = name === null ? null : checkedName(name)
  const { expect } = options
  const check =
    expect === undefined
      ? undefined
      : (text: string) => {
          const current = roadmapCategoryOf(text)
          if (expect === null) return current === null
          return current !== null && roadmapCategoryKey(current) === roadmapCategoryKey(expect)
        }
  return writeCategoryLine(fs, path, value, check)
}

// ---- the list in the settings --------------------------------------------------------------------

interface Listed {
  /** The valid names, each once (by key), in order. */
  names: string[]
  /** Entries that are not shown (not a name, repeated, past the cap); kept after the names. */
  skipped: unknown[]
}

function listedOf(file: JsonObject): Listed {
  const value = sectionOf(file, 'roadmaps')['categories']
  const raw = Array.isArray(value) ? (value as unknown[]) : []
  const names: string[] = []
  const skipped: unknown[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const name = typeof entry === 'string' ? parseRoadmapCategory(entry) : null
    if (
      name === null ||
      name !== entry ||
      seen.has(roadmapCategoryKey(name)) ||
      names.length >= ROADMAP_CATEGORY_LIMITS.maxListed
    ) {
      skipped.push(entry)
      continue
    }
    seen.add(roadmapCategoryKey(name))
    names.push(name)
  }
  return { names, skipped }
}

export interface RoadmapCategoryList {
  /** The categories in the order the person chose (some may have no roadmap). */
  names: string[]
  /** The settings file exists but is not readable as JSON: nothing can be saved over it. */
  unreadable: boolean
}

/** The listed roadmap categories of the vault; storage errors are passed on. */
export async function readRoadmapCategories(fs: VaultFS): Promise<RoadmapCategoryList> {
  const { file, unreadable } = await readSettingsFile(fs)
  return { names: listedOf(file).names, unreadable }
}

export type RoadmapCategoryChange =
  | { op: 'add'; name: string }
  | { op: 'rename'; from: string; to: string }
  | { op: 'remove'; name: string }
  /**
   * The whole order as shown (categories used but not listed included, which this lists). Names
   * listed meanwhile elsewhere and not in `names` keep their place after them.
   */
  | { op: 'order'; names: readonly string[] }

export type RoadmapCategoryErrorCode =
  /** A name is not a category name. */
  | 'invalid'
  /** Another category already has that name. */
  | 'duplicate'
  /** The list already has as many categories as it may. */
  | 'full'
  /** The settings file is not JSON; writing would replace what is in it. */
  | 'unreadable'

export class RoadmapCategoryError extends Error {
  readonly code: RoadmapCategoryErrorCode
  constructor(code: RoadmapCategoryErrorCode) {
    super(`roadmap categories: ${code}`)
    this.name = 'RoadmapCategoryError'
    this.code = code
  }
}

export function isRoadmapCategoryError(
  error: unknown,
  code?: RoadmapCategoryErrorCode,
): error is RoadmapCategoryError {
  return error instanceof RoadmapCategoryError && (code === undefined || error.code === code)
}

function validName(name: string): string {
  const parsed = parseRoadmapCategory(name)
  if (parsed === null) throw new RoadmapCategoryError('invalid')
  return parsed
}

/** The names after a change; throws RoadmapCategoryError. */
function changedNames(names: readonly string[], change: RoadmapCategoryChange): string[] {
  const at = (name: string) =>
    names.findIndex((listed) => roadmapCategoryKey(listed) === roadmapCategoryKey(name))
  switch (change.op) {
    case 'add': {
      const name = validName(change.name)
      if (at(name) !== -1) throw new RoadmapCategoryError('duplicate')
      if (names.length >= ROADMAP_CATEGORY_LIMITS.maxListed) throw new RoadmapCategoryError('full')
      return [...names, name]
    }
    case 'rename': {
      const to = validName(change.to)
      const from = at(change.from)
      const taken = at(to)
      if (taken !== -1 && taken !== from) throw new RoadmapCategoryError('duplicate')
      // A category only some roadmap names is not in the list: nothing to change here.
      if (from === -1) return [...names]
      return names.map((name, index) => (index === from ? to : name))
    }
    case 'remove': {
      const key = roadmapCategoryKey(change.name)
      return names.filter((name) => roadmapCategoryKey(name) !== key)
    }
    case 'order': {
      const next: string[] = []
      const seen = new Set<string>()
      for (const name of [...change.names.map(validName), ...names]) {
        const key = roadmapCategoryKey(name)
        if (seen.has(key)) continue
        seen.add(key)
        next.push(name)
      }
      if (next.length > ROADMAP_CATEGORY_LIMITS.maxListed) throw new RoadmapCategoryError('full')
      return next
    }
  }
}

/**
 * Applies one change to the listed categories and returns the list as written. The write follows
 * the settings file's discipline (conditional on the version read, reapplied over a concurrent
 * change, other keys kept); entries that are not shown stay in the file, after the names. An
 * unreadable file is never written over.
 */
export async function changeRoadmapCategories(
  fs: VaultFS,
  change: RoadmapCategoryChange,
): Promise<RoadmapCategoryList> {
  return updateSettingsFile(fs, (file, unreadable) => {
    if (unreadable) throw new RoadmapCategoryError('unreadable')
    const listed = listedOf(file)
    const names = changedNames(listed.names, change)
    const next = {
      ...file,
      roadmaps: { ...sectionOf(file, 'roadmaps'), categories: [...names, ...listed.skipped] },
    }
    return { next, result: { names: listedOf(next).names, unreadable: false } }
  })
}

// ---- renaming and removing a category with its roadmaps -----------------------------------------

/** A roadmap whose category could not be changed, and why (see CategoryWriteResult). */
export interface RoadmapCategoryFailure {
  path: VaultPath
  reason: 'not-found' | 'changed' | 'refused'
}

async function moveAll(
  fs: VaultFS,
  paths: readonly VaultPath[],
  from: string,
  to: string | null,
): Promise<RoadmapCategoryFailure[]> {
  const failed: RoadmapCategoryFailure[] = []
  for (const path of paths) {
    const result = await writeRoadmapCategory(fs, path, to, { expect: from })
    if (!result.ok) failed.push({ path, reason: result.reason })
  }
  return failed
}

/**
 * Renames a category: in the list (when it is there), then on the `category` line of each roadmap
 * in `paths` that is still in it. Roadmaps that could not be written (changed elsewhere, moved,
 * a frontmatter that cannot be edited line by line) are reported and keep their category.
 * Throws RoadmapCategoryError before writing any roadmap when the list cannot take the new name.
 */
export async function renameRoadmapCategory(
  fs: VaultFS,
  paths: readonly VaultPath[],
  from: string,
  to: string,
): Promise<{ list: RoadmapCategoryList; failed: RoadmapCategoryFailure[] }> {
  const list = await changeRoadmapCategories(fs, { op: 'rename', from, to })
  return { list, failed: await moveAll(fs, paths, from, validName(to)) }
}

/**
 * Removes a category: from the list, and from each roadmap in `paths` still in it (they go to
 * "Sem categoria"; no roadmap is removed). Failures are reported as renameRoadmapCategory's.
 */
export async function removeRoadmapCategory(
  fs: VaultFS,
  paths: readonly VaultPath[],
  name: string,
): Promise<{ list: RoadmapCategoryList; failed: RoadmapCategoryFailure[] }> {
  const list = await changeRoadmapCategories(fs, { op: 'remove', name })
  return { list, failed: await moveAll(fs, paths, name, null) }
}

// ---- grouping ------------------------------------------------------------------------------------

/** A category with its roadmaps, as the list shows it. */
export interface RoadmapCategorySection<T> {
  /** The name as listed, else as the first roadmap spells it. */
  name: string
  /** roadmapCategoryKey(name). */
  key: string
  /** Whether the settings list names it (else some roadmap does). */
  listed: boolean
  items: T[]
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/**
 * The sections of the list: the listed categories in their order (empty ones included), then the
 * categories only roadmaps name, by name; and the roadmaps without a category apart. Items keep
 * the order given within each section.
 */
export function groupByRoadmapCategory<T>(
  items: readonly T[],
  categoryOf: (item: T) => string | undefined,
  listed: readonly string[],
): { sections: RoadmapCategorySection<T>[]; uncategorized: T[] } {
  const sections: RoadmapCategorySection<T>[] = []
  const byKey = new Map<string, RoadmapCategorySection<T>>()
  for (const name of listed) {
    const key = roadmapCategoryKey(name)
    if (byKey.has(key)) continue
    const section = { name, key, listed: true, items: [] }
    byKey.set(key, section)
    sections.push(section)
  }
  const unlisted: RoadmapCategorySection<T>[] = []
  const uncategorized: T[] = []
  for (const item of items) {
    const name = categoryOf(item)
    if (name === undefined) {
      uncategorized.push(item)
      continue
    }
    const key = roadmapCategoryKey(name)
    let section = byKey.get(key)
    if (section === undefined) {
      section = { name, key, listed: false, items: [] }
      byKey.set(key, section)
      unlisted.push(section)
    }
    section.items.push(item)
  }
  unlisted.sort((a, b) => collator.compare(a.name, b.name))
  return { sections: [...sections, ...unlisted], uncategorized }
}
