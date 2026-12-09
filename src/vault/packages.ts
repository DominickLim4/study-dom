import { isMap, isScalar, parseDocument } from 'yaml'
import { isVaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { extractActivities, type ActivityBlock } from './activities'
import { ACTIVITY_ID_PREFIX } from './activity-format'
import {
  COURSES_DIR,
  COURSE_ASSETS_DIR,
  COURSE_FILE,
  isCoursePath,
  readOutline,
  type OutlineEntry,
} from './course-format'
import { readCourseFrontmatter, readLessonFrontmatter } from './courses'
import { readFrontmatter } from './indexer/frontmatter'
import { isLinkableName, numberedName, splitExtension } from './names'
import { joinFrontmatter, splitFrontmatter } from './notes'
import {
  IMAGE_SIGNATURES,
  PACKAGE_LIMITS,
  hasImageSignature,
  parseBundle,
  type PackageLimits,
} from './package-format'
import {
  basename,
  dirname,
  isSystemClutter,
  isValidName,
  joinPath,
  normalizePath,
  pathKey,
} from './paths'
import {
  PROBLEMS_DIR,
  PROBLEM_FILE,
  SOLUTIONS_DIR,
  TESTS_FILE,
  TESTS_LIMITS,
  parseTests,
  readProblemFrontmatter,
  solutionLang,
} from './problems'
import { ZipFormatError, extractBytes, readZipEntries } from './zip'

// Content packages: courses and problems made elsewhere (by the owner, or generated for them) and
// brought into the vault. Everything is checked before anything is written; a package with any
// problem writes nothing. Importing never overwrites or deletes: every write is a creation
// (`ifUnchanged: null`). Loads the YAML library: page code reaches this module only through
// modules it loads on demand.

export type PackageInput = { kind: 'zip'; bytes: Uint8Array } | { kind: 'text'; text: string }

/**
 * Why a package cannot be imported. `format`: not a readable package; `truncated`: the text has
 * no end line; `empty`, `duplicate`: a file of the text form; `size`, `limit`: above
 * PACKAGE_LIMITS; `path`: a path outside courses/<folder>/ and problems/<folder>/, or not a valid
 * vault path; `type`: a file of a kind packages do not carry there; `encoding`: not UTF-8 text;
 * `content`: the file is not what its format says (`where` names the field); `course`: lessons
 * whose course is neither in the package nor in the vault.
 */
export interface PackageProblem {
  /** The path in the package, or '' for the package as a whole. */
  path: string
  /** 1-based line in the pasted text, for the text form. */
  line?: number
  where?: string
  code:
    | 'format'
    | 'truncated'
    | 'empty'
    | 'duplicate'
    | 'size'
    | 'limit'
    | 'path'
    | 'type'
    | 'encoding'
    | 'content'
    | 'course'
  message: string
}

/** Something left out or worth knowing that does not stop the import. */
export interface PackageNotice {
  path: string
  line?: number
  message: string
}

type Role = 'course' | 'lesson' | 'image' | 'problem' | 'tests' | 'solution'
type Root = typeof COURSES_DIR | typeof PROBLEMS_DIR

interface PackageFile {
  path: VaultPath
  bytes: Uint8Array
  /** Normalized text (LF, no byte order mark) for every file but images. */
  text: string | null
  line?: number
}

interface CheckedFile extends PackageFile {
  role: Role
  /** The file name inside its group: 'course.md', '01-intro.md', 'assets/x.png', 'solutions/a.py'. */
  inner: string
  /** The `course` field of a lesson, as written. */
  course?: string
  outline?: OutlineEntry[]
}

interface Group {
  root: Root
  /** The folder name as the package spells it. */
  folder: string
  files: CheckedFile[]
}

export type ImportOutcome = 'created' | 'skipped' | 'added' | 'beside'

export interface ImportedFile {
  /** The path in the package. */
  from: VaultPath
  /** Where it is (or would be) in the vault. */
  to: VaultPath
  /** created: a new file; skipped: the vault already has exactly this file there; beside: the
   * vault had a different file there, so this one went to a numbered name next to it. */
  outcome: 'created' | 'skipped' | 'beside'
}

/** One course or problem folder of the package and where it went. */
export interface ImportedGroup {
  /** course: a course with its course.md; lessons: lessons for a course already in the vault. */
  kind: 'course' | 'lessons' | 'problem'
  /** 'courses/<folder>' as the package names it. */
  from: VaultPath
  /** The folder in the vault. */
  to: VaultPath
  /**
   * created: a new folder; skipped: the folder already holds exactly these files; added: the same
   * course was there and only files it lacked were added; beside: the folder held something
   * different, so the package went to a new numbered folder next to it (lesson groups: some
   * lessons went to numbered names).
   */
  outcome: ImportOutcome
  files: ImportedFile[]
}

/** An id written into the imported copy because the package's could not be kept. */
export interface IdChange {
  /** The file in the vault. */
  path: VaultPath
  /** 'id', 'course', or the activity: 'activity 2 (line 14)'. */
  where: string
  from?: string
  to: string
  /** missing: none or unusable; repeated: an earlier one in the package or the note has it;
   * taken: another file of the vault has it; course: the lesson now names its course's id. */
  reason: 'missing' | 'repeated' | 'taken' | 'course'
}

export type PackageCheck =
  | { status: 'invalid'; problems: PackageProblem[]; notices: PackageNotice[] }
  /** What importing now would do. */
  | { status: 'ready'; groups: ImportedGroup[]; ids: IdChange[]; notices: PackageNotice[] }

export type ImportResult =
  | { status: 'invalid'; problems: PackageProblem[]; notices: PackageNotice[] }
  | {
      status: 'imported'
      groups: ImportedGroup[]
      ids: IdChange[]
      notices: PackageNotice[]
      /** A write failed: the files before it are in the vault, the rest were not written. */
      failed?: { path: VaultPath; message: string }
    }

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
/** Numbered names tried before giving up on finding a free one. */
const MAX_NUMBER = 1000
const JUNK = /^(?:\.DS_Store|Thumbs\.db|desktop\.ini)$/iu

function normalizeText(text: string): string {
  return (text.startsWith('﻿') ? text.slice(1) : text).replace(/\r\n?/gu, '\n')
}

function isImageName(name: string): boolean {
  return Object.hasOwn(IMAGE_SIGNATURES, splitExtension(name).ext.toLowerCase())
}

// ---- reading the two forms --------------------------------------------------------------------

interface ReadPackage {
  files: PackageFile[]
  problems: PackageProblem[]
  notices: PackageNotice[]
}

function readZip(bytes: Uint8Array, limits: PackageLimits): ReadPackage {
  const read: ReadPackage = { files: [], problems: [], notices: [] }
  const fail = (code: PackageProblem['code'], message: string, path = '') => {
    read.problems.push({ path, code, message })
    return read
  }
  if (bytes.length > limits.maxInputBytes) {
    return fail('size', `the file is larger than ${String(limits.maxInputBytes)} bytes`)
  }
  let entries
  try {
    entries = readZipEntries(bytes, limits.maxFiles * 4 + 16)
  } catch (error) {
    if (!(error instanceof ZipFormatError)) throw error
    const code =
      error.problem === 'unsafe-path' ? 'path' : error.problem === 'too-large' ? 'limit' : 'format'
    return fail(code, error.message)
  }
  const files = entries.filter((entry) => {
    if (entry.kind !== 'file') return false
    const junk = JUNK.test(basename(entry.path)) || entry.path.split('/').some(isSystemClutter)
    if (pathKey(entry.path).startsWith('__macosx/') || junk) {
      read.notices.push({
        path: entry.path,
        message: 'a file the system adds to archives; ignored',
      })
      return false
    }
    return true
  })
  if (files.length > limits.maxFiles) {
    return fail('limit', `more than ${String(limits.maxFiles)} files`)
  }
  let total = 0
  for (const entry of files) {
    const image = isImageName(entry.path)
    const max = image ? limits.maxImageBytes : limits.maxTextBytes
    if (entry.size > max) {
      read.problems.push({
        path: entry.path,
        code: 'size',
        message: `larger than ${String(max)} bytes`,
      })
      continue
    }
    if (total + entry.size > limits.maxTotalBytes) {
      return fail('limit', `more than ${String(limits.maxTotalBytes)} bytes in all`)
    }
    let data: Uint8Array
    try {
      data = extractBytes(bytes, entry)
    } catch (error) {
      if (!(error instanceof ZipFormatError)) throw error
      read.problems.push({ path: entry.path, code: 'format', message: error.message })
      continue
    }
    total += data.length
    if (image) {
      read.files.push({ path: entry.path, bytes: data, text: null })
      continue
    }
    try {
      const text = normalizeText(decoder.decode(data))
      read.files.push({ path: entry.path, bytes: encoder.encode(text), text })
    } catch {
      read.problems.push({ path: entry.path, code: 'encoding', message: 'not UTF-8 text' })
    }
  }
  return read
}

function readText(input: string, limits: PackageLimits): ReadPackage {
  const read: ReadPackage = { files: [], problems: [], notices: [] }
  if (encoder.encode(input).length > limits.maxInputBytes) {
    read.problems.push({
      path: '',
      code: 'size',
      message: `the text is larger than ${String(limits.maxInputBytes)} bytes`,
    })
    return read
  }
  const bundle = parseBundle(input)
  for (const problem of bundle.problems) read.problems.push({ ...problem })
  for (const notice of bundle.notices) read.notices.push({ path: '', ...notice })
  if (bundle.files.length > limits.maxFiles) {
    read.problems.push({
      path: '',
      code: 'limit',
      message: `more than ${String(limits.maxFiles)} files`,
    })
    return read
  }
  let total = 0
  for (const file of bundle.files) {
    const bytes = encoder.encode(file.text)
    total += bytes.length
    if (bytes.length > limits.maxTextBytes) {
      read.problems.push({
        path: file.path,
        line: file.line,
        code: 'size',
        message: `larger than ${String(limits.maxTextBytes)} bytes`,
      })
      continue
    }
    read.files.push({ path: file.path, bytes, text: file.text, line: file.line })
  }
  if (total > limits.maxTotalBytes) {
    read.problems.push({
      path: '',
      code: 'limit',
      message: `more than ${String(limits.maxTotalBytes)} bytes in all`,
    })
  }
  return read
}

// ---- checking each file -----------------------------------------------------------------------

const ALLOWED =
  'only courses/<folder>/course.md, courses/<folder>/<lesson>.md, courses/<folder>/assets/<image>, problems/<folder>/problem.md, problems/<folder>/tests.json and problems/<folder>/solutions/<name>.js|ts|py'

function classify(
  file: PackageFile,
  textForm: boolean,
): { root: Root; folder: string; role: Role; inner: string } | PackageProblem {
  const at = file.line === undefined ? {} : { line: file.line }
  const bad = (code: 'path' | 'type', message: string): PackageProblem => ({
    path: file.path,
    ...at,
    code,
    message,
  })
  let path: VaultPath
  try {
    path = normalizePath(file.path)
  } catch {
    return bad('path', 'not a valid vault path (names separated by "/", no reserved characters)')
  }
  const parts = path.split('/')
  const rootKey = pathKey(parts[0] ?? '')
  if ((rootKey !== COURSES_DIR && rootKey !== PROBLEMS_DIR) || parts.length < 3) {
    return bad('path', `outside courses/<folder>/ and problems/<folder>/: ${ALLOWED}`)
  }
  const root: Root = rootKey === COURSES_DIR ? COURSES_DIR : PROBLEMS_DIR
  const folder = parts[1] ?? ''
  const name = parts.at(-1) ?? ''
  const inner = parts.slice(2).join('/')
  const sub = parts.length === 4 ? pathKey(parts[2] ?? '') : null
  if (root === COURSES_DIR) {
    if (parts.length === 3 && pathKey(name) === COURSE_FILE)
      return { root, folder, role: 'course', inner }
    if (parts.length === 3 && name.toLowerCase().endsWith('.md')) {
      if (!isLinkableName(name)) {
        return bad('path', 'a lesson name cannot hold # ^ [ ] | (a link could not reach it)')
      }
      return { root, folder, role: 'lesson', inner }
    }
    if (sub === COURSE_ASSETS_DIR && isImageName(name)) {
      if (textForm) return bad('type', 'images come only in a .zip package')
      return { root, folder, role: 'image', inner }
    }
    return bad('type', ALLOWED)
  }
  if (parts.length === 3 && pathKey(name) === PROBLEM_FILE)
    return { root, folder, role: 'problem', inner }
  if (parts.length === 3 && pathKey(name) === TESTS_FILE)
    return { root, folder, role: 'tests', inner }
  if (sub === SOLUTIONS_DIR && solutionLang(name) !== null)
    return { root, folder, role: 'solution', inner }
  return bad('type', ALLOWED)
}

/** Activity problems the importer repairs by writing a new id. */
const ID_CODES = new Set(['id', 'duplicate-id'])

/** Lines of the frontmatter, to count a body line as a line of the file. */
function linesBefore(frontmatterRaw: string | null): number {
  return frontmatterRaw === null ? 0 : frontmatterRaw.split('\n').length - 1
}

function activityProblems(
  blocks: ActivityBlock[],
  offset: number,
  add: (where: string, message: string) => void,
): void {
  blocks.forEach((block, index) => {
    const name = `activity ${String(index + 1)} (${block.kind}, line ${String(offset + block.line + 1)})`
    for (const problem of block.problems) {
      if (ID_CODES.has(problem.code)) continue
      add(problem.where === '' ? name : `${name}: ${problem.where}`, problem.message)
    }
  })
}

function checkFile(file: CheckedFile, add: (where: string, message: string) => void): void {
  const text = file.text ?? ''
  switch (file.role) {
    case 'course': {
      const { frontmatterRaw, body } = splitFrontmatter(text)
      for (const issue of readCourseFrontmatter(frontmatterRaw).issues) {
        if (issue.field !== 'id') add(issue.field, issue.message)
      }
      const outline = readOutline(body)
      for (const issue of outline.issues) add('outline', issue.message)
      for (const entry of outline.lessons) {
        if (
          entry.target.includes('/') ||
          !isValidName(`${entry.target}.md`) ||
          !isLinkableName(entry.target) ||
          pathKey(`${entry.target}.md`) === COURSE_FILE
        ) {
          add('outline', `"${entry.target}" is not the name of a lesson file in the course folder`)
        }
      }
      file.outline = outline.lessons
      return
    }
    case 'lesson': {
      const { frontmatterRaw, body } = splitFrontmatter(text)
      const facts = readLessonFrontmatter(frontmatterRaw)
      for (const issue of facts.issues) {
        if (issue.field !== 'id' && issue.field !== 'course') add(issue.field, issue.message)
      }
      if (facts.course !== undefined) file.course = facts.course
      activityProblems(extractActivities(body), linesBefore(frontmatterRaw), add)
      return
    }
    case 'problem':
      for (const issue of readProblemFrontmatter(splitFrontmatter(text).frontmatterRaw).issues) {
        if (issue.field !== 'id') add(issue.field, issue.message)
      }
      return
    case 'tests': {
      if (file.bytes.length > TESTS_LIMITS.maxBytes) {
        add('', `larger than ${String(TESTS_LIMITS.maxBytes)} bytes`)
        return
      }
      let value: unknown
      try {
        value = JSON.parse(text)
      } catch (error) {
        add('', error instanceof Error ? error.message : String(error))
        return
      }
      const parsed = parseTests(value)
      if (!parsed.ok) for (const problem of parsed.problems) add(problem.where, problem.message)
      return
    }
    case 'solution':
      if (text.trim() === '') add('', 'the solution is empty')
      return
    case 'image':
      if (!hasImageSignature(splitExtension(file.path).ext, file.bytes)) {
        add('', 'the content is not an image of the type its name says')
      }
      return
  }
}

function checkFiles(
  files: PackageFile[],
  textForm: boolean,
): { groups: Group[]; problems: PackageProblem[]; notices: PackageNotice[] } {
  const problems: PackageProblem[] = []
  const notices: PackageNotice[] = []
  const groups = new Map<string, Group>()
  const seen = new Set<string>()
  for (const file of files) {
    const at = file.line === undefined ? {} : { line: file.line }
    const role = classify(file, textForm)
    if ('code' in role) {
      problems.push(role)
      continue
    }
    const path = normalizePath(file.path)
    if (seen.has(pathKey(path))) {
      problems.push({
        path: file.path,
        ...at,
        code: 'duplicate',
        message: 'the package has this path twice',
      })
      continue
    }
    seen.add(pathKey(path))
    const checked: CheckedFile = { ...file, path, role: role.role, inner: role.inner }
    checkFile(checked, (where, message) => {
      problems.push({
        path: file.path,
        ...at,
        ...(where === '' ? {} : { where }),
        code: 'content',
        message,
      })
    })
    const key = `${role.root}/${pathKey(role.folder)}`
    const group = groups.get(key) ?? { root: role.root, folder: role.folder, files: [] }
    group.files.push(checked)
    groups.set(key, group)
  }
  for (const group of groups.values()) {
    const from = `${group.root}/${group.folder}`
    if (group.root === PROBLEMS_DIR) {
      if (!group.files.some((file) => file.role === 'problem')) {
        problems.push({
          path: from,
          code: 'content',
          message: `a problem needs its ${PROBLEM_FILE}`,
        })
      }
      continue
    }
    const course = group.files.find((file) => file.role === 'course')
    if (course?.outline === undefined) continue
    const named = new Set(course.outline.map((entry) => pathKey(`${entry.target}.md`)))
    for (const file of group.files) {
      if (file.role === 'lesson' && !named.has(pathKey(file.inner))) {
        notices.push({
          path: file.path,
          message: 'a lesson the outline of course.md does not name',
        })
      }
    }
  }
  return { groups: [...groups.values()], problems, notices }
}

// ---- what the vault already holds -------------------------------------------------------------

interface VaultState {
  /** The spelling of the 'courses' and 'problems' folders in the vault, when they exist. */
  roots: Map<Root, VaultPath>
  /** Names directly inside each root, by name key → the name as spelled. */
  names: Map<Root, Map<string, string>>
  /** Ids written in files under courses/ and problems/: id → keys of the paths that hold it. */
  owners: Map<string, Set<string>>
  /** Every course.md and its id. */
  courses: { dir: VaultPath; id?: string }[]
}

/** The text of a file, or null when it is gone or not UTF-8 text. */
async function readVaultText(fs: VaultFS, path: VaultPath): Promise<string | null> {
  let bytes: Uint8Array
  try {
    bytes = (await fs.readBytes(path)).bytes
  } catch (error) {
    if (isVaultFsError(error) && error.code !== 'unavailable') return null
    throw error
  }
  try {
    return normalizeText(decoder.decode(bytes))
  } catch {
    return null
  }
}

function addOwner(owners: Map<string, Set<string>>, id: string, path: VaultPath): void {
  const set = owners.get(id) ?? new Set<string>()
  set.add(pathKey(path))
  owners.set(id, set)
}

async function readVaultState(fs: VaultFS): Promise<VaultState> {
  const state: VaultState = { roots: new Map(), names: new Map(), owners: new Map(), courses: [] }
  for (const entry of await fs.list('')) {
    const key = pathKey(entry.path)
    if (entry.kind !== 'dir') continue
    if (key === COURSES_DIR) state.roots.set(COURSES_DIR, entry.path)
    if (key === PROBLEMS_DIR) state.roots.set(PROBLEMS_DIR, entry.path)
  }
  for (const [root, spelled] of state.roots) {
    const names = new Map<string, string>()
    state.names.set(root, names)
    let entries
    try {
      entries = await fs.list(spelled, { recursive: true })
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) continue
      throw error
    }
    for (const entry of entries) {
      const parts = entry.path.split('/')
      if (parts.length === 2) names.set(pathKey(parts[1] ?? ''), parts[1] ?? '')
      if (entry.kind !== 'file' || !entry.path.toLowerCase().endsWith('.md')) continue
      const text = await readVaultText(fs, entry.path)
      if (text === null) continue
      const { frontmatterRaw, body } = splitFrontmatter(text)
      const id = readFrontmatter(frontmatterRaw).id
      if (id !== undefined) addOwner(state.owners, id, entry.path)
      if (root === COURSES_DIR) {
        for (const block of extractActivities(body)) {
          if (block.id !== undefined) addOwner(state.owners, block.id, entry.path)
        }
        if (isCoursePath(entry.path)) {
          state.courses.push(
            id === undefined ? { dir: dirname(entry.path) } : { dir: dirname(entry.path), id },
          )
        }
      }
    }
  }
  return state
}

