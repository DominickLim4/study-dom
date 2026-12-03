import { ulid } from 'ulid'
import { stringify } from 'yaml'
import { z } from 'zod'
import {
  VaultFsError,
  isVaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { frontmatterFields, ownField, readFrontmatter } from './indexer/frontmatter'
import { createWithUniqueName, folderName, splitExtension } from './names'
import { splitFrontmatter } from './notes'
import { createPlannedFolder, type FolderPlan, type PlannedFile } from './planned'
import { basename, joinPath, normalizePath, pathKey } from './paths'
import { strings } from './strings'

// A problem is a folder: problems/<slug>/problem.md (statement and notes, a note like any other),
// tests.json (the cases) and solutions/<name>.<js|ts|py>. Its identity is the `id` in problem.md.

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

const MAX_TITLE_LENGTH = 200
const MAX_LABELS = 100
const MAX_LABEL_LENGTH = 100
const MAX_SOURCE_LENGTH = 2048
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

// ---- problem.md ------------------------------------------------------------------------------

/** A field of problem.md that is missing or could not be used; the rest is read anyway. */
export interface ProblemIssue {
  field:
    | 'file'
    | 'frontmatter'
    | 'type'
    | 'id'
    | 'title'
    | 'difficulty'
    | 'topics'
    | 'patterns'
    | 'source'
  message: string
}

/** What could be read from the frontmatter of a problem.md. */
export interface ProblemFacts {
  id?: string
  title?: string
  difficulty?: Difficulty
  topics: string[]
  patterns: string[]
  /** An http(s) link to where the problem comes from. */
  source?: string
  issues: ProblemIssue[]
}

function cleanText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim()
}

function readLabels(
  value: unknown,
  field: 'topics' | 'patterns',
  issues: ProblemIssue[],
): string[] {
  if (value === undefined || value === null) return []
  const items: unknown[] = Array.isArray(value) ? value : [value]
  const labels: string[] = []
  const seen = new Set<string>()
  let unusable = false
  for (const item of items) {
    const text =
      typeof item === 'string' ? cleanText(item) : typeof item === 'number' ? String(item) : null
    if (text === null || text === '' || text.length > MAX_LABEL_LENGTH) {
      unusable = true
      continue
    }
    const key = text.toLowerCase()
    if (seen.has(key)) continue
    if (labels.length === MAX_LABELS) {
      issues.push({
        field,
        message: `more than ${String(MAX_LABELS)} items; the rest are left out`,
      })
      return labels
    }
    seen.add(key)
    labels.push(text)
  }
  if (unusable) issues.push({ field, message: 'some items are not short pieces of text' })
  return labels
}

