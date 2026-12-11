import type { Place } from '@/kernel'
import type { VaultPath } from '@/platform/types'
import { DIFFICULTIES, normalizePath, pathKey, type Difficulty } from '@/vault'

// Where Problemas sends the person, as places, and how its addresses read below '#/problems': the
// list ('?topico=…&dificuldade=…', in this order) or a problem's workspace ('/<its folder>').
// Light: the first load carries it.

export const PROBLEMS_ID = 'problems'

/** Problemas' folder: one folder per problem, its statement in '<folder>/problem.md'. */
export const PROBLEMS_FOLDER = 'problems'

/** A problem's statement, inside its folder. */
export const STATEMENT_FILE = 'problem.md'

const TOPIC_PARAM = 'topico'
const DIFFICULTY_PARAM = 'dificuldade'
const MAX_TOPIC_LENGTH = 100

/** Where Problemas is shown: the list (filtered by a topic or a difficulty), or one problem. */
export type ProblemsLocation =
  | { kind: 'list'; topic?: string; difficulty?: Difficulty }
  /** `dir` is 'problems/<folder>'. */
  | { kind: 'problem'; dir: VaultPath }

const LIST: ProblemsLocation = { kind: 'list' }

/** The list from the part after '?': a topic (spaces made one, at most 100) and a difficulty. */
function listOf(query: string): ProblemsLocation {
  const params = new URLSearchParams(query)
  const location: ProblemsLocation = { kind: 'list' }
  const topic = params.get(TOPIC_PARAM)?.replace(/\s+/gu, ' ').trim() ?? ''
  if (topic !== '' && topic.length <= MAX_TOPIC_LENGTH) location.topic = topic
  const difficulty = DIFFICULTIES.find((value) => value === params.get(DIFFICULTY_PARAM))
  if (difficulty !== undefined) location.difficulty = difficulty
  return location
}

/** 'problems/<name>' for one folder's name; null unless it is exactly one folder of problems/. */
function problemDir(name: string): VaultPath | null {
  if (name === '' || name.includes('/')) return null
  try {
    const dir = normalizePath(`${PROBLEMS_FOLDER}/${name}`)
    return dir.split('/').length === 2 ? dir : null
  } catch {
    return null
  }
}

/** Never throws: anything it does not understand is the list. */
export function parseProblems(path: readonly string[], query: string): ProblemsLocation {
  if (path.length === 0) return listOf(query)
  const [name] = path
  const dir = path.length === 1 && name !== undefined ? problemDir(name) : null
  return dir === null ? LIST : { kind: 'problem', dir }
}

export function formatProblems(location: ProblemsLocation): { path: string[]; query: string } {
  if (location.kind === 'problem') {
    return { path: [location.dir.slice(location.dir.indexOf('/') + 1)], query: '' }
  }
  const params = new URLSearchParams()
  if (location.topic !== undefined) params.set(TOPIC_PARAM, location.topic)
  if (location.difficulty !== undefined) params.set(DIFFICULTY_PARAM, location.difficulty)
  return { path: [], query: params.toString() }
}

/** The problem whose statement is at `path` ('problems/<folder>/problem.md'); null otherwise. */
export function problemOfPath(path: VaultPath): ProblemsLocation | null {
  const segments = path.split('/')
  const [, name, file] = segments
  if (segments.length !== 3 || name === undefined || file === undefined) return null
  if (pathKey(file) !== STATEMENT_FILE) return null
  const dir = problemDir(name)
  return dir === null ? null : { kind: 'problem', dir }
}

/** A problem's statement, the note its workspace is about. */
export function statementPath(dir: VaultPath): VaultPath {
  return `${dir}/${STATEMENT_FILE}`
}

export function placeOf(location: ProblemsLocation): Place {
  const { path, query } = formatProblems(location)
  return { name: 'module', module: PROBLEMS_ID, path, query }
}

/** The list, filtered by a topic or a difficulty when given. */
export function listPlace(filters: { topic?: string; difficulty?: Difficulty } = {}): Place {
  return placeOf({ kind: 'list', ...filters })
}

export function problemPlace(dir: VaultPath): Place {
  return placeOf({ kind: 'problem', dir })
}