// ---- ids ----------------------------------------------------------------------------------------

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/**
 * A 26-character id in the alphabet and shape of a ULID, from the SHA-256 of `seed`: the same
 * package imported to the same place gets the same ids, so importing it again finds it identical.
 */
async function derivedId(seed: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(seed)))
  let out = ''
  let buffer = 0
  let bits = 0
  let index = 0
  // 3 bits first (0-7, as a ULID starts), then 25 groups of 5.
  for (let width = 3; out.length < 26; width = 5) {
    while (bits < width) {
      buffer = ((buffer << 8) | (digest[index++] ?? 0)) & 0xffff
      bits += 8
    }
    out += CROCKFORD.charAt((buffer >> (bits - width)) & ((1 << width) - 1))
    bits -= width
  }
  return out
}

interface IdContext {
  owners: Map<string, Set<string>>
  /** Ids given to files of this import: id → the place it went (path key and field). */
  claimed: Map<string, string>
}

/** Settles the ids of the files of one group, claiming them only when the plan is kept. */
class IdPlanner {
  readonly local = new Map<string, string>()
  readonly changes: IdChange[] = []

  constructor(private readonly context: IdContext) {}

  private claimedElsewhere(id: string, place: string): boolean {
    const claimed = this.local.get(id) ?? this.context.claimed.get(id)
    return claimed !== undefined && claimed !== place
  }

