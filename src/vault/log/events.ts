import { ulid } from 'ulid'
import { z } from 'zod'
import { MARK_LIMITS } from '@/vault/marks'
import { isValidName, normalizePath } from '@/vault/paths'
import { isQuestionTopicPath } from '@/vault/question-format'
import { SOLUTION_LANGS } from '@/vault/problem-format'

/** Version of the event format; written as `v` on every line. Lines of a newer version are skipped. */
export const LOG_VERSION = 1
export const ATTEMPT_RATINGS = ['easy', 'ok', 'hard'] as const

const ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/u
const DEVICE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u

/**
 * A device id names the device's folder in the log: one path segment of ASCII letters, digits,
 * '-' and '_', at most 64 long, starting with a letter or digit, and a valid file name everywhere.
 */
export function isDeviceId(value: string): boolean {
  return DEVICE_ID.test(value) && isValidName(value)
}

/**
 * An ISO 8601 UTC time exactly as Date.prototype.toISOString writes it, with a four-digit year, so
 * comparing two as text compares them in time.
 */
function isIsoUtc(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value)) return false
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString() === value
}

const envelope = {
  v: z.literal(LOG_VERSION),
  id: z.string().regex(ULID),
  at: z.string().refine(isIsoUtc, { error: 'not an ISO UTC time' }),
  device: z.string().refine(isDeviceId, { error: 'not a device id' }),
}

const count = z.number().int().min(0).max(1_000_000)

export const attemptEventSchema = z
  .object({
    ...envelope,
    type: z.literal('attempt'),
    /** The `id` of the problem in its problem.md. */
    problem: z.string().min(1).max(128),
    /** The solution's file name in the problem's solutions folder. */
    solution: z.string().min(1).max(255),
    lang: z.enum(SOLUTION_LANGS),
    passed: count,
    total: count,
    durationMs: z.number().int().min(0),
    rating: z.enum(ATTEMPT_RATINGS).optional(),
  })
  .refine((event) => event.passed <= event.total, { error: 'more cases passed than exist' })

/** An id written in a file (a lesson's, a course's, an activity's): short text. */
const fileId = z.string().min(1).max(128)

/** A vault path exactly as the vault writes it: relative, '/' between valid names, in NFC. */
function isVaultPath(value: string): boolean {
  try {
    return value !== '' && normalizePath(value) === value
  } catch {
    return false
  }
}

const vaultPath = z.string().max(4096).refine(isVaultPath, { error: 'not a vault path' })

/** A lesson marked as done. */
export const lessonDoneEventSchema = z.object({
  ...envelope,
  type: z.literal('lesson-done'),
  /** The `id` in the lesson's frontmatter. */
  lesson: fileId,
  /** The `id` of the lesson's course. */
  course: fileId,
})

export const ACTIVITY_EVENT_KINDS = ['quiz', 'exercise'] as const

/** One answer to a quiz, or one run of an exercise against its cases. */
export const activityEventSchema = z
  .object({
    ...envelope,
    type: z.literal('activity'),
    /** The `id` in the activity block. */
    activity: fileId,
    /** The `id` of the lesson (or note) the block is in, when it has one. */
    lesson: fileId.optional(),
    /**
     * For a question of the bank (questions/…): the path of its topic's file when it was answered.
     * Never beside `lesson`. Answers are counted by `activity`, so moving the topic loses nothing.
     */
    topic: vaultPath
      .refine(isQuestionTopicPath, { error: 'a topic is a Markdown file under questions/' })
      .optional(),
    kind: z.enum(ACTIVITY_EVENT_KINDS),
    correct: z.boolean(),
    /** For an exercise: cases passed out of the total. */
    passed: count.optional(),
    total: count.optional(),
  })
  .refine(
    (event) =>
      event.passed === undefined || (event.total !== undefined && event.passed <= event.total),
    { error: 'passed needs a total at least as large' },
  )
  .refine((event) => event.lesson === undefined || event.topic === undefined, {
    error: 'an answer is of a lesson or of a topic, not both',
  })

export const REVIEW_KINDS = ['card', 'problem'] as const
/** 1 again, 2 hard, 3 good, 4 easy. */
export const REVIEW_RATINGS = [1, 2, 3, 4] as const

/** One review of a card (by the `id` in its block) or of a problem (by the `id` in problem.md). */
export const reviewEventSchema = z.object({
  ...envelope,
  type: z.literal('review'),
  item: fileId,
  kind: z.enum(REVIEW_KINDS),
  rating: z.union(REVIEW_RATINGS.map((rating) => z.literal(rating))),
})

/** A note marked as studied (for tracks), by the `id` in its frontmatter. */
export const studiedEventSchema = z.object({
  ...envelope,
  type: z.literal('studied'),
  note: fileId,
})

export const FOCUS_SUBJECT_KINDS = ['note', 'problem', 'lesson', 'course', 'drawing'] as const