function isWebLink(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * What a problem's frontmatter says, field by field (Q5): a field missing or of the wrong kind is
 * reported in `issues` and left out; nothing here throws on what the file holds. Missing `title`,
 * `difficulty`, `topics`, `patterns` and `source` are normal; missing `type` and `id` are issues.
 */
export function readProblemFrontmatter(raw: string | null): ProblemFacts {
  const facts: ProblemFacts = { topics: [], patterns: [], issues: [] }
  const issues = facts.issues
  const fields = frontmatterFields(raw)
  if ('problem' in fields) {
    issues.push({ field: 'frontmatter', message: fields.problem })
    return facts
  }
  const { data } = fields

  const type = ownField(data, 'type')
  if (type === undefined) issues.push({ field: 'type', message: 'no "type: problem"' })
  else if (type !== 'problem') issues.push({ field: 'type', message: 'type is not "problem"' })

  const id = readFrontmatter(raw).id
  if (id === undefined) {
    const present = ownField(data, 'id') !== undefined
    issues.push({ field: 'id', message: present ? 'the id is not usable text' : 'no id' })
  } else {
    facts.id = id
  }

  const title = ownField(data, 'title')
  if (typeof title === 'string' && cleanText(title) !== '') {
    facts.title = cleanText(title).slice(0, MAX_TITLE_LENGTH)
  } else if (title !== undefined && title !== null) {
    issues.push({ field: 'title', message: 'the title is not text' })
  }

  const difficulty = ownField(data, 'difficulty')
  const level = typeof difficulty === 'string' ? difficulty.trim().toLowerCase() : null
  if ((DIFFICULTIES as readonly (string | null)[]).includes(level)) {
    facts.difficulty = level as Difficulty
  } else if (difficulty !== undefined && difficulty !== null) {
    issues.push({ field: 'difficulty', message: 'difficulty is not easy, medium or hard' })
  }

  facts.topics = readLabels(ownField(data, 'topics'), 'topics', issues)
  facts.patterns = readLabels(ownField(data, 'patterns'), 'patterns', issues)

  const source = ownField(data, 'source')
  if (typeof source === 'string' && source.trim() === '') {
    // An empty source is the same as none.
  } else if (
    typeof source === 'string' &&
    source.trim().length <= MAX_SOURCE_LENGTH &&
    isWebLink(source.trim())
  ) {
    facts.source = source.trim()
  } else if (source !== undefined && source !== null) {
    issues.push({ field: 'source', message: 'source is not an http(s) link' })
  }
  return facts
}

export interface ProblemFiles {
  /** 'problems/<slug>' */
  dir: VaultPath
  /** 'problems/<slug>/problem.md' */
  path: VaultPath
  tests: VaultPath
  solutions: VaultPath
}

export function problemFiles(dir: VaultPath): ProblemFiles {
  const folder = normalizePath(dir)
  return {
    dir: folder,
    path: joinPath(folder, PROBLEM_FILE),
    tests: joinPath(folder, TESTS_FILE),
    solutions: joinPath(folder, SOLUTIONS_DIR),
  }
}

export interface Problem extends ProblemFacts {
  dir: VaultPath
  path: VaultPath
  /** The stat of the problem.md these facts were read from. */
  stat: Stat
}

/**
 * Reads the facts of the problem in `dir` from its problem.md. Throws VaultFsError('not-found')
 * when there is no problem.md; a problem.md that is not UTF-8 text gives a 'file' issue.
 */
export async function readProblem(fs: VaultFS, dir: VaultPath): Promise<Problem> {
  const files = problemFiles(dir)
  const { bytes, stat } = await fs.readBytes(files.path)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return {
      dir: files.dir,
      path: files.path,
      stat,
      topics: [],
      patterns: [],
      issues: [{ field: 'file', message: 'problem.md is not UTF-8 text' }],
    }
  }
  return {
    dir: files.dir,
    path: files.path,
    stat,
    ...readProblemFrontmatter(splitFrontmatter(text).frontmatterRaw),
  }
}

export interface NewProblem {
  title: string
  difficulty?: Difficulty
  topics?: readonly string[]
  patterns?: readonly string[]
  source?: string
  /** The function the cases call; from the title when absent (see entryFromTitle). */
  entry?: string
  /** The statement, as Markdown, written under the statement heading. */
  statement?: string
  /** The first cases; their ids are given in order ('c1', 'c2'…). */
  cases?: readonly { name?: string; args: JsonValue[]; expected: JsonValue }[]
  /** A first solution file in this language, defining the entry. */
  lang?: SolutionLang
}

/** A problem ready to be written: exactly the folder and files createPlannedFolder will make. */
export interface ProblemPlan {
  plan: FolderPlan
  id: string
  entry: string
}

export interface CreatedProblem extends ProblemFiles {
  id: string
  entry: string
}

/** A value given to a problem function that the vault cannot store as asked. */
export class ProblemInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProblemInputError'
  }
}

function inputLabels(
  values: readonly string[] | undefined,
  field: 'topics' | 'patterns',
): string[] {
  const issues: ProblemIssue[] = []
  const labels = readLabels(values ?? [], field, issues)
  if (issues.length > 0) throw new ProblemInputError(`${field}: ${issues[0]?.message ?? ''}`)
  return labels
}

function problemText(input: NewProblem, id: string, now: Date): string {
  const title = cleanText(input.title).slice(0, MAX_TITLE_LENGTH)
  const fields: Record<string, unknown> = {
    type: 'problem',
    id,
    created: now.toISOString(),
    title,
  }
  if (input.difficulty !== undefined) {
    if (!DIFFICULTIES.includes(input.difficulty)) {
      throw new ProblemInputError('difficulty is not easy, medium or hard')
    }
    fields['difficulty'] = input.difficulty
  }
  fields['topics'] = inputLabels(input.topics, 'topics')
  fields['patterns'] = inputLabels(input.patterns, 'patterns')
  if (input.source !== undefined && input.source.trim() !== '') {
    const source = input.source.trim()
    if (source.length > MAX_SOURCE_LENGTH || !isWebLink(source)) {
      throw new ProblemInputError('source is not an http(s) link')
    }
    fields['source'] = source
  }
  const yaml = stringify(fields, { lineWidth: 0 })
  const statement = (input.statement ?? '').replace(/\r\n?/gu, '\n').trim()
  const section = statement === '' ? '' : `${statement}\n\n`
  return `---\n${yaml}---\n## ${strings.statementHeading}\n\n${section}## ${strings.problemNotesHeading}\n`
}