  private ownedElsewhere(id: string, path: VaultPath): boolean {
    const key = pathKey(path)
    return [...(this.context.owners.get(id) ?? [])].some((owner) => owner !== key)
  }

  /**
   * The id to write at `path` in the field `where`: `current` when usable and free, otherwise one
   * derived from `seed` and the place (recorded as a change). Another file of the vault holding
   * the same id at the same path is the same file, not a collision.
   */
  async decide(
    path: VaultPath,
    where: string,
    current: string | undefined,
    seed: string,
    prefix: string,
    repeatedInFile = false,
  ): Promise<string> {
    const place = `${pathKey(path)}\0${where}`
    let reason: IdChange['reason'] | null = null
    if (current === undefined) reason = 'missing'
    else if (repeatedInFile || this.claimedElsewhere(current, place)) reason = 'repeated'
    else if (this.ownedElsewhere(current, path)) reason = 'taken'
    if (reason === null && current !== undefined) {
      this.local.set(current, place)
      return current
    }
    let id = ''
    for (
      let attempt = 0;
      id === '' || this.claimedElsewhere(id, place) || this.ownedElsewhere(id, path);
      attempt++
    ) {
      id = `${prefix}${await derivedId(`${path}\0${where}\0${seed}\0${String(attempt)}`)}`
    }
    this.local.set(id, place)
    const change: IdChange = { path, where, to: id, reason: reason ?? 'missing' }
    if (current !== undefined) change.from = current
    this.changes.push(change)
    return id
  }
}