/** Bounds on a focus session, in milliseconds of focused (not paused) time. */
export const FOCUS_LIMITS = {
  /** Shorter sessions are discarded, not recorded. */
  minDurationMs: 60_000,
  /** Longer sessions are refused as invalid input. */
  maxDurationMs: 4 * 60 * 60_000,
} as const

/**
 * What a focus session was about: its kind and the `id` written in it when it has one (ids
 * survive renames), else its vault path at that moment.
 */
export const focusSubjectSchema = z
  .object({
    kind: z.enum(FOCUS_SUBJECT_KINDS),
    id: fileId.optional(),
    path: z.string().min(1).max(4096).optional(),
  })
  .refine((subject) => subject.id !== undefined || subject.path !== undefined, {
    error: 'a subject needs an id or a path',
  })

/** A focus session that ended at `at`: `durationMs` of focused time from `startedAt`, pauses left out. */
export const focusEventSchema = z
  .object({
    ...envelope,
    type: z.literal('focus'),
    startedAt: z.string().refine(isIsoUtc, { error: 'not an ISO UTC time' }),
    durationMs: z.number().int().min(1).max(FOCUS_LIMITS.maxDurationMs),
    subject: focusSubjectSchema.optional(),
  })
  .refine((event) => Date.parse(event.startedAt) + event.durationMs <= Date.parse(event.at), {
    error: 'more focused time than between the start and the end',
  })

/** The marks a block of a roadmap can be given by hand (see roadmap-progress). */
export const ROADMAP_MARKS = ['done', 'doing', 'skip'] as const

/**
 * A block of a roadmap marked by hand: `track` is the `id` of the track's note, `node` the block's
 * key in it (as isRoadmapKey says), `status` the mark, null to take it away. The last one counts.
 */
export const roadmapNodeEventSchema = z.object({
  ...envelope,
  type: z.literal('roadmap-node'),
  track: fileId,
  node: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u),
  status: z.enum(ROADMAP_MARKS).nullable(),
})

/**
 * A mark's colour: one of MARK_COLORS (marks.ts), or a name a newer version knows, which this one
 * draws in its first colour rather than dropping the mark.
 */
const markColor = z.string().regex(/^[a-z][a-z-]{0,23}$/u)

/** Where a mark is: the passage itself, a little of the text around it, and where it began. */
export const markAnchorSchema = z.object({
  exact: z.string().min(1).max(MARK_LIMITS.quote),
  prefix: z.string().max(MARK_LIMITS.context),
  suffix: z.string().max(MARK_LIMITS.context),
  /** Offset of the passage in the lesson's text when it was marked: a hint, not an address. */
  start: z.number().int().min(0).max(100_000_000),
})

/**
 * A passage of a lesson marked with the highlighter (and maybe a comment). The mark is this
 * event: its `id` names it in later changes. The lesson's text is never written.
 */
export const markEventSchema = z.object({
  ...envelope,
  type: z.literal('mark'),
  /** The `id` in the lesson's frontmatter. */
  lesson: fileId,
  /** The `id` of the lesson's course. */
  course: fileId,
  anchor: markAnchorSchema,
  color: markColor,
  comment: z.string().min(1).max(MARK_LIMITS.comment).optional(),
})

/**
 * A change to a mark: its colour, its comment (null takes it away), or whether it is removed
 * (false brings it back). Each field of a mark takes its last change, by time and then id.
 */
export const markChangeEventSchema = z
  .object({
    ...envelope,
    type: z.literal('mark-change'),
    /** The `id` of the mark's `mark` event. */
    mark: z.string().regex(ULID),
    /** The mark's lesson, so a lesson's marks are found without the mark itself. */
    lesson: fileId,
    color: markColor.optional(),
    comment: z.string().min(1).max(MARK_LIMITS.comment).nullable().optional(),
    removed: z.boolean().optional(),
  })
  .refine(
    (event) =>
      event.color !== undefined || event.comment !== undefined || event.removed !== undefined,
    { error: 'a change changes something' },
  )

/** Every kind of event; later phases add theirs to this union. */
export const logEventSchema = z.discriminatedUnion('type', [
  attemptEventSchema,
  lessonDoneEventSchema,
  activityEventSchema,
  reviewEventSchema,
  studiedEventSchema,
  focusEventSchema,
  roadmapNodeEventSchema,
  markEventSchema,
  markChangeEventSchema,
])

