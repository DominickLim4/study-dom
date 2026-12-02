import {
  VaultFsError,
  isVaultFsError,
  type Entry,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { summarizeStudy } from '@/vault/activity-summary'
import { readReviewSettings } from '@/vault/settings'
import { courseDirOf, isCoursePath, resolveOutline } from '@/vault/course-format'
import { DRAWING_EXTENSION } from '@/vault/drawings'
import { isTrackPath } from '@/vault/tracks'
import { courseProgress, type CourseProgress } from '@/vault/log/course-progress'
import { logEventSchema, type LogEvent } from '@/vault/log/events'
import { reviewKey, type CardSource, type ReviewKey, type ReviewQueue } from '@/vault/review-format'
import {
  buildReviewQueue,
  createReviewScheduler,
  reduceReviews,
  type ReviewLedger,
  type ReviewScheduler,
  type ReviewSources,
} from '@/vault/reviews'
import { LOG_DIR, listLogFiles, mergeEvents, parseLog } from '@/vault/log/log'
import { UNTRIED, problemProgress, type ProblemProgress } from '@/vault/log/progress'
import { isFolderPlaceholder, isInMetaDir } from '@/vault/names'
import { basename, dirname, pathKey } from '@/vault/paths'
import {
  PROBLEMS_DIR,
  SOLUTIONS_DIR,
  isProblemPath,
  problemDirOf,
  solutionLang,
  type ProblemFacts,
  type SolutionFile,
} from '@/vault/problems'
import { Picture, byPath, isNotePath, titleOf, type LogFile, type NoteEntry } from './picture'
import { INDEX_VERSION, analyzeNote, parseRecord, type NoteRecord } from './record'
import { DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT, NoteSearch, type Searchable } from './search'
import type {
  IndexCache,
  IndexErrorCode,
  IndexEvent,
  IndexStatus,
  IndexedCourse,
  IndexedLesson,
  IndexedProblem,
  IndexedTask,
  IndexedTrack,
  IndexedTrackItem,
  StudyActivity,
  NoteMeta,
  SearchHit,
  TaskIndex,
  TreeEntry,
  Backlink,
  VaultIndexHandle,
} from './types'

/** Notes larger than this are listed but not read: no tags, headings, links or text. */
export const MAX_INDEXED_BYTES = 2 * 1024 * 1024
/** Reads in flight at once while scanning. */
export const READ_CONCURRENCY = 8

export interface IndexOptions {
  readConcurrency?: number
  maxIndexedBytes?: number
  /** Quiet time after the last change event before a burst of changes is applied. */
  settleMs?: number
  /** The longest a continuous burst of change events can hold an update back. */
  maxSettleMs?: number
  /** Quiet time after the last update before the cache is saved. */
  saveDelayMs?: number
  /** First wait before trying again after a failure; doubles up to maxRetryDelayMs. */
  retryDelayMs?: number
  maxRetryDelayMs?: number
  /** Least time between two progress events while scanning. */
  progressIntervalMs?: number
}

const defaults: Required<IndexOptions> = {
  readConcurrency: READ_CONCURRENCY,
  maxIndexedBytes: MAX_INDEXED_BYTES,
  settleMs: 30,
  maxSettleMs: 300,
  saveDelayMs: 3000,
  retryDelayMs: 1000,
  maxRetryDelayMs: 60_000,
  progressIntervalMs: 100,
}

type ReadOutcome =
  | { kind: 'read'; record: NoteRecord }
  | { kind: 'too-large'; stat: Stat }
  | { kind: 'unreadable'; message: string }
  | { kind: 'gone' }

function isWithin(path: VaultPath, scope: VaultPath): boolean {
  return scope === '' || path === scope || path.startsWith(`${scope}/`)
}

function ancestorsOf(path: VaultPath): VaultPath[] {
  const parts = path.split('/')
  return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'))
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(describe(error))
}

function isListed(entry: Entry): boolean {
  return !isInMetaDir(entry.path) && !(entry.kind === 'file' && isFolderPlaceholder(entry.path))
}

function treeEntry(entry: Entry): TreeEntry {
  return { path: entry.path, kind: entry.kind, size: entry.size, mtime: entry.mtime }
}

function tooLarge(stat: Stat, max: number): NoteEntry {
  return {
    size: stat.size,
    mtime: stat.mtime,
    issue: {
      code: 'too-large',
      message: `larger than ${String(max)} bytes; listed but not indexed`,
    },
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
  settled: boolean
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined
  let reject: (error: unknown) => void = () => undefined
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  // Nobody may be waiting; an unobserved rejection is not an error here.
  promise.catch(() => undefined)
  const result: Deferred<T> = {
    promise,
    settled: false,
    resolve: (value) => {
      result.settled = true
      resolve(value)
    },
    reject: (error) => {
      result.settled = true
      reject(error)
    },
  }
  return result
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

/** Records known before a scan, and the search index built from exactly them, if any. */
interface LoadedCache {
  records: ReadonlyMap<VaultPath, NoteRecord>
  search: CachedSearch | null
  logs: ReadonlyMap<VaultPath, LogFile>
}

const NO_LOGS: ReadonlyMap<VaultPath, LogFile> = new Map()

/** A log file entry read back from the cache, or null when it does not have the shape of one. */
function parseLogFile(value: unknown): LogFile | null {
  if (!isPlainObject(value)) return null
  const { size, mtime, events } = value
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 0) return null
  if (typeof mtime !== 'number' || !Array.isArray(events)) return null
  const parsed: LogFile = { size, mtime, events: [] }
  for (const event of events) {
    const checked = logEventSchema.safeParse(event)
    if (!checked.success) return null
    parsed.events.push(checked.data)
  }
  return parsed
}

/** The progress of every problem, lesson and activity from every log file, taken in path order. */
function progressOf(logs: ReadonlyMap<VaultPath, LogFile>): {
  events: LogEvent[]
  problems: Map<string, ProblemProgress>
  courses: CourseProgress
  reviews: Map<ReviewKey, string>
} {
  const files = [...logs].sort(([a], [b]) => byPath(a, b))
  const { events } = mergeEvents(files.map(([, file]) => file.events))
  const reviews = new Map<ReviewKey, string>()
  for (const event of events) {
    const key =
      event.type === 'review'
        ? reviewKey(event.kind, event.item)
        : event.type === 'attempt'
          ? reviewKey('problem', event.problem)
          : null
    if (key !== null) reviews.set(key, `${reviews.get(key) ?? ''}${event.id}`)
  }
  return {
    events,
    problems: problemProgress(events),
    courses: courseProgress(events),
    reviews,
  }
}

const schedulerLoads = new Map<number, Promise<ReviewScheduler>>()

/**
 * The review scheduler for a desired retention, made once per worker; a failed load is tried
 * again next time.
 */
function reviewScheduler(desiredRetention: number): Promise<ReviewScheduler> {
  let load = schedulerLoads.get(desiredRetention)
  if (load === undefined) {
    load = createReviewScheduler({ desiredRetention }).catch((error: unknown) => {
      schedulerLoads.delete(desiredRetention)
      throw error
    })
    schedulerLoads.set(desiredRetention, load)
  }
  return load
}

/** The cards (by id, every note that has them), broken card blocks and problems of a picture. */
function reviewSources(picture: Picture): ReviewSources {
  const cards = new Map<string, CardSource[]>()
  const problems = new Map<
    string,
    { path: VaultPath; dir: VaultPath; title: string; paths: VaultPath[] }
  >()
  const broken: ReviewSources['broken'] = []
  for (const path of [...picture.notes.keys()].sort(byPath)) {
    const record = picture.notes.get(path)?.record
    if (record === undefined) continue
    const title = titleOf(path)
    for (const card of record.cards ?? []) {
      const list = cards.get(card.id) ?? []
      list.push({ path, title, line: card.line, front: card.front, back: card.back })
      cards.set(card.id, list)
    }
    for (const issue of record.cardIssues ?? []) broken.push({ path, title, ...issue })
    const id = record.problem?.id
    if (id !== undefined && isProblemPath(path)) {
      const known = problems.get(id)
      if (known === undefined) {
        const dir = dirname(path)
        problems.set(id, {
          path,
          dir,
          title: record.problem?.title ?? basename(dir),
          paths: [path],
        })
      } else {
        known.paths.push(path)
      }
    }
  }
  return { cards, problems, broken }
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** The lesson ids and activity ids whose state differs between two readings of the log. */
function courseChanges(before: CourseProgress, after: CourseProgress): Set<string> {
  const ids = new Set<string>()
  for (const [map, other] of [
    [before.lessonsDone, after.lessonsDone],
    [after.lessonsDone, before.lessonsDone],
  ] as const) {
    for (const [id, value] of map) if (other.get(id) !== value) ids.add(id)
  }
  for (const [map, other] of [
    [before.activities, after.activities],
    [after.activities, before.activities],
  ] as const) {
    for (const [id, value] of map) if (!sameValue(other.get(id), value)) ids.add(id)
  }
  return ids
}

function sameProgress(a: ProblemProgress | undefined, b: ProblemProgress | undefined): boolean {
  return JSON.stringify(a ?? UNTRIED) === JSON.stringify(b ?? UNTRIED)
}

async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0
  const worker = async () => {
    for (let item = items[next++]; item !== undefined; item = items[next++]) await run(item)
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/** A search index restored from the cache, with the notes it holds only by title. */
interface CachedSearch {
  search: NoteSearch
  titleOnly: VaultPath[]
}

/** Identifies the exact set of records (by path and stat) a stored search index was built from. */
function fingerprint(records: ReadonlyMap<VaultPath, NoteRecord>, titleOnly: VaultPath[]): string {
  const lines = [...records].map(
    ([path, record]) => `${path}\0${String(record.size)}\0${String(record.mtime)}`,
  )
  lines.sort()
  const text = `${lines.join('\n')}\n\n${[...titleOnly].sort().join('\n')}`
  // cyrb53: a fast 53-bit hash; this guards against mix-ups, not against an adversary.
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

interface OpenAttempt {
  listed: Deferred<undefined>
  done: Deferred<undefined>
}

function openAttempt(): OpenAttempt {
  return { listed: deferred(), done: deferred() }
}

class Index implements VaultIndexHandle, TaskIndex {
  private readonly options: Required<IndexOptions>
  private picture: Picture | null = null
  /** The tree of the first scan, before its notes are read. */
  private listed: Map<VaultPath, TreeEntry> | null = null
  private attempt = openAttempt()
  private openFailure: Error | null = null
  private fatal: Error | null = null
  private disposed: VaultFsError | null = null

  private current: IndexStatus = { phase: 'idle', indexed: 0, total: 0 }
  private readonly listeners = new Set<(event: IndexEvent) => void>()
  private lastProgressAt = 0

  private readonly dirty = new Set<VaultPath>()
  private reviews: {
    events: LogEvent[]
    signature: string
    retention: number
    ledger: ReviewLedger
  } | null = null
  private firstEventAt = 0
  private lastEventAt = 0
  private rebuildRequested = false
  private rebuildWaiters: Deferred<undefined>[] = []
  private running = false
  private kickTimer: ReturnType<typeof setTimeout> | undefined
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private failures = 0

  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private saving = 0
  private readonly stopWatching: () => void

  constructor(
    private readonly fs: VaultFS,
    private readonly vaultId: string,
    private readonly cache: IndexCache,
    options: IndexOptions,
  ) {
    this.options = { ...defaults, ...options }
    // Watch first: whatever changes while the vault is being scanned is applied right after.
    this.stopWatching = fs.watch((paths) => {
      this.onChange(paths)
    })
    this.kick()
  }

  // ---- queries ----------------------------------------------------------------------------

  status(): Promise<IndexStatus> {
    return Promise.resolve({ ...this.current })
  }

  async tree(): Promise<TreeEntry[]> {
    for (;;) {
      this.throwIfClosed()
      if (this.picture !== null) return this.picture.tree()
      if (this.listed !== null) {
        return [...this.listed.values()]
          .sort((a, b) => byPath(a.path, b.path))
          .map((entry) => ({ ...entry }))
      }
      if (this.openFailure !== null) throw this.openFailure
      await Promise.race([this.attempt.listed.promise, this.attempt.done.promise]).catch(
        () => undefined,
      )
    }
  }

  async note(path: VaultPath): Promise<NoteMeta | null> {
    return (await this.ready()).meta(path.normalize('NFC'))
  }

  async notes(): Promise<NoteMeta[]> {
    const picture = await this.ready()
    return [...picture.notes.keys()].sort(byPath).flatMap((path) => picture.meta(path) ?? [])
  }

  async byId(id: string): Promise<NoteMeta[]> {
    const picture = await this.ready()
    return [...picture.notes]
      .filter(([, note]) => note.record?.id === id)
      .map(([path]) => path)
      .sort(byPath)
      .flatMap((path) => picture.meta(path) ?? [])
  }

  async backlinks(path: VaultPath): Promise<Backlink[]> {
    return (await this.ready()).backlinks(path.normalize('NFC'))
  }

  async resolveLink(target: string, from: VaultPath): Promise<VaultPath | null> {
    return (await this.ready()).links.resolve(target, from.normalize('NFC'))?.path ?? null
  }

  async tasks(): Promise<IndexedTask[]> {
    const picture = await this.ready()
    const tasks: IndexedTask[] = []
    for (const path of [...picture.notes.keys()].sort(byPath)) {
      const record = picture.notes.get(path)?.record
      if (record === undefined) continue
      const title = titleOf(path)
      for (const task of record.tasks) {
        tasks.push({ ...task, path, title, stat: { size: record.size, mtime: record.mtime } })
      }
    }
    return tasks
  }

  async problems(): Promise<IndexedProblem[]> {
    const picture = await this.ready()
    const solutions = new Map<string, SolutionFile[]>()
    for (const entry of picture.entries.values()) {
      const parts = entry.path.split('/')
      const name = parts[3] ?? ''
      const lang = solutionLang(name)
      if (entry.kind !== 'file' || parts.length !== 4 || lang === null) continue
      if (pathKey(parts[0] ?? '') !== PROBLEMS_DIR || pathKey(parts[2] ?? '') !== SOLUTIONS_DIR) {
        continue
      }
      const key = pathKey(parts.slice(0, 2).join('/'))
      const list = solutions.get(key) ?? []
      list.push({ path: entry.path, name, lang })
      solutions.set(key, list)
    }
    const problems: IndexedProblem[] = []
    for (const path of [...picture.notes.keys()].sort(byPath)) {
      const note = picture.notes.get(path)
      if (note === undefined || !isProblemPath(path)) continue
      const dir = dirname(path)
      const facts: ProblemFacts = note.record?.problem ?? { topics: [], patterns: [], issues: [] }
      const issues = facts.issues.map((issue) => ({ ...issue }))
      if (note.issue !== undefined) issues.unshift({ field: 'file', message: note.issue.message })
      const progress =
        (facts.id === undefined ? undefined : picture.progress.get(facts.id)) ?? UNTRIED
      const problem: IndexedProblem = {
        path,
        dir,
        title: facts.title ?? basename(dir),
        topics: [...facts.topics],
        patterns: [...facts.patterns],
        solutions: (solutions.get(pathKey(dir)) ?? [])
          .map((file) => ({ ...file }))
          .sort((a, b) => byPath(a.name, b.name)),
        size: note.size,
        mtime: note.mtime,
        issues,
        status: progress.status,
        attempts: progress.attempts,
      }
      if (facts.id !== undefined) problem.id = facts.id
      if (facts.difficulty !== undefined) problem.difficulty = facts.difficulty
      if (facts.source !== undefined) problem.source = facts.source
      if (progress.lastAttemptAt !== undefined) problem.lastAttemptAt = progress.lastAttemptAt
      if (progress.best !== undefined) problem.best = { ...progress.best }
      problems.push(problem)
    }
    return problems
  }

  async courses(): Promise<IndexedCourse[]> {
    const picture = await this.ready()
    const courses: IndexedCourse[] = []
    for (const path of [...picture.notes.keys()].sort(byPath)) {
      const note = picture.notes.get(path)
      if (note === undefined || !isCoursePath(path)) continue
      const facts = note.record?.course
      const dir = dirname(path)
      const issues = (facts?.issues ?? []).map((issue) => ({ ...issue }))
      if (note.issue !== undefined) issues.unshift({ field: 'file', message: note.issue.message })
      const resolved = resolveOutline(
        path,
        facts?.lessons ?? [],
        (target, from) => picture.links.resolve(target, from)?.path ?? null,
      )
      issues.push(...resolved.issues)
      const lessons = resolved.lessons.map((entry) => this.lesson(picture, entry, facts?.id))
      const next = lessons.find((lesson) => !lesson.done)
      const course: IndexedCourse = {
        path,
        dir,
        title: facts?.title ?? basename(dir),
        modules: [...(facts?.modules ?? [])],
        lessons,
        done: lessons.filter((lesson) => lesson.done).length,
        total: lessons.length,
        next: next === undefined ? null : { target: next.target, path: next.path },
        size: note.size,
        mtime: note.mtime,
        issues,
      }
      if (facts?.id !== undefined) course.id = facts.id
      if (facts?.level !== undefined) course.level = facts.level
      if (facts?.language !== undefined) course.language = facts.language
      if (facts?.origin !== undefined) course.origin = { ...facts.origin }
      courses.push(course)
    }
    return courses
  }

  /** One lesson of an outline, from its note (if written) and the log. */
  private lesson(
    picture: Picture,
    entry: { target: string; title?: string; module: number; path: VaultPath | null },
    courseId: string | undefined,
  ): IndexedLesson {
    const note = entry.path === null ? undefined : picture.notes.get(entry.path)
    const record = note?.record
    const facts = record?.lesson
    const issues = (facts?.issues ?? []).map((issue) => ({ ...issue }))
    if (note?.issue !== undefined) issues.unshift({ field: 'file', message: note.issue.message })
    if (entry.path !== null && note === undefined) {
      issues.push({ field: 'file', message: 'the outline links to a file that is not a note' })
    } else if (record !== undefined && facts === undefined) {
      issues.push({ field: 'type', message: 'the note has no "type: lesson"' })
    }
    if (facts?.course !== undefined && courseId !== undefined && facts.course !== courseId) {
      issues.push({
        field: 'course',
        message: `the lesson belongs to the course "${facts.course}"`,
      })
    }
    const id = facts?.id ?? record?.id
    const { lessonsDone, activities } = picture.courseProgress
    const doneAt = id === undefined ? undefined : lessonsDone.get(id)
    const lesson: IndexedLesson = {
      target: entry.target,
      path: entry.path,
      title: facts?.title ?? entry.title ?? entry.target,
      module: entry.module,
      done: doneAt !== undefined,
      activities: (facts?.activities ?? []).map((activity) => {
        const progress = activities.get(activity.id)
        const result: IndexedLesson['activities'][number] = {
          id: activity.id,
          kind: activity.kind,
          attempts: progress?.attempts ?? 0,
          correct: progress?.correct ?? null,
          everCorrect: progress?.everCorrect ?? false,
        }
        if (progress !== undefined) result.lastAt = progress.lastAt
        return result
      }),
      brokenActivities: facts?.broken ?? 0,
      issues,
    }
    if (id !== undefined) lesson.id = id
    if (doneAt !== undefined) lesson.doneAt = doneAt
    return lesson
  }

  async tracks(): Promise<IndexedTrack[]> {
    const picture = await this.ready()
    const courses = new Map((await this.courses()).map((course) => [course.path, course]))
    const folders = new Map<string, VaultPath>()
    for (const path of [...picture.notes.keys()].sort(byPath)) {
      if (!isProblemPath(path) && !isCoursePath(path)) continue
      const dir = dirname(path)
      for (const key of [pathKey(dir), pathKey(basename(dir))])
        if (!folders.has(key)) folders.set(key, path)
    }
    const studied = new Set<string>()
    for (const event of picture.events) if (event.type === 'studied') studied.add(event.note)
    const tracks: IndexedTrack[] = []
    for (const path of [...picture.notes.keys()].sort(byPath)) {
      const note = picture.notes.get(path)
      if (note === undefined || !isTrackPath(path)) continue
      const facts = note.record?.track
      const issues: IndexedTrack['issues'] = (facts?.issues ?? []).map((issue) => ({ ...issue }))
      if (note.issue !== undefined) issues.unshift({ field: 'file', message: note.issue.message })
      const items: IndexedTrackItem[] = []
      const repeated: IndexedTrack['repeated'] = []
      const seen = new Set<string>()
      for (const entry of facts?.items ?? []) {
        const resolved =
          picture.links.resolve(entry.target, path)?.path ??
          folders.get(pathKey(entry.target)) ??
          null
        const key = resolved === null ? `?${pathKey(entry.target)}` : pathKey(resolved)
        if (seen.has(key)) {
          repeated.push({ target: entry.target, line: entry.line })
          continue
        }
        seen.add(key)
        items.push(this.trackItem(picture, entry, resolved, courses, studied))
      }
      const counted = items.filter((item) => item.status !== 'none')
      const next = counted.find((item) => item.status === 'open')
      const track: IndexedTrack = {
        path,
        title: facts?.title ?? titleOf(path),
        items,
        repeated,
        done: counted.length - counted.filter((item) => item.status === 'open').length,
        total: counted.length,
        next: next === undefined ? null : { target: next.target, path: next.path, kind: next.kind },
        size: note.size,
        mtime: note.mtime,
        issues,
      }
      if (note.record?.id !== undefined) track.id = note.record.id
      tracks.push(track)
    }
    return tracks
  }

  /** One item of a track: what it points to and its state from the log. */
  private trackItem(
    picture: Picture,
    entry: { target: string; alias?: string; text: string; line: number },
    path: VaultPath | null,
    courses: ReadonlyMap<VaultPath, IndexedCourse>,
    studied: ReadonlySet<string>,
  ): IndexedTrackItem {
    const base = { target: entry.target, text: entry.text, line: entry.line, path }
    const item: IndexedTrackItem = {
      ...base,
      ...(entry.alias === undefined ? {} : { alias: entry.alias }),
      kind: 'unresolved',
      title: entry.alias ?? entry.target,
      status: 'none',
    }
    if (path === null) return item
    const note = picture.notes.get(path)
    const record = note?.record
    if (note === undefined) {
      item.kind = path.toLowerCase().endsWith(DRAWING_EXTENSION) ? 'drawing' : 'file'
      item.title = titleOf(path)
      return item
    }
    const id = record?.problem?.id ?? record?.lesson?.id ?? record?.id
    if (id !== undefined) item.id = id
    if (isProblemPath(path)) {
      item.kind = 'problem'
      item.title = record?.problem?.title ?? basename(dirname(path))
      if (id === undefined) item.issue = 'the problem has no id'
      else item.status = picture.progress.get(id)?.status === 'solved' ? 'done' : 'open'
    } else if (isCoursePath(path)) {
      const course = courses.get(path)
      item.kind = 'course'
      item.title = course?.title ?? basename(dirname(path))
      // A course is done when every lesson of its outline is; one without lessons never is.
      item.status =
        course !== undefined && course.total > 0 && course.done === course.total ? 'done' : 'open'
    } else if (record?.lesson !== undefined) {
      item.kind = 'lesson'
      item.title = record.lesson.title ?? titleOf(path)
      if (id === undefined) item.issue = 'the lesson has no id, so it cannot be marked done'
      else item.status = picture.courseProgress.lessonsDone.has(id) ? 'done' : 'open'
    } else {
      item.kind = 'note'
      item.title = titleOf(path)
      if (id === undefined) item.issue = 'the note has no id, so it cannot be marked as studied'
      else item.status = studied.has(id) ? 'done' : 'open'
    }
    return item
  }

  async activity(now: string, timeZone?: string): Promise<StudyActivity> {
    const queue = await this.reviewQueue(now, timeZone)
    const picture = await this.ready()
    return {
      ...summarizeStudy(picture.events, new Date(now), timeZone === undefined ? {} : { timeZone }),
      forecast: queue.forecast,
    }
  }

  async reviewQueue(now: string, timeZone?: string): Promise<ReviewQueue> {
    const time = new Date(now)
    if (!Number.isFinite(time.getTime())) throw new RangeError(`"${now}" is not a time`)
    // The vault's review settings (shared by every device), read for each queue: a small file.
    const settings = await readReviewSettings(this.fs)
    const scheduler = await reviewScheduler(settings.desiredRetention)
    const picture = await this.ready()
    const sources = reviewSources(picture)
    const catalog = {
      cards: new Set(sources.cards.keys()),
      problems: new Set(sources.problems.keys()),
    }
    const signature = `${[...catalog.cards].sort().join('\n')}\0${[...catalog.problems].sort().join('\n')}`
    // The fold over the log is redone only when the log or the set of items changed.
    let memo = this.reviews
    if (
      memo?.events !== picture.events ||
      memo.signature !== signature ||
      memo.retention !== settings.desiredRetention
    ) {
      memo = {
        events: picture.events,
        signature,
        retention: settings.desiredRetention,
        ledger: reduceReviews(picture.events, catalog, scheduler),
      }
      this.reviews = memo
    }
    return buildReviewQueue(memo.ledger, sources, time, scheduler, {
      newPerDay: settings.newPerDay,
      ...(timeZone === undefined ? {} : { timeZone }),
    })
  }

  async search(query: string, limit = DEFAULT_SEARCH_LIMIT): Promise<SearchHit[]> {
    const picture = await this.ready()
    if (query.trim() === '') return []
    const count = Math.max(1, Math.min(MAX_SEARCH_LIMIT, Math.floor(limit)))
    return picture.search.search(query, count, (path) => picture.searchable(path))
  }

  rebuild(): Promise<void> {
    if (this.disposed !== null) return Promise.reject(this.disposed)
    if (this.fatal !== null) return Promise.reject(this.fatal)
    const waiter = deferred<undefined>()
    this.rebuildWaiters.push(waiter)
    this.rebuildRequested = true
    this.kick()
    return waiter.promise
  }

  subscribe(listener: (event: IndexEvent) => void): () => void {
    // A wrapper per subscription, so the same function subscribed twice is two subscriptions.
    const subscription = (event: IndexEvent) => {
      listener(event)
    }
    if (this.disposed === null) this.listeners.add(subscription)
    return () => {
      this.listeners.delete(subscription)
    }
  }

  dispose(): void {
    if (this.disposed !== null) return
    this.disposed = new VaultFsError('unavailable', undefined, { detail: 'the index was closed' })
    this.stopWatching()
    clearTimeout(this.kickTimer)
    clearTimeout(this.retryTimer)
    clearTimeout(this.saveTimer)
    this.attempt.listed.reject(this.disposed)
    this.attempt.done.reject(this.disposed)
    for (const waiter of this.rebuildWaiters.splice(0)) waiter.reject(this.disposed)
    this.listeners.clear()
  }

  /** Resolves once no change, rebuild or cache save is pending or running. */
  async idle(): Promise<void> {
    while (
      this.disposed === null &&
      (this.running ||
        this.kickTimer !== undefined ||
        this.saveTimer !== undefined ||
        this.saving > 0 ||
        (this.fatal === null && this.retryTimer === undefined && this.dirty.size > 0) ||
        this.rebuildRequested)
    ) {
      await sleep(1)
    }
  }

  /** Not a property, so that checks after an await are not narrowed away. */
  private stopped(): boolean {
    return this.disposed !== null || this.fatal !== null
  }

  private throwIfClosed(): void {
    if (this.disposed !== null) throw this.disposed
    if (this.fatal !== null) throw this.fatal
  }

  private async ready(): Promise<Picture> {
    for (;;) {
      this.throwIfClosed()
      if (this.picture !== null) return this.picture
      if (this.openFailure !== null) throw this.openFailure
      await this.attempt.done.promise.catch(() => undefined)
    }
  }

  // ---- status and events ------------------------------------------------------------------

  private emit(changed: VaultPath[]): void {
    const event: IndexEvent = { changed, status: { ...this.current } }
    for (const listener of this.listeners) {
      queueMicrotask(() => {
        if (!this.listeners.has(listener)) return
        try {
          listener({ changed: [...event.changed], status: { ...event.status } })
        } catch (error) {
          ;(globalThis as { reportError?: (error: unknown) => void }).reportError?.(error)
        }
      })
    }
  }

  private setStatus(status: IndexStatus, changed: VaultPath[] = []): void {
    this.current = status
    this.emit(changed)
  }

  private progress(indexed: number, total: number, force = false): void {
    const now = Date.now()
    this.current = { phase: 'scanning', indexed, total }
    if (!force && now - this.lastProgressAt < this.options.progressIntervalMs) return
    this.lastProgressAt = now
    this.emit([])
  }

  private ready_(total: number, changed: VaultPath[]): void {
    this.failures = 0
    this.setStatus({ phase: 'ready', indexed: total, total }, changed)
  }

  // ---- scheduling -------------------------------------------------------------------------

  private onChange(paths: VaultPath[]): void {
    if (this.disposed !== null || this.fatal !== null) return
    const now = Date.now()
    if (this.dirty.size === 0) this.firstEventAt = now
    this.lastEventAt = now
    for (const path of paths) this.dirty.add(path)
    // While waiting to try again after a failure, the retry takes these changes along.
    if (this.retryTimer === undefined) this.kick()
  }

  private kick(): void {
    if (this.running || this.disposed !== null || this.kickTimer !== undefined) return
    this.kickTimer = setTimeout(() => {
      this.kickTimer = undefined
      void this.run()
    }, 0)
  }

  /** Waits until change events pause, or until a burst has been held back long enough. */
  private async settled(): Promise<void> {
    for (;;) {
      const until = Math.min(
        this.lastEventAt + this.options.settleMs,
        this.firstEventAt + this.options.maxSettleMs,
      )
      const wait = until - Date.now()
      if (wait <= 0 || this.disposed !== null) return
      await sleep(wait)
    }
  }

  /** The only place work happens: one job at a time, so no read races another. */
  private async run(): Promise<void> {
    if (this.running || this.stopped()) return
    this.running = true
    try {
      for (;;) {
        if (this.stopped()) return
        if (this.picture === null) {
          await this.open()
        } else if (this.rebuildRequested) {
          await this.rebuildNow()
        } else if (this.dirty.size > 0) {
          await this.settled()
          if (this.stopped()) return
          const paths = [...this.dirty]
          this.dirty.clear()
          try {
            if (paths.includes('')) await this.rescan()
            else await this.apply(paths)
          } catch (error) {
            for (const path of paths) this.dirty.add(path)
            throw error
          }
        } else {
          if (this.current.phase === 'error') this.ready_(this.picture.notes.size, [])
          return
        }
      }
    } catch (error) {
      this.fail(error)
    } finally {
      this.running = false
    }
  }

  private fail(cause: unknown): void {
    if (this.disposed !== null) return
    const error = toError(cause)
    const code: IndexErrorCode = isVaultFsError(error) ? error.code : 'internal'
    const status: IndexStatus = {
      phase: 'error',
      indexed: this.current.indexed,
      total: this.current.total,
      error: describe(error),
      errorCode: code,
    }
    if (this.picture === null) {
      this.openFailure = error
      this.attempt.listed.reject(error)
      this.attempt.done.reject(error)
    }
    if (code === 'unavailable') {
      // The vault behind this handle is gone (replaced by an import, or storage withdrawn).
      this.fatal = error
      this.dirty.clear()
      for (const waiter of this.rebuildWaiters.splice(0)) waiter.reject(error)
      this.setStatus(status, [''])
      return
    }
    this.setStatus(status)
    this.failures++
    const delay = Math.min(
      this.options.maxRetryDelayMs,
      this.options.retryDelayMs * 2 ** (this.failures - 1),
    )
    clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      void this.run()
    }, delay)
  }

  // ---- jobs -------------------------------------------------------------------------------

  private async open(): Promise<void> {
    if (this.attempt.done.settled) this.attempt = openAttempt()
    this.openFailure = null
    const attempt = this.attempt
    this.progress(0, 0, true)
    // The cache loads while the vault is listed; it is only needed once the listing is done.
    const loading = this.loadCache()
    loading.catch(() => undefined)
    const { picture, reused, cached, logsRead } = await this.scan(loading, (entries) => {
      this.listed = entries
      attempt.listed.resolve(undefined)
    })
    this.picture = picture
    this.listed = null
    attempt.listed.resolve(undefined)
    attempt.done.resolve(undefined)
    this.ready_(picture.notes.size, [''])
    let records = 0
    for (const note of picture.notes.values()) if (note.record !== undefined) records++
    // Unchanged when every cached record was used and every record came from the cache.
    const unchanged =
      cached.valid &&
      logsRead === 0 &&
      cached.logs.size === picture.logs.size &&
      cached.search !== null &&
      reused === records &&
      reused === cached.records.size &&
      records + cached.search.titleOnly.length === picture.notes.size
    if (!unchanged) await this.save()
  }

  private async rescan(): Promise<void> {
    const previous = this.picture
    const known = new Map<VaultPath, NoteRecord>()
    for (const [path, note] of previous?.notes ?? []) {
      if (note.record !== undefined) known.set(path, note.record)
    }
    this.progress(0, 0, true)
    const { picture } = await this.scan({
      records: known,
      search: null,
      logs: previous?.logs ?? NO_LOGS,
    })
    this.picture = picture
    this.ready_(picture.notes.size, [''])
    this.scheduleSave()
  }

  private async rebuildNow(): Promise<void> {
    const waiters = this.rebuildWaiters.splice(0)
    this.rebuildRequested = false
    try {
      await this.cache.clear(this.vaultId).catch(() => undefined)
      this.progress(0, 0, true)
      const { picture } = await this.scan({ records: new Map(), search: null, logs: NO_LOGS })
      this.picture = picture
      this.ready_(picture.notes.size, [''])
      await this.save()
    } catch (error) {
      if (!isVaultFsError(error, 'unavailable')) this.rebuildRequested = true
      for (const waiter of waiters) waiter.reject(error)
      throw error
    }
    for (const waiter of waiters) waiter.resolve(undefined)
  }

  private throwIfDisposed(): void {
    if (this.disposed !== null) throw this.disposed
  }

  /**
   * Every file and folder outside `.studydom`, folder placeholders left out. Folders are listed
   * one level at a time, several at once: storage answers each file's stat separately, and
   * waiting on them one by one is what makes a large listing slow.
   */
  private listVault(): Promise<Entry[]> {
    const result: Entry[] = []
    const queue: VaultPath[] = ['']
    let active = 0
    let failed = false
    return new Promise((resolve, reject) => {
      const pump = (): void => {
        if (failed) return
        if (queue.length === 0 && active === 0) {
          resolve(result)
          return
        }
        while (active < this.options.readConcurrency && queue.length > 0) {
          const dir = queue.shift() ?? ''
          active++
          void this.fs
            .list(dir)
            .then(
              (entries) => {
                for (const entry of entries) {
                  if (!isListed(entry)) continue
                  result.push(entry)
                  if (entry.kind === 'dir') queue.push(entry.path)
                }
              },
              (error: unknown) => {
                // Removed since its parent was listed; its change event comes after this scan.
                if (dir !== '' && isVaultFsError(error, 'not-found')) return
                failed = true
                reject(toError(error))
              },
            )
            .finally(() => {
              active--
              pump()
            })
        }
      }
      pump()
    })
  }

  /**
   * Builds a picture of the whole vault. Notes whose stat matches a known record are not read;
   * the rest are read, a bounded number at a time.
   */
  private async scan<Known extends LoadedCache>(
    source: Known | Promise<Known>,
    onListed?: (entries: Map<VaultPath, TreeEntry>) => void,
  ): Promise<{ picture: Picture; reused: number; cached: Known; logsRead: number }> {
    const listing = await this.listVault()
    this.throwIfDisposed()
    const picture = new Picture()
    for (const entry of listing) picture.entries.set(entry.path, treeEntry(entry))
    onListed?.(picture.entries)
    const cached = await source
    const known = cached.records

    const notes = listing.filter((entry) => entry.kind === 'file' && isNotePath(entry.path))
    const total = notes.length
    let indexed = 0
    let reused = 0
    const toRead: Entry[] = []
    for (const entry of notes) {
      const record = known.get(entry.path)
      if (entry.size > this.options.maxIndexedBytes) {
        picture.notes.set(entry.path, tooLarge(entry, this.options.maxIndexedBytes))
        indexed++
      } else if (record?.size === entry.size && record.mtime === entry.mtime) {
        picture.notes.set(entry.path, { size: record.size, mtime: record.mtime, record })
        indexed++
        reused++
      } else {
        toRead.push(entry)
      }
    }
    this.progress(indexed, total, true)
    await this.readEach(toRead, (entry, outcome) => {
      this.store(picture, entry, outcome)
      indexed++
      this.progress(indexed, total)
    })
    const logs = await this.readLogs(cached.logs)
    picture.logs = logs.logs
    const progress = progressOf(logs.logs)
    picture.events = progress.events
    picture.reviewDigest = progress.reviews
    picture.progress = progress.problems
    picture.courseProgress = progress.courses
    picture.search = this.searchFor(picture, known, cached.search)
    picture.links.reset(picture.files(), picture.notes, new Set(), new Set())
    return { picture, reused, cached, logsRead: logs.read }
  }

  /**
   * Every log file under '.studydom/log'; those whose stat matches a known one are not read. A file
   * that cannot be read is left out, so it is read again next time.
   */
  private async readLogs(
    known: ReadonlyMap<VaultPath, LogFile>,
  ): Promise<{ logs: Map<VaultPath, LogFile>; read: number }> {
    const files = await listLogFiles(this.fs)
    this.throwIfDisposed()
    const logs = new Map<VaultPath, LogFile>()
    const toRead: VaultPath[] = []
    for (const file of files) {
      const before = known.get(file.path)
      if (before?.size === file.size && before.mtime === file.mtime) logs.set(file.path, before)
      else toRead.push(file.path)
    }
    await forEachLimited(toRead, this.options.readConcurrency, async (path) => {
      let read: { bytes: Uint8Array; stat: Stat }
      try {
        read = await this.fs.readBytes(path)
      } catch (error) {
        if (isVaultFsError(error, 'unavailable')) throw error
        return
      }
      const { events } = parseLog(read.bytes, path)
      logs.set(path, { size: read.stat.size, mtime: read.stat.mtime, events })
    })
    this.throwIfDisposed()
    return { logs, read: toRead.length }
  }

  /**
   * Reads the log files that changed and reports, as changed, the problem.md of every problem whose
   * progress is now different.
   */
  private async refreshLogs(picture: Picture): Promise<void> {
    const { logs } = await this.readLogs(picture.logs)
    const before = picture.progress
    const beforeCourses = picture.courseProgress
    picture.logs = logs
    const progress = progressOf(logs)
    const beforeReviews = picture.reviewDigest
    const eventsChanged =
      picture.events.length !== progress.events.length ||
      picture.events.some((event, index) => event.id !== progress.events[index]?.id)
    picture.events = progress.events
    picture.reviewDigest = progress.reviews
    picture.progress = progress.problems
    picture.courseProgress = progress.courses
    // A track's state comes from the whole log: any new event may change it.
    if (eventsChanged) {
      for (const path of picture.notes.keys()) if (isTrackPath(path)) picture.changed.add(path)
    }
    const touched = courseChanges(beforeCourses, progress.courses)
    const reviewed = new Set<ReviewKey>()
    for (const [key, digest] of progress.reviews) {
      if (beforeReviews.get(key) !== digest) reviewed.add(key)
    }
    for (const key of beforeReviews.keys()) if (!progress.reviews.has(key)) reviewed.add(key)
    for (const [path, note] of picture.notes) {
      // A note whose card was reviewed, and a problem reviewed, change for the review screens.
      const record = note.record
      if (
        reviewed.size > 0 &&
        (record?.cards?.some((card) => reviewed.has(reviewKey('card', card.id))) === true ||
          (record?.problem?.id !== undefined &&
            isProblemPath(path) &&
            reviewed.has(reviewKey('problem', record.problem.id))))
      ) {
        picture.changed.add(path)
      }
      const lesson = note.record?.lesson
      if (
        touched.size > 0 &&
        (isCoursePath(path) ||
          (lesson?.id !== undefined && touched.has(lesson.id)) ||
          lesson?.activities.some((activity) => touched.has(activity.id)) === true)
      ) {
        picture.changed.add(path)
      }
      const id = note.record?.problem?.id
      if (id === undefined || !isProblemPath(path)) continue
      if (!sameProgress(before.get(id), picture.progress.get(id))) picture.changed.add(path)
    }
  }

  /**
   * The search index of a new picture. A cached one is brought up to date by removing exactly
   * the documents it was built with that are no longer current and adding the new ones; if
   * anything does not add up it is dropped and the index is built from the records.
   */
  private searchFor(
    picture: Picture,
    known: ReadonlyMap<VaultPath, NoteRecord>,
    cached: CachedSearch | null,
  ): NoteSearch {
    if (cached !== null) {
      const { search } = cached
      const kept = new Set<VaultPath>()
      for (const path of [...known.keys(), ...cached.titleOnly]) {
        const before = known.get(path)
        if (picture.notes.get(path)?.record === before && picture.notes.has(path)) {
          kept.add(path)
        } else {
          search.remove(path, { title: titleOf(path), record: before })
        }
      }
      for (const [path, note] of picture.notes) {
        if (!kept.has(path)) search.add(path, { title: titleOf(path), record: note.record })
      }
      if (search.mismatches === 0 && search.size === picture.notes.size) return search
    }
    const search = new NoteSearch()
    search.addAll(
      [...picture.notes].map(([path, note]): [VaultPath, Searchable] => [
        path,
        { title: titleOf(path), record: note.record },
      ]),
    )
    return search
  }

  private async readOne(path: VaultPath): Promise<ReadOutcome> {
    let read: { text: string; stat: Stat }
    try {
      read = await this.fs.readText(path)
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return { kind: 'gone' }
      if (isVaultFsError(error, 'unavailable')) throw error
      return { kind: 'unreadable', message: describe(error) }
    }
    if (read.stat.size > this.options.maxIndexedBytes) return { kind: 'too-large', stat: read.stat }
    try {
      return {
        kind: 'read',
        record: analyzeNote(read.text, read.stat, {
          problem: isProblemPath(path),
          course: isCoursePath(path),
          track: isTrackPath(path),
        }),
      }
    } catch (error) {
      return { kind: 'unreadable', message: `could not be analyzed: ${describe(error)}` }
    }
  }

  private async readEach(
    entries: readonly Entry[],
    done: (entry: Entry, outcome: ReadOutcome) => void,
  ): Promise<void> {
    let next = 0
    const failures: Error[] = []
    const reader = async () => {
      for (;;) {
        const entry = entries[next]
        if (entry === undefined || failures.length > 0 || this.disposed !== null) return
        next++
        try {
          const outcome = await this.readOne(entry.path)
          if (failures.length === 0 && !this.stopped()) done(entry, outcome)
        } catch (error) {
          failures.push(toError(error))
        }
      }
    }
    const readers = Math.min(this.options.readConcurrency, entries.length)
    await Promise.all(Array.from({ length: readers }, reader))
    this.throwIfDisposed()
    const [failure] = failures
    if (failure !== undefined) throw failure
  }

  /** Puts a read's outcome into a picture being built (not yet searchable or linked). */
  private store(picture: Picture, entry: Entry, outcome: ReadOutcome): void {
    switch (outcome.kind) {
      case 'read': {
        const { record } = outcome
        picture.notes.set(entry.path, { size: record.size, mtime: record.mtime, record })
        picture.entries.set(entry.path, {
          ...treeEntry(entry),
          size: record.size,
          mtime: record.mtime,
        })
        break
      }
      case 'too-large':
        picture.notes.set(entry.path, tooLarge(outcome.stat, this.options.maxIndexedBytes))
        picture.entries.set(entry.path, { ...treeEntry(entry), ...outcome.stat })
        break
      case 'unreadable':
        picture.notes.set(entry.path, {
          size: entry.size,
          mtime: entry.mtime,
          issue: { code: 'unreadable', message: outcome.message },
        })
        break
      case 'gone':
        picture.entries.delete(entry.path)
        picture.notes.delete(entry.path)
        break
    }
    picture.treeChanged()
  }

  /** What is at `scope` now: its entry and, for a folder, everything inside it. */
  private async probe(scope: VaultPath, exactSpelling: boolean): Promise<Entry[]> {
    let entry: Entry | null = null
    if (exactSpelling) {
      // Storage may look names up ignoring case: only a listing tells which spelling exists.
      try {
        entry =
          (await this.fs.list(dirname(scope))).find((sibling) => sibling.path === scope) ?? null
      } catch (error) {
        if (!isVaultFsError(error, 'not-found')) throw error
      }
    } else {
      const stat = await this.fs.stat(scope)
      // Folders have size 0 and mtime 0; a file with both is told apart by listing it.
      if (stat !== null) {
        entry =
          stat.size === 0 && stat.mtime === 0
            ? { path: scope, kind: 'dir', ...stat }
            : { path: scope, kind: 'file', ...stat }
      }
    }
    if (entry?.kind !== 'dir') return entry === null ? [] : [entry]
    try {
      return [entry, ...(await this.fs.list(scope, { recursive: true }))]
    } catch (error) {
      if (!isVaultFsError(error, 'not-found')) throw error
      const stat = exactSpelling ? null : await this.fs.stat(scope)
      return stat === null ? [] : [{ path: scope, kind: 'file', ...stat }]
    }
  }

  /** Applies a batch of changed paths to the current picture, reading only what changed. */
  private async apply(paths: VaultPath[]): Promise<void> {
    const picture = this.picture
    if (picture === null) return
    const logsTouched = paths.some((path) => isWithin(path, LOG_DIR) || isWithin(LOG_DIR, path))
    const scopes: VaultPath[] = []
    for (const path of [...new Set(paths)].sort((a, b) => a.length - b.length || byPath(a, b))) {
      if (isInMetaDir(path)) continue
      if (scopes.some((scope) => isWithin(path, scope))) continue
      scopes.push(path)
    }
    const keys = new Map<string, number>()
    for (const scope of scopes) keys.set(pathKey(scope), (keys.get(pathKey(scope)) ?? 0) + 1)

    const { changed, contentChanged } = picture
    const toRead: Entry[] = []

    const remove = (path: VaultPath) => {
      const entry = picture.entries.get(path)
      if (entry === undefined) return
      picture.entries.delete(path)
      picture.treeChanged()
      changed.add(path)
      contentChanged.delete(path)
      if (entry.kind === 'file') picture.filesChanged = true
      const note = picture.notes.get(path)
      if (note !== undefined) {
        picture.search.remove(path, { title: titleOf(path), record: note.record })
        picture.links.delete(path, changed)
        picture.notes.delete(path)
      }
    }
    const setNote = (path: VaultPath, note: NoteEntry) => {
      const before = picture.notes.get(path)
      if (before !== undefined) {
        picture.search.remove(path, { title: titleOf(path), record: before.record })
      }
      picture.notes.set(path, note)
      picture.search.add(path, { title: titleOf(path), record: note.record })
      contentChanged.add(path)
      changed.add(path)
    }

    for (const scope of scopes) {
      const found = await this.probe(scope, (keys.get(pathKey(scope)) ?? 0) > 1)
      this.throwIfDisposed()
      const fresh = found.filter(isListed)
      const present = new Set(fresh.map((entry) => entry.path))
      for (const path of [...picture.entries.keys()]) {
        if (isWithin(path, scope) && !present.has(path)) remove(path)
      }
      // Folders above the path exist if it does (a placeholder is not listed, its folder is).
      // If it is gone, a folder above it may still have appeared within the same burst (a file
      // created and moved away again leaves its new folder behind): only those are checked.
      const unknown = ancestorsOf(scope).filter((dir) => !picture.entries.has(dir))
      let deepest = found.length > 0 ? unknown.length : 0
      for (let index = unknown.length - 1; deepest === 0 && index >= 0; index--) {
        const dir = unknown[index] ?? ''
        if ((await this.fs.stat(dir)) !== null) deepest = index + 1
      }
      for (const dir of unknown.slice(0, deepest)) {
        picture.entries.set(dir, { path: dir, kind: 'dir', size: 0, mtime: 0 })
        picture.treeChanged()
        changed.add(dir)
      }
      for (const entry of fresh) {
        const before = picture.entries.get(entry.path)
        if (before !== undefined && before.kind !== entry.kind) remove(entry.path)
        const known = picture.entries.get(entry.path)
        if (entry.kind === 'file' && known === undefined) picture.filesChanged = true
        if (entry.kind === 'file' && isNotePath(entry.path)) {
          const note = picture.notes.get(entry.path)
          if (note?.size === entry.size && note.mtime === entry.mtime) continue
          picture.entries.set(entry.path, treeEntry(entry))
          picture.treeChanged()
          changed.add(entry.path)
          if (entry.size > this.options.maxIndexedBytes) {
            setNote(entry.path, tooLarge(entry, this.options.maxIndexedBytes))
          } else {
            toRead.push(entry)
          }
        } else if (known?.size !== entry.size || known.mtime !== entry.mtime) {
          picture.entries.set(entry.path, treeEntry(entry))
          picture.treeChanged()
          changed.add(entry.path)
        }
      }
    }

    await this.readEach(toRead, (entry, outcome) => {
      switch (outcome.kind) {
        case 'read':
          picture.entries.set(entry.path, {
            ...treeEntry(entry),
            size: outcome.record.size,
            mtime: outcome.record.mtime,
          })
          setNote(entry.path, {
            size: outcome.record.size,
            mtime: outcome.record.mtime,
            record: outcome.record,
          })
          break
        case 'too-large':
          picture.entries.set(entry.path, { ...treeEntry(entry), ...outcome.stat })
          setNote(entry.path, tooLarge(outcome.stat, this.options.maxIndexedBytes))
          break
        case 'unreadable':
          setNote(entry.path, {
            size: entry.size,
            mtime: entry.mtime,
            issue: { code: 'unreadable', message: outcome.message },
          })
          break
        case 'gone':
          remove(entry.path)
          break
      }
    })

    if (logsTouched) await this.refreshLogs(picture)
    // A problem's listing holds its solution files: a change inside its folder changes it.
    const problemPaths = new Map<string, VaultPath>()
    for (const path of picture.notes.keys()) {
      if (isProblemPath(path)) problemPaths.set(pathKey(dirname(path)), path)
    }
    for (const path of [...changed]) {
      const dir = problemDirOf(path)
      const problem = dir === null ? undefined : problemPaths.get(pathKey(dir))
      if (problem !== undefined) changed.add(problem)
    }

    const save = contentChanged.size > 0 || picture.filesChanged || logsTouched
    const filesWereChanged = picture.filesChanged
    if (picture.filesChanged) {
      picture.links.reset(picture.files(), picture.notes, contentChanged, changed)
    } else {
      for (const path of contentChanged) {
        const note = picture.notes.get(path)
        if (note !== undefined) picture.links.set(path, note.record?.links ?? [], true, changed)
      }
    }
    // A course's listing holds its lessons: a change in its folder, or to a lesson its outline
    // links to, changes it.
    const courses = [...picture.notes.keys()].filter(isCoursePath)
    if (courses.length > 0) {
      const byDir = new Map(courses.map((path) => [pathKey(dirname(path)), path]))
      for (const path of [...changed]) {
        const dir = courseDirOf(path)
        const course = dir === null ? undefined : byDir.get(pathKey(dir))
        if (course !== undefined) changed.add(course)
        for (const source of picture.links.sources(path)) {
          if (isCoursePath(source)) changed.add(source)
        }
      }
    }
    // A track's items are links to notes, problems, lessons and courses: a change to any of them,
    // or a file appearing or going away, may change it.
    const tracks = [...picture.notes.keys()].filter(isTrackPath)
    if (tracks.length > 0 && changed.size > 0) {
      const everything =
        filesWereChanged ||
        [...changed].some((path) => courseDirOf(path) !== null || problemDirOf(path) !== null)
      for (const track of tracks) {
        if (everything) changed.add(track)
      }
      for (const path of [...changed]) {
        for (const source of picture.links.sources(path))
          if (isTrackPath(source)) changed.add(source)
      }
    }
    const report = [...changed].sort(byPath)
    picture.filesChanged = false
    contentChanged.clear()
    changed.clear()
    if (report.length > 0 || this.current.phase !== 'ready') {
      this.ready_(picture.notes.size, report)
    }
    if (save) this.scheduleSave()
  }

  // ---- cache ------------------------------------------------------------------------------

  private async loadCache(): Promise<LoadedCache & { valid: boolean }> {
    const records = new Map<VaultPath, NoteRecord>()
    const empty = { records, valid: false, search: null, logs: NO_LOGS }
    let stored: unknown
    try {
      stored = await this.cache.load(this.vaultId)
    } catch {
      return empty
    }
    if (stored === null || stored === undefined) return empty
    const discard = async () => {
      await this.cache.clear(this.vaultId).catch(() => undefined)
      return { ...empty, records: new Map<VaultPath, NoteRecord>() }
    }
    if (!isPlainObject(stored) || stored['version'] !== INDEX_VERSION) return discard()
    const entries = stored['entries']
    if (!isPlainObject(entries)) return discard()
    for (const [path, value] of Object.entries(entries)) {
      const record = parseRecord(value)
      // One entry that is not what this version writes makes the whole cache suspect.
      if (record === null) return discard()
      records.set(path, record)
    }
    const logs = new Map<VaultPath, LogFile>()
    const storedLogs = stored['logs'] ?? {}
    if (!isPlainObject(storedLogs)) return discard()
    for (const [path, value] of Object.entries(storedLogs)) {
      const file = parseLogFile(value)
      if (file === null) return discard()
      logs.set(path, file)
    }
    return { records, valid: true, search: this.loadSearch(stored['search'], records), logs }
  }

  /** The cached search index, if it is exactly the one built from these records. */
  private loadSearch(
    stored: unknown,
    records: ReadonlyMap<VaultPath, NoteRecord>,
  ): CachedSearch | null {
    if (!isPlainObject(stored)) return null
    const { index, titleOnly, built } = stored
    if (typeof index !== 'string' || !Array.isArray(titleOnly)) return null
    const paths = titleOnly.filter((path): path is VaultPath => typeof path === 'string')
    if (paths.length !== titleOnly.length || built !== fingerprint(records, paths)) return null
    let search: NoteSearch
    try {
      search = new NoteSearch(index)
    } catch {
      return null
    }
    const all = [...records.keys(), ...paths]
    if (new Set(all).size !== all.length || search.size !== all.length) return null
    return all.every((path) => search.has(path)) ? { search, titleOnly: paths } : null
  }

  private scheduleSave(): void {
    if (this.disposed !== null) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined
      void this.save()
    }, this.options.saveDelayMs)
  }

  /** Stores every readable note's record. Failing to save only costs reads at the next open. */
  private async save(): Promise<void> {
    const picture = this.picture
    if (picture === null || this.disposed !== null || this.fatal !== null) return
    // Records and search index are taken in the same instant, so they describe the same notes.
    const entries: Record<string, unknown> = {}
    const records = new Map<VaultPath, NoteRecord>()
    const titleOnly: VaultPath[] = []
    for (const [path, note] of picture.notes) {
      if (note.record === undefined) {
        titleOnly.push(path)
      } else {
        entries[path] = note.record
        records.set(path, note.record)
      }
    }
    const search = {
      index: picture.search.serialize(),
      titleOnly,
      built: fingerprint(records, titleOnly),
    }
    const logs: Record<string, unknown> = Object.fromEntries(picture.logs)
    this.saving++
    try {
      await this.cache.save(this.vaultId, { version: INDEX_VERSION, entries, search, logs })
    } catch {
      // The index works without a cache; the next open reads more.
    } finally {
      this.saving--
    }
  }
}

/**
 * Resolves once an index made by createIndex has applied every change it was told about and saved
 * its cache. For tests and tools; callers of the index use subscribe instead.
 */
export function whenIdle(index: VaultIndexHandle): Promise<void> {
  return index instanceof Index ? index.idle() : Promise.resolve()
}

/**
 * Starts indexing the vault in `fs` at once and keeps the index up to date from `fs.watch`. The
 * index only reads the vault; what it derives goes to `cache` (device-local), keyed by `vaultId`,
 * and is trusted only for notes whose path, size and mtime are unchanged.
 */
export function createIndex(
  fs: VaultFS,
  vaultId: string,
  cache: IndexCache,
  options: IndexOptions = {},
): VaultIndexHandle {
  return new Index(fs, vaultId, cache, options)
}