/** The YAML of `value` for an id or a course reference: always quoted, so it stays text. */
function idScalar(value: string): string {
  return JSON.stringify(value)
}

/** Sets top-level frontmatter fields, after the `type` field when new. Throws when it cannot. */
function setFrontmatter(text: string, fields: Record<string, string>): string {
  const { frontmatterRaw, body } = splitFrontmatter(text)
  if (frontmatterRaw === null) throw new Error('no frontmatter')
  const start = frontmatterRaw.indexOf('\n') + 1
  const end = frontmatterRaw.lastIndexOf('---')
  const document = parseDocument(frontmatterRaw.slice(start, end))
  const map = document.contents
  if (!isMap(map) || document.errors.length > 0)
    throw new Error('the frontmatter is not a set of fields')
  // New fields go right after `type`, in the order given, where a reader looks for them.
  let insertAt = map.items.findIndex((pair) => isScalar(pair.key) && pair.key.value === 'type') + 1
  for (const [key, value] of Object.entries(fields)) {
    if (document.has(key)) {
      document.set(key, value)
      continue
    }
    document.set(key, value)
    const added = map.items.pop()
    if (added !== undefined) map.items.splice(insertAt++, 0, added)
  }
  return `---\n${document.toString({ lineWidth: 0 })}---\n${body}`
}

