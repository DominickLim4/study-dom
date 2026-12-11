import type { VaultPath } from '@/platform/types'
import { splitExtension } from './names'
import { pathKey } from './paths'

// The names, limits and checks of a problem's files that need neither YAML nor a schema library:
// what page code loaded first may use (the file tree, the addresses of Problemas' places) without
// bringing the reading and writing of problem.md and tests.json (problems.ts) into the first load.

export const PROBLEMS_DIR = 'problems'
export const PROBLEM_FILE = 'problem.md'
export const TESTS_FILE = 'tests.json'
export const SOLUTIONS_DIR = 'solutions'
export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const
export const SOLUTION_LANGS = ['js', 'ts', 'py'] as const
export const TESTS_VERSION = 1

export type Difficulty = (typeof DIFFICULTIES)[number]
export type SolutionLang = (typeof SOLUTION_LANGS)[number]

/** Bounds on tests.json, far above what a person writes by hand. */
export const TESTS_LIMITS = {
  /** The whole file, in UTF-8 bytes. */
  maxBytes: 1024 * 1024,
  maxCases: 1000,
  maxArgs: 64,
  /** Nesting of arrays and objects in one value. */
  maxDepth: 64,
  maxIdLength: 64,
  maxNameLength: 200,
  maxEntryLength: 64,
} as const

const DEFAULT_ENTRY = 'solve'

// ---- paths -----------------------------------------------------------------------------------

/** True for 'problems/<one folder>/problem.md', compared as the vault compares names. */
export function isProblemPath(path: VaultPath): boolean {
  const parts = path.split('/')
  return (
    parts.length === 3 &&
    pathKey(parts[0] ?? '') === PROBLEMS_DIR &&
    pathKey(parts[2] ?? '') === PROBLEM_FILE
  )
}

/** The language of a solution file from its extension, or null for any other file. */
export function solutionLang(name: string): SolutionLang | null {
  const ext = splitExtension(name).ext.toLowerCase().slice(1)
  return (SOLUTION_LANGS as readonly string[]).includes(ext) ? (ext as SolutionLang) : null
}

/** 'problems/<slug>' for a path inside a problem folder (not the folder itself), else null. */
export function problemDirOf(path: VaultPath): VaultPath | null {
  const parts = path.split('/')
  if (parts.length < 3 || pathKey(parts[0] ?? '') !== PROBLEMS_DIR) return null
  return parts.slice(0, 2).join('/')
}

// ---- entry names -----------------------------------------------------------------------------

// Words that cannot name a function in JavaScript (strict mode), TypeScript or Python.
const RESERVED = new Set(
  [
    // JavaScript and TypeScript, strict mode included
    'arguments break case catch class const continue debugger default delete do else enum eval',
    'export extends false finally for function if implements import in instanceof interface let',
    'new null package private protected public return static super switch this throw true try',
    'typeof var void while with yield await',
    // Python
    'False None True and as assert async def del elif except from global is lambda nonlocal not',
    'or pass raise',
  ]
    .join(' ')
    .split(' '),
)

/** A name every supported language accepts for a function: ASCII letters, digits and '_'. */
export function isValidEntry(name: string): boolean {
  return (
    name.length <= TESTS_LIMITS.maxEntryLength &&
    /^[A-Za-z_][A-Za-z0-9_]*$/u.test(name) &&
    !RESERVED.has(name)
  )
}

/** 'Two Sum' → 'twoSum'; 'solve' when the title gives no usable identifier. */
export function entryFromTitle(title: string): string {
  const words = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^A-Za-z0-9]+/u)
    .filter((word) => word !== '')
  const name = words
    .map((word, index) =>
      index === 0
        ? word.charAt(0).toLowerCase() + word.slice(1)
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join('')
    .slice(0, TESTS_LIMITS.maxEntryLength)
  return isValidEntry(name) ? name : DEFAULT_ENTRY
}

// ---- tests.json ------------------------------------------------------------------------------

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

/**
 * True for a value JSON holds exactly: null, booleans, finite numbers, strings, arrays and plain
 * objects of those, nested at most `maxDepth` deep. Iterative, so depth never overflows the stack.
 */
export function isJsonValue(value: unknown, maxDepth: number = TESTS_LIMITS.maxDepth): boolean {
  const stack: [unknown, number][] = [[value, 0]]
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const [current, depth] = item
    if (current === null || typeof current === 'boolean' || typeof current === 'string') continue
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) return false
      continue
    }
    if (typeof current !== 'object' || depth >= maxDepth) return false
    if (Array.isArray(current)) {
      for (const child of current as unknown[]) stack.push([child, depth + 1])
      continue
    }
    const prototype: unknown = Object.getPrototypeOf(current)
    if (prototype !== Object.prototype && prototype !== null) return false
    for (const child of Object.values(current)) stack.push([child, depth + 1])
  }
  return true
}