export type AttemptEvent = z.infer<typeof attemptEventSchema>
export type LessonDoneEvent = z.infer<typeof lessonDoneEventSchema>
export type ActivityEvent = z.infer<typeof activityEventSchema>
export type ReviewEvent = z.infer<typeof reviewEventSchema>
export type StudiedEvent = z.infer<typeof studiedEventSchema>
export type FocusEvent = z.infer<typeof focusEventSchema>
export type FocusSubject = z.infer<typeof focusSubjectSchema>
export type RoadmapNodeEvent = z.infer<typeof roadmapNodeEventSchema>
export type RoadmapMark = (typeof ROADMAP_MARKS)[number]
export type MarkEvent = z.infer<typeof markEventSchema>
export type MarkChangeEvent = z.infer<typeof markChangeEventSchema>
export type MarkAnchor = z.infer<typeof markAnchorSchema>
export type MarkInput = Omit<MarkEvent, 'v' | 'id' | 'at' | 'device' | 'type'>
export type MarkChangeInput = Omit<MarkChangeEvent, 'v' | 'id' | 'at' | 'device' | 'type'>
export type ReviewKind = (typeof REVIEW_KINDS)[number]
export type ReviewRating = (typeof REVIEW_RATINGS)[number]
export type LogEvent = z.infer<typeof logEventSchema>
export type AttemptRating = (typeof ATTEMPT_RATINGS)[number]

/** An event the log refuses to write: not of a known shape, or for another device. */
export class InvalidEventError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidEventError'
  }
}

/** The event as the log writes it (known fields only, in schema order); throws InvalidEventError. */
export function checkEvent(value: unknown): LogEvent {
  const parsed = logEventSchema.safeParse(value)
  if (parsed.success) return parsed.data
  const issue = parsed.error.issues[0]
  const where = issue === undefined ? '' : issue.path.map(String).join('.')
  throw new InvalidEventError(
    `invalid event${where === '' ? '' : ` at ${where}`}: ${issue?.message ?? ''}`,
  )
}

export type AttemptInput = Omit<AttemptEvent, 'v' | 'id' | 'at' | 'device' | 'type'>

export type LessonDoneInput = Omit<LessonDoneEvent, 'v' | 'id' | 'at' | 'device' | 'type'>
export type ActivityInput = Omit<ActivityEvent, 'v' | 'id' | 'at' | 'device' | 'type'>
export type ReviewInput = Omit<ReviewEvent, 'v' | 'id' | 'at' | 'device' | 'type'>

function newEvent<T extends LogEvent>(
  type: T['type'],
  input: object,
  device: string,
  now: Date,
): T {
  return checkEvent({
    ...input,
    v: LOG_VERSION,
    id: ulid(now.getTime()),
    at: now.toISOString(),
    device,
    type,
  }) as T
}

/** A new attempt event of `device`, with a new id and `now` as its time. */
export function newAttemptEvent(
  input: AttemptInput,
  device: string,
  now: Date = new Date(),
): AttemptEvent {
  return newEvent<AttemptEvent>('attempt', input, device, now)
}

/** A new lesson-done event of `device`; throws InvalidEventError for unusable ids. */
export function newLessonDoneEvent(
  input: LessonDoneInput,
  device: string,
  now: Date = new Date(),
): LessonDoneEvent {
  return newEvent<LessonDoneEvent>('lesson-done', input, device, now)
}

/** A new activity event of `device`; throws InvalidEventError for unusable ids or counts. */
export function newActivityEvent(
  input: ActivityInput,
  device: string,
  now: Date = new Date(),
): ActivityEvent {
  return newEvent<ActivityEvent>('activity', input, device, now)
}

/** Order of the log: by time, then by id. */
export function compareEvents(a: LogEvent, b: LogEvent): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** A new review event of `device`; throws InvalidEventError for an unusable id, kind or rating. */
export function newReviewEvent(
  input: ReviewInput,
  device: string,
  now: Date = new Date(),
): ReviewEvent {
  return newEvent<ReviewEvent>('review', input, device, now)
}

/** A new studied event of `device` for the note whose id is `note`. */
export function newStudiedEvent(
  input: { note: string },
  device: string,
  now: Date = new Date(),
): StudiedEvent {
  return newEvent<StudiedEvent>('studied', input, device, now)
}

/**
 * A new roadmap-node event of `device`: the block `node` of the track whose id is `track` marked
 * `status` (null takes the mark away). Throws InvalidEventError for an unusable id, key or mark.
 */
export function newRoadmapNodeEvent(
  input: { track: string; node: string; status: RoadmapMark | null },
  device: string,
  now: Date = new Date(),
): RoadmapNodeEvent {
  return newEvent<RoadmapNodeEvent>('roadmap-node', input, device, now)
}

/** A new mark of `device` on a lesson's passage; throws InvalidEventError for unusable input. */
export function newMarkEvent(input: MarkInput, device: string, now: Date = new Date()): MarkEvent {
  return newEvent<MarkEvent>('mark', input, device, now)
}

/** A new change of `device` to the mark `input.mark`; throws InvalidEventError for unusable input. */
export function newMarkChangeEvent(
  input: MarkChangeInput,
  device: string,
  now: Date = new Date(),
): MarkChangeEvent {
  return newEvent<MarkChangeEvent>('mark-change', input, device, now)
}