/** Puts `id` into the YAML of an activity block written at the start of its lines. */
function setBlockId(content: string, id: string): string {
  const document = parseDocument(content)
  const map = document.contents
  if (!isMap(map) || map.flow === true)
    throw new Error('the activity is not written one field per line')
  const pair = map.items.find((item) => isScalar(item.key) && item.key.value === 'id')
  if (pair === undefined) return `id: ${idScalar(id)}\n${content}`
  const value = pair.value
  if (isScalar(value) && value.range[1] > value.range[0]) {
    return content.slice(0, value.range[0]) + idScalar(id) + content.slice(value.range[1])
  }
  const key = pair.key
  if (!isScalar(key)) throw new Error('no place for the id')
  const lineEnd = content.indexOf('\n', key.range[0])
  return `${content.slice(0, key.range[0])}id: ${idScalar(id)}${lineEnd === -1 ? '' : content.slice(lineEnd)}`
}

/**
 * `body` with the id of each activity block (`blocks`, as extractActivities read them from `body`)
 * set to `ids[i]`, touching only the blocks whose id changes and only their `id` line. Throws when
 * a block whose id must be written does not start at the beginning of its line or is not written
 * one field per line. The caller reads the result back to confirm it.
 */
export function withActivityIds(
  body: string,
  blocks: readonly ActivityBlock[],
  ids: readonly (string | undefined)[],
): string {
  let result = body
  // Later blocks first, so earlier offsets stay valid.
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index]
    const id = ids[index]
    if (block === undefined || id === undefined || id === block.id) continue
    if (body.charAt(block.start) !== '`' && body.charAt(block.start) !== '~') {
      throw new Error(
        'an activity whose id must be written has to start at the beginning of its line',
      )
    }
    const content = result.slice(block.contentStart, block.contentEnd)
    result =
      result.slice(0, block.contentStart) + setBlockId(content, id) + result.slice(block.contentEnd)
  }
  return result
}

interface PreparedFile {
  file: CheckedFile
  to: VaultPath
  bytes: Uint8Array
}

/** The text a lesson gets at `to`: its id, its course's id and every activity id settled. */
async function prepareLesson(
  file: CheckedFile,
  to: VaultPath,
  courseId: string,
  planner: IdPlanner,
): Promise<string> {
  const text = file.text ?? ''
  const { frontmatterRaw, body } = splitFrontmatter(text)
  const blocks = extractActivities(body)
  const seen = new Set<string>()
  const ids: string[] = []
  const offset = linesBefore(frontmatterRaw)
  for (const [index, block] of blocks.entries()) {
    const where = `activity ${String(index + 1)} (line ${String(offset + block.line + 1)})`
    const repeated = block.id !== undefined && seen.has(block.id)
    if (block.id !== undefined) seen.add(block.id)
    ids.push(
      await planner.decide(
        to,
        where,
        block.id,
        `${text}\0${String(index)}`,
        `${ACTIVITY_ID_PREFIX[block.kind]}-`,
        repeated,
      ),
    )
  }
  const newBody = withActivityIds(body, blocks, ids)
  const facts = readLessonFrontmatter(frontmatterRaw)
  const lessonId = await planner.decide(to, 'id', facts.id, text, '')
  const fields: Record<string, string> = {}
  if (lessonId !== facts.id) fields['id'] = lessonId
  if (facts.course !== courseId) {
    fields['course'] = courseId
    const change: IdChange = { path: to, where: 'course', to: courseId, reason: 'course' }
    if (facts.course !== undefined) change.from = facts.course
    planner.changes.push(change)
  }
  let result = joinFrontmatter(frontmatterRaw, newBody)
  if (Object.keys(fields).length > 0) result = setFrontmatter(result, fields)
  // The copy must read back as exactly what was decided.
  const check = splitFrontmatter(result)
  const after = extractActivities(check.body)
  const back = readLessonFrontmatter(check.frontmatterRaw)
  if (
    back.id !== lessonId ||
    back.course !== courseId ||
    after.length !== blocks.length ||
    after.some((block, index) => block.problems.length > 0 || block.id !== ids[index])
  ) {
    throw new Error('the ids could not be written without changing the lesson')
  }
  return result
}