function testsOf(input: NewProblem, entry: string): string {
  const tests = {
    v: TESTS_VERSION,
    entry,
    cases: (input.cases ?? []).map((item, index) => {
      const name = item.name?.trim() ?? ''
      return {
        id: `c${String(index + 1)}`,
        ...(name === '' ? {} : { name }),
        args: item.args,
        expected: item.expected,
      }
    }),
  }
  const checked = parseTests(tests)
  if (!checked.ok) {
    const [problem] = checked.problems
    throw new ProblemInputError(`tests: ${problem?.where ?? ''} ${problem?.message ?? ''}`.trim())
  }
  const text = testsText(checked.tests)
  if (new TextEncoder().encode(text).length > TESTS_LIMITS.maxBytes) {
    throw new ProblemInputError(`tests: larger than ${String(TESTS_LIMITS.maxBytes)} bytes`)
  }
  return text
}

/**
 * The folder and files of a new problem, without writing anything: 'problem.md' (frontmatter
 * `type: problem`, a new `id`, the given fields; a body with the statement section, holding the
 * statement when there is one, and a notes section), 'tests.json' with the entry and the cases,
 * and, with `lang`, a first solution that defines the entry. The folder is the title as a folder
 * name (folderName). Throws VaultFsError('invalid-path') for a title with no usable character,
 * ProblemInputError for an unusable field.
 */
export function planProblem(input: NewProblem, now: Date = new Date()): ProblemPlan {
  const slug = folderName(input.title)
  if (slug === null) {
    throw new VaultFsError('invalid-path', PROBLEMS_DIR, {
      detail: 'the title has no character a folder name can hold',
    })
  }
  const entry = input.entry ?? entryFromTitle(input.title)
  if (!isValidEntry(entry)) {
    throw new ProblemInputError(
      `"${entry}" cannot name a function in JavaScript, TypeScript and Python`,
    )
  }
  if (input.lang !== undefined && !SOLUTION_LANGS.includes(input.lang)) {
    throw new ProblemInputError(`unknown language "${input.lang}"`)
  }
  const id = ulid(now.getTime())
  const files: PlannedFile[] = [
    { name: PROBLEM_FILE, text: problemText(input, id, now) },
    { name: TESTS_FILE, text: testsOf(input, entry) },
  ]
  if (input.lang !== undefined) {
    files.push({
      name: `${SOLUTIONS_DIR}/${strings.solution}.${input.lang}`,
      text: solutionStub(input.lang, entry),
    })
  }
  return { plan: { parent: PROBLEMS_DIR, stem: slug, files }, id, entry }
}

/**
 * Creates a problem planned by planProblem, exactly as planned, in the first free folder: the
 * folder is numbered when its name is taken; writing problem.md with `ifUnchanged: null` is what
 * claims it, so two tabs creating the same title get two folders. If tests.json cannot be written
 * the problem exists without it (readTests says 'missing') and the error is thrown.
 */
export async function createPlannedProblem(
  fs: VaultFS,
  planned: ProblemPlan,
): Promise<CreatedProblem & { written: VaultPath[] }> {
  const created = await createPlannedFolder(fs, planned.plan)
  return {
    ...problemFiles(created.dir),
    id: planned.id,
    entry: planned.entry,
    written: created.written,
  }
}

/**
 * Creates 'problems/<slug>/problem.md' and 'tests.json' (and a solution with `lang`): planProblem
 * then createPlannedProblem. Without statement, cases and lang: an empty statement section,
 * tests.json without cases and no solution yet.
 */
