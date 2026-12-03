import { isVaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { COURSE_FILE } from './course-format'
import { setFrontmatterText, type FrontmatterRefusal } from './frontmatter-edit'
import { joinPath, normalizePath } from './paths'

// A course's optional category: `category: Backend/Python` in its course.md, a path of names from
// the widest to the narrowest. Pure text rules, no YAML library: page code reads and writes it.

export const CATEGORY_FIELD = 'category'
export const CATEGORY_SEPARATOR = '/'

export const CATEGORY_LIMITS = {
  /** Names in one category path ('Backend/Python' has 2). */
  maxDepth: 4,
  maxNameLength: 60,
} as const

/** Letters, marks, digits, spaces and the punctuation names of subjects use; no '/' or controls. */
const NAME = /^[\p{L}\p{M}\p{N} .,+#&()'’-]+$/u

function cleanName(name: string): string {
  return name.replace(/\s+/gu, ' ').trim()
}

/**
 * The names of a category written as text ('Backend/Python' → ['Backend', 'Python']), with spaces
 * around each name collapsed; null when it is not one: not text, empty, an empty name between
 * slashes, more than CATEGORY_LIMITS.maxDepth names, a name too long or with characters outside
 * the ones names use.
 */
export function parseCourseCategory(value: unknown): string[] | null {
  if (typeof value !== 'string') return null
  const names = value.split(CATEGORY_SEPARATOR).map(cleanName)
  if (names.length > CATEGORY_LIMITS.maxDepth) return null
  for (const name of names) {
    if (name === '' || name.length > CATEGORY_LIMITS.maxNameLength || !NAME.test(name)) return null
  }
  return names
}

/** The text a category is written as: its names joined by '/'. */
export function formatCourseCategory(names: readonly string[]): string {
  return names.join(CATEGORY_SEPARATOR)
}

/** The key two spellings of a name share ('python' and 'Python' are one category). */
export function categoryKey(names: readonly string[]): string {
  return names.map((name) => name.toLocaleLowerCase('pt-BR')).join(CATEGORY_SEPARATOR)
}

/** Whether `names` is `prefix` or below it, compared by categoryKey. */
export function isInCategory(names: readonly string[], prefix: readonly string[]): boolean {
  if (prefix.length > names.length) return false
  return categoryKey(names.slice(0, prefix.length)) === categoryKey(prefix)
}

/**
 * The text of a course.md with its category set to `names`, or removed (null), changing only the
 * `category` line of the frontmatter (see setFrontmatterText); refused when that line cannot be
 * edited on its own.
 */
export function withCourseCategory(
  text: string,
  names: readonly string[] | null,
): { ok: true; text: string; changed: boolean } | { ok: false; reason: FrontmatterRefusal } {
  return setFrontmatterText(
    text,
    CATEGORY_FIELD,
    names === null ? null : formatCourseCategory(names),
  )
}

export type CategoryWriteResult =
  | { ok: true; changed: boolean }
  /**
   * not-found: no such file; changed: it changed while being written (nothing was written);
   * refused: its frontmatter cannot be edited line by line (see FrontmatterRefusal).
   */
  | { ok: false; reason: 'not-found' | 'changed' | 'refused' }

/**
 * Sets the category of the course in `dir` ('courses/<folder>'): reads its course.md, changes only
 * the `category` line and writes it back if it is still what was read. Other storage errors throw.
 */
export async function writeCourseCategory(
  fs: VaultFS,
  dir: VaultPath,
  names: readonly string[] | null,
): Promise<CategoryWriteResult> {
  if (names !== null && parseCourseCategory(formatCourseCategory(names)) === null) {
    throw new TypeError(`not a category: ${formatCourseCategory(names)}`)
  }
  return writeCategoryLine(
    fs,
    joinPath(normalizePath(dir), COURSE_FILE),
    names === null ? null : formatCourseCategory(names),
  )
}

/**
 * Sets the `category` line of the note at `path` to `value` (removed for null): reads it, changes
 * only that line and writes it back if it is still what was read. `check` sees the text read and
 * may refuse the write as 'changed' (the category is no longer what the caller saw). Other storage
 * errors throw.
 */
export async function writeCategoryLine(
  fs: VaultFS,
  path: VaultPath,
  value: string | null,
  check?: (text: string) => boolean,
): Promise<CategoryWriteResult> {
  let read: { text: string; stat: Stat }
  try {
    read = await fs.readText(path)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return { ok: false, reason: 'not-found' }
    throw error
  }
  if (check !== undefined && !check(read.text)) return { ok: false, reason: 'changed' }
  const edited = setFrontmatterText(read.text, CATEGORY_FIELD, value)
  if (!edited.ok) return { ok: false, reason: 'refused' }
  if (!edited.changed) return { ok: true, changed: false }
  try {
    await fs.write(path, edited.text, { ifUnchanged: read.stat })
  } catch (error) {
    if (isVaultFsError(error, 'changed')) return { ok: false, reason: 'changed' }
    if (isVaultFsError(error, 'not-found')) return { ok: false, reason: 'not-found' }
    throw error
  }
  return { ok: true, changed: true }
}

/** A category with what is filed right in it and its narrower categories. */
export interface CategoryNode<T> {
  /** Its names, widest first, as first spelled; [] for the top. */
  names: string[]
  /** categoryKey(names). */
  key: string
  /** Narrower categories, by name. */
  children: CategoryNode<T>[]
  /** What is filed right here, in the order given. */
  items: T[]
  /** Items here and below. */
  total: number
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/**
 * The categories of `items` as a tree (names compared without case, the first spelling kept),
 * and the items without a category apart.
 */
export function categoryTree<T>(
  items: readonly T[],
  namesOf: (item: T) => readonly string[] | undefined,
): { root: CategoryNode<T>; uncategorized: T[] } {
  const root: CategoryNode<T> = { names: [], key: '', children: [], items: [], total: 0 }
  const nodes = new Map<string, CategoryNode<T>>([['', root]])
  const uncategorized: T[] = []
  for (const item of items) {
    const names = namesOf(item)
    if (names === undefined || names.length === 0) {
      uncategorized.push(item)
      continue
    }
    let node = root
    root.total++
    for (let depth = 1; depth <= names.length; depth++) {
      const key = categoryKey(names.slice(0, depth))
      let child = nodes.get(key)
      if (child === undefined) {
        child = {
          names: [...node.names, names[depth - 1] ?? ''],
          key,
          children: [],
          items: [],
          total: 0,
        }
        nodes.set(key, child)
        node.children.push(child)
      }
      child.total++
      node = child
    }
    node.items.push(item)
  }
  const sort = (node: CategoryNode<T>) => {
    node.children.sort((a, b) => collator.compare(a.names.at(-1) ?? '', b.names.at(-1) ?? ''))
    node.children.forEach(sort)
  }
  sort(root)
  return { root, uncategorized }
}

/** The node of `names` in a tree from categoryTree, or null. */
export function findCategory<T>(
  root: CategoryNode<T>,
  names: readonly string[],
): CategoryNode<T> | null {
  const key = categoryKey(names)
  let node: CategoryNode<T> | undefined = root
  while (node !== undefined && node.key !== key) {
    const at: CategoryNode<T> = node
    node = at.children.find((child) => key === child.key || key.startsWith(`${child.key}/`))
  }
  return node ?? null
}

/** Every item of a node and below it: its own first, then each narrower category's in order. */
export function itemsBelow<T>(node: CategoryNode<T>): T[] {
  return [...node.items, ...node.children.flatMap(itemsBelow)]
}