async function prepareWithId(
  file: CheckedFile,
  to: VaultPath,
  planner: IdPlanner,
  read: (raw: string | null) => { id?: string },
): Promise<string> {
  const text = file.text ?? ''
  const facts = read(splitFrontmatter(text).frontmatterRaw)
  const id = await planner.decide(to, 'id', facts.id, text, '')
  if (id === facts.id) return text
  const result = setFrontmatter(text, { id })
  if (read(splitFrontmatter(result).frontmatterRaw).id !== id) {
    throw new Error('the id could not be written')
  }
  return result
}

/** The files of `group` as they would be written into the folder `dir`, with every id settled. */
async function prepareGroup(
  group: Group,
  dir: VaultPath,
  context: IdContext,
  courseId?: string,
): Promise<{ files: PreparedFile[]; planner: IdPlanner; courseId?: string }> {
  const planner = new IdPlanner(context)
  const files: PreparedFile[] = []
  const ordered = [...group.files].sort(
    (a, b) =>
      Number(b.role === 'course' || b.role === 'problem') -
      Number(a.role === 'course' || a.role === 'problem'),
  )
  let course = courseId
  for (const file of ordered) {
    const to = joinPath(dir, file.inner)
    let text: string | null
    switch (file.role) {
      case 'course':
        text = await prepareWithId(file, to, planner, readCourseFrontmatter)
        course = readCourseFrontmatter(splitFrontmatter(text).frontmatterRaw).id
        break
      case 'problem':
        text = await prepareWithId(file, to, planner, readProblemFrontmatter)
        break
      case 'lesson':
        if (course === undefined) throw new Error('a lesson without its course')
        text = await prepareLesson(file, to, course, planner)
        break
      default:
        text = null
    }
    files.push({ file, to, bytes: text === null ? file.bytes : encoder.encode(text) })
  }
  return course === undefined ? { files, planner } : { files, planner, courseId: course }
}

// ---- planning -----------------------------------------------------------------------------------

type Existing = 'absent' | 'same' | 'different'

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index])
}

async function compare(fs: VaultFS, path: VaultPath, bytes: Uint8Array): Promise<Existing> {
  try {
    const current = await fs.readBytes(path)
    return sameBytes(current.bytes, bytes) ? 'same' : 'different'
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return 'absent'
    // A folder in the file's place, or a file in a parent's place: something else is there.
    if (isVaultFsError(error, 'exists') || isVaultFsError(error, 'invalid-path')) return 'different'
    throw error
  }
}

interface PlannedFile extends PreparedFile {
  outcome: 'created' | 'skipped' | 'beside'
}

interface PlannedGroup {
  kind: ImportedGroup['kind']
  group: Group
  from: VaultPath
  to: VaultPath
  outcome: ImportOutcome
  files: PlannedFile[]
  /** Folder groups: the number the destination name was taken with, to move on after a race. */
  number?: number
  courseId?: string
  ids: IdChange[]
}

interface Planning {
  fs: VaultFS
  state: VaultState
  context: IdContext
}

function rootDir(planning: Planning, root: Root): VaultPath {
  return planning.state.roots.get(root) ?? root
}

function isNameTaken(planning: Planning, root: Root, name: string): boolean {
  return planning.state.names.get(root)?.has(pathKey(name)) ?? false
}

/** A group placed whole into a folder that is free now: `folder 2`, `folder 3`… from `number`. */
async function planNewFolder(
  planning: Planning,
  group: Group,
  kind: 'course' | 'problem',
  outcome: 'created' | 'beside',
  from: number,
): Promise<PlannedGroup> {
  let number = from
  let name = numberedName(group.folder, number, '')
  while (isNameTaken(planning, group.root, name)) name = numberedName(group.folder, ++number, '')
  const to = joinPath(rootDir(planning, group.root), name)
  const prepared = await prepareGroup(group, to, planning.context)
  const planned: PlannedGroup = {
    kind,
    group,
    from: `${group.root}/${group.folder}`,
    to,
    outcome,
    number,
    files: prepared.files.map((file) => ({ ...file, outcome: 'created' })),
    ids: prepared.planner.changes,
  }
  if (prepared.courseId !== undefined) planned.courseId = prepared.courseId
  for (const [id, key] of prepared.planner.local) planning.context.claimed.set(id, key)
  return planned
}