export async function createProblem(
  fs: VaultFS,
  input: NewProblem,
  now: Date = new Date(),
): Promise<CreatedProblem> {
  const created = await createPlannedProblem(fs, planProblem(input, now))
  return {
    dir: created.dir,
    path: created.path,
    tests: created.tests,
    solutions: created.solutions,
    id: created.id,
    entry: created.entry,
  }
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

const jsonValue = z.custom<JsonValue>((value) => isJsonValue(value), {
  error: `not a JSON value (or nested deeper than ${String(TESTS_LIMITS.maxDepth)})`,
})

const caseSchema = z.looseObject({
  id: z.string().min(1).max(TESTS_LIMITS.maxIdLength),
  name: z.string().max(TESTS_LIMITS.maxNameLength).optional(),
  args: z.array(jsonValue).max(TESTS_LIMITS.maxArgs),
  expected: jsonValue,
})

const testsSchema = z
  .looseObject({
    v: z.literal(TESTS_VERSION),
    entry: z.string().refine(isValidEntry, {
      error: 'not a function name JavaScript, TypeScript and Python all accept',
    }),
    cases: z.array(caseSchema).max(TESTS_LIMITS.maxCases),
  })
  .superRefine((tests, context) => {
    const seen = new Set<string>()
    tests.cases.forEach((testCase, index) => {
      if (seen.has(testCase.id)) {
        context.addIssue({
          code: 'custom',
          path: ['cases', index, 'id'],
          message: `the id "${testCase.id}" is used by another case`,
        })
      }
      seen.add(testCase.id)
    })
  })

export type TestCase = z.infer<typeof caseSchema>
export type ProblemTests = z.infer<typeof testsSchema>

/**
 * Why tests.json cannot be used. `version`: written by a newer version of the app; `size`,
 * `encoding`, `json`: the file is not readable JSON within the limits; `shape`: readable but not
 * the format (`where` says which field, as 'cases.2.id').
 */
export interface TestsProblem {
  code: 'size' | 'encoding' | 'json' | 'version' | 'shape'
  where: string
  message: string
}

export type TestsRead =
  | { status: 'ok'; tests: ProblemTests; text: string; stat: Stat }
  | { status: 'invalid'; problems: TestsProblem[]; text: string | null; stat: Stat }
  | { status: 'missing' }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Checks parsed tests.json content; never throws. */
export function parseTests(
  value: unknown,
): { ok: true; tests: ProblemTests } | { ok: false; problems: TestsProblem[] } {
  try {
    if (isPlainObject(value) && typeof value['v'] === 'number' && value['v'] > TESTS_VERSION) {
      return {
        ok: false,
        problems: [
          { code: 'version', where: 'v', message: 'written by a newer version of the app' },
        ],
      }
    }
    const parsed = testsSchema.safeParse(value)
    if (parsed.success) return { ok: true, tests: parsed.data }
    return {
      ok: false,
      problems: parsed.error.issues.map((issue) => ({
        code: 'shape',
        where: issue.path.map(String).join('.'),
        message: issue.message,
      })),
    }
  } catch (error) {
    // Nothing in the checks should throw; if anything does, the content is still just invalid.
    return {
      ok: false,
      problems: [
        {
          code: 'shape',
          where: '',
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    }
  }
}

/** tests.json as the app writes it: two-space indentation, LF, one line break at the end. */
export function testsText(tests: ProblemTests): string {
  return `${JSON.stringify(tests, null, 2)}\n`
}

function invalid(stat: Stat, text: string | null, problem: TestsProblem): TestsRead {
  return { status: 'invalid', problems: [problem], text, stat }
}

/**
 * Reads and checks the tests.json of the problem in `dir`. Bad content of any kind (too large, not
 * UTF-8, not JSON, too deeply nested, a newer version, the wrong shape) is returned as 'invalid'
 * with what is wrong, never thrown (Q5); a missing file is 'missing'. Storage errors are thrown.
 */
export async function readTests(fs: VaultFS, dir: VaultPath): Promise<TestsRead> {
  const path = problemFiles(dir).tests
  let read: { bytes: Uint8Array; stat: Stat }
  try {
    read = await fs.readBytes(path)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return { status: 'missing' }
    throw error
  }
  const { bytes, stat } = read
  if (bytes.length > TESTS_LIMITS.maxBytes) {
    return invalid(stat, null, {
      code: 'size',
      where: '',
      message: `larger than ${String(TESTS_LIMITS.maxBytes)} bytes`,
    })
  }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return invalid(stat, null, { code: 'encoding', where: '', message: 'not UTF-8 text' })
  }
  let value: unknown
  try {
    value = JSON.parse(text.startsWith('\uFEFF') ? text.slice(1) : text)
  } catch (error) {
    return invalid(stat, text, {
      code: 'json',
      where: '',
      message: error instanceof Error ? error.message : String(error),
    })
  }
  const parsed = parseTests(value)
  return parsed.ok
    ? { status: 'ok', tests: parsed.tests, text, stat }
    : { status: 'invalid', problems: parsed.problems, text, stat }
}

export type TestsSaveResult =
  | { status: 'saved'; stat: Stat; text: string; tests: ProblemTests }
  /** tests.json changed since `base` was read; nothing was written. `current` is what it holds. */
  | { status: 'conflict'; current: TestsRead }
  /** tests.json (or its folder) is gone or something else took its place; nothing was written. */
  | { status: 'missing' }

/**
 * Saves `tests` as the tests.json of the problem in `dir`, only if the file is still what `base`
 * describes (the text and stat it was read with), or, with `base` null, only if there is none.
 * Writes nothing when the text would not change. Throws ProblemInputError if `tests` is not valid
 * or is too large.
 */
export async function saveTests(
  fs: VaultFS,
  dir: VaultPath,
  tests: ProblemTests,
  base: { text: string | null; stat: Stat } | null,
): Promise<TestsSaveResult> {
  const checked = parseTests(tests)
  if (!checked.ok) {
    const [problem] = checked.problems
    throw new ProblemInputError(`tests: ${problem?.where ?? ''} ${problem?.message ?? ''}`.trim())
  }
  const text = testsText(checked.tests)
  if (new TextEncoder().encode(text).length > TESTS_LIMITS.maxBytes) {
    throw new ProblemInputError(`tests: larger than ${String(TESTS_LIMITS.maxBytes)} bytes`)
  }
  if (base !== null && base.text === text) {
    return { status: 'saved', stat: base.stat, text, tests: checked.tests }
  }
  const path = problemFiles(dir).tests
  try {
    const stat = await fs.write(path, text, { ifUnchanged: base?.stat ?? null })
    return { status: 'saved', stat, text, tests: checked.tests }
  } catch (error) {
    if (!isVaultFsError(error)) throw error
    // With a base, 'exists' means a folder took the path or a file took the place of a parent.
    if (error.code === 'exists' && (base !== null || error.path !== path))
      return { status: 'missing' }
    if (error.code !== 'changed' && error.code !== 'exists') throw error
  }
  const current = await readTests(fs, dir)
  if (current.status === 'missing') return { status: 'missing' }
  if (current.text === text) {
    return { status: 'saved', stat: current.stat, text, tests: checked.tests }
  }
  return { status: 'conflict', current }
}

// ---- solutions -------------------------------------------------------------------------------

export interface SolutionFile {
  path: VaultPath
  /** The file name, extension included. */
  name: string
  lang: SolutionLang
}

/** The solution files of the problem in `dir`, by name; other files in solutions/ are ignored. */
export async function listSolutions(fs: VaultFS, dir: VaultPath): Promise<SolutionFile[]> {
  const folder = problemFiles(dir).solutions
  let entries
  try {
    entries = await fs.list(folder)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return []
    throw error
  }
  const files: SolutionFile[] = []
  for (const entry of entries) {
    const lang = solutionLang(entry.path)
    if (entry.kind === 'file' && lang !== null) {
      files.push({ path: entry.path, name: basename(entry.path), lang })
    }
  }
  return files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** A starting file that defines `entry`, returning nothing useful yet. */
export function solutionStub(lang: SolutionLang, entry: string): string {
  switch (lang) {
    case 'js':
      return `function ${entry}(...args) {\n  return null\n}\n`
    case 'ts':
      return `function ${entry}(...args: unknown[]): unknown {\n  return null\n}\n`
    case 'py':
      return `def ${entry}(*args):\n    return None\n`
  }
}

/**
 * Creates 'solutions/<name>.<lang>' in the problem folder `dir` with a stub that defines `entry`,
 * numbered when the name is taken ('solucao 2.py'). `name` follows the folder name rules; when
 * nothing of it is usable the default name is used.
 */
export async function createSolution(
  fs: VaultFS,
  dir: VaultPath,
  lang: SolutionLang,
  entry: string,
  name: string = strings.solution,
): Promise<SolutionFile & { stat: Stat }> {
  if (!SOLUTION_LANGS.includes(lang)) throw new ProblemInputError(`unknown language "${lang}"`)
  if (!isValidEntry(entry)) {
    throw new ProblemInputError(
      `"${entry}" cannot name a function in JavaScript, TypeScript and Python`,
    )
  }
  const stem = folderName(name) ?? strings.solution
  const text = solutionStub(lang, entry)
  return createWithUniqueName(
    fs,
    problemFiles(dir).solutions,
    { stem, ext: `.${lang}` },
    async (path) => {
      const stat = await fs.write(path, text, { ifUnchanged: null })
      return { path, name: basename(path), lang, stat }
    },
  )
}