/** A course or problem folder: created, skipped when identical, completed, or placed beside. */
async function planFolder(
  planning: Planning,
  group: Group,
  kind: 'course' | 'problem',
): Promise<PlannedGroup> {
  const existing = planning.state.names.get(group.root)?.get(pathKey(group.folder))
  if (existing === undefined) return planNewFolder(planning, group, kind, 'created', 1)
  const dir = joinPath(rootDir(planning, group.root), existing)
  const prepared = await prepareGroup(group, dir, planning.context)
  const states = await Promise.all(
    prepared.files.map((file) => compare(planning.fs, file.to, file.bytes)),
  )
  const existingId = planning.state.courses.find(
    (course) => pathKey(course.dir) === pathKey(dir),
  )?.id
  const sameCourse =
    kind === 'course' && existingId !== undefined && existingId === prepared.courseId
  const unchanged = states.every((state) => state === 'same')
  const onlyAdds = sameCourse && states.every((state) => state !== 'different')
  if (unchanged || onlyAdds) {
    const planned: PlannedGroup = {
      kind,
      group,
      from: `${group.root}/${group.folder}`,
      to: dir,
      outcome: unchanged ? 'skipped' : 'added',
      files: prepared.files.map((file, index) => ({
        ...file,
        outcome: states[index] === 'same' ? 'skipped' : 'created',
      })),
      ids: prepared.planner.changes.filter((change) =>
        prepared.files.some((file, index) => states[index] === 'absent' && file.to === change.path),
      ),
    }
    if (prepared.courseId !== undefined) planned.courseId = prepared.courseId
    for (const [id, key] of prepared.planner.local) planning.context.claimed.set(id, key)
    return planned
  }
  return planNewFolder(planning, group, kind, 'beside', 2)
}

/** The course folder lessons without their course.md go to, or a problem saying why none. */
function lessonsTarget(
  planning: Planning,
  group: Group,
): { dir: VaultPath; courseId: string } | string {
  const named = new Set(
    group.files.flatMap((file) => (file.course === undefined ? [] : [file.course])),
  )
  const existing = planning.state.names.get(COURSES_DIR)?.get(pathKey(group.folder))
  const here =
    existing === undefined
      ? undefined
      : planning.state.courses.find(
          (course) =>
            pathKey(course.dir) === pathKey(joinPath(rootDir(planning, COURSES_DIR), existing)),
        )
  if (here?.id !== undefined && [...named].every((id) => id === here.id)) {
    return { dir: here.dir, courseId: here.id }
  }
  if (named.size > 1) return 'the lessons name different courses'
  const [id] = [...named]
  if (id === undefined) {
    return `lessons need their course: add ${COURSE_FILE} to the package, or name the course's id in each lesson`
  }
  const matches = planning.state.courses.filter((course) => course.id === id)
  if (matches.length === 0) return `the course "${id}" is neither in the package nor in the vault`
  if (matches.length > 1) {
    return `several folders hold the course "${id}": ${matches.map((course) => course.dir).join(', ')}`
  }
  const [match] = matches
  return match === undefined ? 'no course' : { dir: match.dir, courseId: id }
}

/** Lessons (and images) for a course already in the vault: each file created, skipped or beside. */
async function planLessons(
  planning: Planning,
  group: Group,
): Promise<PlannedGroup | PackageProblem> {
  const target = lessonsTarget(planning, group)
  const from = `${COURSES_DIR}/${group.folder}`
  if (typeof target === 'string') return { path: from, code: 'course', message: target }
  const planned: PlannedGroup = {
    kind: 'lessons',
    group,
    from,
    to: target.dir,
    outcome: 'skipped',
    files: [],
    courseId: target.courseId,
    ids: [],
  }
  for (const file of group.files) {
    const { stem, ext } = splitExtension(basename(file.inner))
    const folder = dirname(file.inner)
    for (let number = 1; number <= MAX_NUMBER; number++) {
      const inner = joinPath(folder, numberedName(stem, number, ext))
      const single: Group = { ...group, files: [{ ...file, inner }] }
      const prepared = await prepareGroup(single, target.dir, planning.context, target.courseId)
      const [one] = prepared.files
      if (one === undefined) break
      const state = await compare(planning.fs, one.to, one.bytes)
      if (state === 'different') continue
      planned.files.push({
        ...one,
        outcome: state === 'same' ? 'skipped' : number === 1 ? 'created' : 'beside',
      })
      if (state === 'absent') planned.ids.push(...prepared.planner.changes)
      for (const [id, place] of prepared.planner.local) planning.context.claimed.set(id, place)
      break
    }
  }
  const outcomes = new Set(planned.files.map((file) => file.outcome))
  planned.outcome = outcomes.has('beside')
    ? 'beside'
    : outcomes.has('created')
      ? 'added'
      : 'skipped'
  return planned
}

async function plan(
  fs: VaultFS,
  groups: Group[],
): Promise<{ planned: PlannedGroup[]; problems: PackageProblem[]; planning: Planning }> {
  const state = await readVaultState(fs)
  const planning: Planning = { fs, state, context: { owners: state.owners, claimed: new Map() } }
  const planned: PlannedGroup[] = []
  const problems: PackageProblem[] = []
  // Courses first: lessons of the same package may belong to one of them.
  const order = [...groups].sort((a, b) => rank(a) - rank(b))
  for (const group of order) {
    try {
      if (group.root === PROBLEMS_DIR) {
        planned.push(await planFolder(planning, group, 'problem'))
      } else if (group.files.some((file) => file.role === 'course')) {
        planned.push(await planFolder(planning, group, 'course'))
      } else {
        const result = await planLessons(planning, group)
        if ('code' in result) problems.push(result)
        else planned.push(result)
      }
    } catch (error) {
      if (isVaultFsError(error)) throw error
      problems.push({
        path: `${group.root}/${group.folder}`,
        code: 'content',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return { planned, problems, planning }
}

function rank(group: Group): number {
  if (group.root === PROBLEMS_DIR) return 0
  return group.files.some((file) => file.role === 'course') ? 1 : 2
}

// ---- the public functions ---------------------------------------------------------------------

function report(planned: PlannedGroup): ImportedGroup {
  return {
    kind: planned.kind,
    from: planned.from,
    to: planned.to,
    outcome: planned.outcome,
    files: planned.files.map((file) => ({
      from: file.file.path,
      to: file.to,
      outcome: file.outcome,
    })),
  }
}

async function check(
  fs: VaultFS,
  input: PackageInput,
  limits: PackageLimits,
): Promise<
  | { status: 'invalid'; problems: PackageProblem[]; notices: PackageNotice[] }
  | { status: 'ready'; planned: PlannedGroup[]; planning: Planning; notices: PackageNotice[] }
> {
  const read = input.kind === 'zip' ? readZip(input.bytes, limits) : readText(input.text, limits)
  const checked = checkFiles(read.files, input.kind === 'text')
  const notices = [...read.notices, ...checked.notices]
  const problems = [...read.problems, ...checked.problems]
  if (problems.length > 0) return { status: 'invalid', problems, notices }
  if (checked.groups.length === 0) {
    return {
      status: 'invalid',
      problems: [{ path: '', code: 'format', message: 'the package has no file' }],
      notices,
    }
  }
  const result = await plan(fs, checked.groups)
  if (result.problems.length > 0) return { status: 'invalid', problems: result.problems, notices }
  return { status: 'ready', planned: result.planned, planning: result.planning, notices }
}

/**
 * Reads and checks a package and says what importing it now would do, writing nothing. Bad content
 * of any kind is returned as 'invalid' with a problem per file and field, never thrown; storage
 * errors are thrown.
 */
export async function inspectPackage(
  fs: VaultFS,
  input: PackageInput,
  limits: PackageLimits = PACKAGE_LIMITS,
): Promise<PackageCheck> {
  const checked = await check(fs, input, limits)
  if (checked.status === 'invalid') return checked
  return {
    status: 'ready',
    groups: checked.planned.map(report),
    ids: checked.planned.flatMap((group) => group.ids),
    notices: checked.notices,
  }
}

async function writeNew(
  fs: VaultFS,
  path: VaultPath,
  bytes: Uint8Array,
): Promise<'written' | 'taken'> {
  try {
    await fs.write(path, bytes, { ifUnchanged: null })
    return 'written'
  } catch (error) {
    if (isVaultFsError(error, 'exists')) return 'taken'
    throw error
  }
}

/** A write that failed, with the part of its group already in the vault. */
class WriteFailure extends Error {
  constructor(
    readonly path: VaultPath,
    readonly partial: PlannedGroup,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause))
    this.name = 'WriteFailure'
  }
}

/**
 * Writes a planned group, every file as a creation. A folder claimed by another writer between
 * planning and writing (its first file exists already) moves the group to the next number; any
 * other file found in place is left alone and stops the import, unless it is this very file.
 */
async function writeGroup(planning: Planning, planned: PlannedGroup): Promise<PlannedGroup> {
  let current = planned
  for (let round = 0; round < MAX_NUMBER; round++) {
    const claimsFolder = current.number !== undefined
    const written: PlannedFile[] = []
    let moved = false
    for (const [index, file] of current.files.entries()) {
      if (file.outcome === 'skipped') {
        written.push(file)
        continue
      }
      try {
        if ((await writeNew(planning.fs, file.to, file.bytes)) === 'written') {
          written.push(file)
          continue
        }
        if (claimsFolder && index === 0) {
          const name = basename(current.to)
          planning.state.names.get(current.group.root)?.set(pathKey(name), name)
          current = await planNewFolder(
            planning,
            current.group,
            current.kind === 'problem' ? 'problem' : 'course',
            'beside',
            (current.number ?? 1) + 1,
          )
          moved = true
          break
        }
        if ((await compare(planning.fs, file.to, file.bytes)) !== 'same') {
          throw new Error(`"${file.to}" appeared while importing; it was left as it is`)
        }
        written.push({ ...file, outcome: 'skipped' })
      } catch (error) {
        throw new WriteFailure(file.to, { ...current, files: written }, error)
      }
    }
    if (!moved) return { ...current, files: written }
  }
  throw new WriteFailure(planned.to, { ...planned, files: [] }, new Error('no free folder name'))
}

/**
 * Imports a package (C1, C2). Nothing is written unless every file is valid. A course or problem
 * folder that does not exist is created; one that exists with exactly these files is skipped; the
 * same course (same id) that only lacks some of the package's files gets those files; anything
 * else goes beside the existing folder under a numbered name, never into or over it. Lessons that
 * come without their course.md go into the folder of their course; a lesson file there that is
 * different goes to a numbered name next to it. Ids missing, repeated or taken by another file of
 * the vault are replaced in the imported copy and reported. Every write is a creation
 * (`ifUnchanged: null`): nothing in the vault is ever overwritten or removed. A storage failure
 * stops the import and is reported with what was written before it.
 */
export async function importPackage(
  fs: VaultFS,
  input: PackageInput,
  limits: PackageLimits = PACKAGE_LIMITS,
): Promise<ImportResult> {
  const checked = await check(fs, input, limits)
  if (checked.status === 'invalid') return checked
  const done: PlannedGroup[] = []
  for (const planned of checked.planned) {
    try {
      done.push(await writeGroup(checked.planning, planned))
    } catch (error) {
      if (!(error instanceof WriteFailure)) throw error
      if (error.partial.files.length > 0) done.push(error.partial)
      return {
        status: 'imported',
        groups: done.map(report),
        ids: done.flatMap((group) => group.ids),
        notices: checked.notices,
        failed: { path: error.path, message: error.message },
      }
    }
  }
  return {
    status: 'imported',
    groups: done.map(report),
    ids: done.flatMap((group) => group.ids),
    notices: checked.notices,
  }
}
