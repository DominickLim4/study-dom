import { z } from 'zod'
import type { Stat } from '@/platform/types'
import { extractActivities } from '@/vault/activities'
import { ACTIVITY_KINDS, ACTIVITY_LIMITS, type ActivityKind } from '@/vault/activity-format'
import {
  COURSE_LIMITS,
  LESSON_TYPE,
  readOutline,
  type CourseFacts,
  type LessonFacts,
  type OutlineEntry,
} from '@/vault/course-format'
import { readCourseFrontmatter, readLessonFrontmatter } from '@/vault/courses'
import { DECK_COLORS, DECK_LIMITS, type DeckFacts } from '@/vault/deck-format'
import { readDeckFrontmatter } from '@/vault/decks'
import {
  MAX_KEY_LENGTH,
  MAX_ROADMAP_NODES,
  readRoadmap,
  type RoadmapEntry,
  type RoadmapNodeKind,
} from '@/vault/roadmap-format'
import { MAX_TRACK_ITEMS, TRACK_TYPE } from '@/vault/tracks'
import { parseRoadmapCategory } from '@/vault/roadmap-categories'
import { BLOG_LIMITS, postFields } from '@/vault/blog'
import { CATEGORY_LIMITS } from '@/vault/course-category'
import { COURSE_DESCRIPTION_MAX, coursePresentation } from '@/vault/course-outline-edit'
import { isCalendarDate, localDate } from '@/vault/dates'
import { splitFrontmatter } from '@/vault/notes'
import { IMPORTANCE_LEVELS, type NoteMarker } from '@/vault/note-marker'
import { DIFFICULTIES, readProblemFrontmatter, type ProblemFacts } from '@/vault/problems'
import {
  READING_KINDS,
  READING_LIMITS,
  READING_STATUSES,
  READING_TYPE,
  readingFacts,
  safeReadingUrl,
  type ReadingFacts,
} from '@/vault/readings'
import { TASK_PRIORITIES, parseTasks, type ParsedTask } from '@/vault/tasks'
import { frontmatterFields, ownField, readFrontmatter } from './frontmatter'
import {
  CONTEXT_MAX_LENGTH,
  MAX_HEADINGS,
  MAX_LINKS,
  MAX_TAGS,
  addTags,
  analyzeBody,
  type AnalyzedLink,
} from './markdown'
import type { NoteHeading, NoteIssue } from './types'

/**
 * Version of what a NoteRecord holds and of the rules that extract it. A cache saved under another
 * version is discarded whole. Adding a fact to the per-note pass means adding a field and its
 * extractor to analyzeNote and recordSchema, and bumping this number.
 * 2: tasks; links also skip Obsidian %% comments.
 * 3: problem facts of problems/<slug>/problem.md; log files (see StoredIndex.logs).
 * 4: course facts and outline of courses/<folder>/course.md; lesson facts and activities of notes
 *    with `type: lesson`; log events lesson-done and activity.
 * 5: the card blocks of every note (valid ones and the broken ones' problems); review events.
 * 6: tracks (Markdown files under tracks/): title, type issue and items; events studied and focus.
 * 7: cards may be images on a side (front_image, back_image; text may then be ''); the frontmatter
 *    facts of a flashcard pack's deck.md (flashcards/…/<pack>/deck.md).
 * 8: the post facts of a note under blog/ with `type: post` (title, date, draft, created).
 * 9: a course's category (`category: Backend/Python`).
 * 10: tracks are read as roadmaps: their blocks (key, title, kind, parent), each item with its
 *     block, the format and the roadmap's problems; events roadmap-node.
 * 11: a roadmap's blocks go by their marks only (their items are references); a heading link is an
 *     item of its own (a course's section, with its state), and each block lists its items; a
 *     roadmap's category (`category: Linguagens`).
 * 12: a course's description (its presentation paragraph, as plain text).
 * 13: a note's importance marker (`marker: alta`, `marker: ["fixada","media"]`).
 * 14: a fenced block at the margin right after a list (past a blank line) is at the top level, so
 *     a card there is read, no longer reported as inside the list.
 * 15: each link's line in the body (the vault's health shows where a broken link is); the reading
 *     facts of a note with `type: reading` (link, kind, state, day added).
 * 16: log events mark and mark-change (a log cached by an older version left them out as unknown).
 * 17: the quizzes of a topic of the question bank (questions/…/<topic>.md), valid and broken; the
 *     log's activity events may carry the `topic` of the question answered.
 */
export const INDEX_VERSION = 17
/** A roadmap's problems kept as issues of its track; the rest are counted in the last one. */
export const MAX_ROADMAP_ISSUES = 50
/** A block's title is cut to this length in the index. */
export const MAX_NODE_TITLE = 300
/** Beyond this count a note's extra cards are left out of the index. */
export const MAX_CARDS = ACTIVITY_LIMITS.maxBlocks
/** Beyond this count a note's extra tasks are left out of the index. */
export const MAX_TASKS = 5000

/** What a course.md says: its frontmatter facts (outline issues included) and its outline. */
export interface CourseRecord extends CourseFacts {
  modules: string[]
  lessons: OutlineEntry[]
  /** The presentation before the outline, as plain text on one line (see coursePresentation). */
  description?: string
}

/** What a lesson says: its frontmatter facts and the activities of its body. */
export interface LessonRecord extends LessonFacts {
  /** The valid activities, in body order, each id once. */
  activities: { id: string; kind: ActivityKind }[]
  /** Activity blocks that could not be read (invalid, repeated id, inside a list…). */
  broken: number
}

/**
 * Everything the index derives from one note's own text: facts that do not depend on any other
 * file, so they can be cached against the note's stat. Link resolution and backlinks depend on the
 * other files and are always recomputed.
 */
export interface NoteRecord {
  /** The stat of the exact text these facts were taken from. */
  size: number
  mtime: number
  id?: string
  created?: string
  /** The importance marker of its frontmatter, when it has one (see note-marker.ts). */
  marker?: NoteMarker
  tags: string[]
  headings: NoteHeading[]
  links: AnalyzedLink[]
  /** The body as plain text, for search and snippets. */
  text: string
  tasks: ParsedTask[]
  /** Only 'frontmatter' issues are part of a record: the others mean there is no record. */
  issue?: NoteIssue
  /** For a problem's problem.md: what its frontmatter says as a problem. */
  problem?: ProblemFacts
  /** For a course's course.md (see isCoursePath). */
  course?: CourseRecord
  /** For a note with `type: lesson`. */
  lesson?: LessonRecord
  /** The valid card blocks of the note, in body order, each id once; absent when none. */
  cards?: CardRecord[]
  /** Card blocks that cannot be reviewed, with the first reason; absent when none. */
  cardIssues?: { line: number; message: string }[]
  /** For a note under tracks/ (see isTrackPath). */
  track?: TrackRecord
  /** For a pack's deck.md (see isDeckPath). */
  deck?: DeckFacts
  /** For a note under blog/ whose frontmatter says `type: post`. */
  post?: PostRecord
  /** For a note whose frontmatter says `type: reading`, wherever it is (see readings.ts). */
  reading?: ReadingFacts
  /** For a topic of the question bank (see isQuestionTopicPath). */
  questions?: QuestionsRecord
}

/** A topic's quizzes: the valid ones (id and line, each id once) and the broken ones' reasons. */
export interface QuestionsRecord {
  quizzes: { id: string; line: number }[]
  broken: { line: number; message: string }[]
}

/** What a post says, as the blog reads it (see parsePost). */
export interface PostRecord {
  title?: string
  /** 'AAAA-MM-DD': the frontmatter `date`, else the local day it was created, else of its file. */
  date: string
  /** Only `draft: false` publishes. */
  draft: boolean
  /** The note's `created`, as an ISO time, when it has one. */
  created?: string
}

/**
 * What a track says, read as a roadmap (see readRoadmap): its title, its blocks in reading order,
 * its vault items (each with its block) as written, and what is wrong with it.
 */
export interface TrackRecord {
  title?: string
  /** 'roadmap': written as a roadmap; 'track': an old track (each item a main block). */
  format: 'roadmap' | 'track'
  nodes: TrackNodeRecord[]
  items: RoadmapEntry[]
  /** Its category's name (`category: Linguagens`), when it has a valid one. */
  category?: string
  issues: { field: 'frontmatter' | 'type' | 'category' | 'roadmap'; message: string }[]
}

/** A block of a track's roadmap, as the index keeps it (titles cut to MAX_NODE_TITLE). */
export interface TrackNodeRecord {
  key: string
  title: string
  kind: RoadmapNodeKind
  parent?: string
}

/**
 * A card of a note: its id, text ('' for a side that is only an image), its image fields as
 * written, and the 0-based line of its block in the body.
 */
export interface CardRecord {
  id: string
  front: string
  back: string
  frontImage?: string
  backImage?: string
  line: number
}

/**
 * `problem`: the note is a problem's problem.md (see isProblemPath); `course`: a course's course.md
 * (see isCoursePath); their facts are taken too. A note whose frontmatter says `type: lesson` gets
 * its lesson facts and activities.
 */
export function analyzeNote(
  text: string,
  stat: Stat,
  options: {
    problem?: boolean
    course?: boolean
    track?: boolean
    deck?: boolean
    post?: boolean
    /** A topic of the question bank: its quizzes are taken. */
    questions?: boolean
  } = {},
): NoteRecord {
  const { frontmatterRaw, body } = splitFrontmatter(text)
  const front = readFrontmatter(frontmatterRaw)
  const analysis = analyzeBody(body)
  const tags: string[] = []
  addTags(tags, new Set(), [...front.tags, ...analysis.tags])
  const record: NoteRecord = {
    size: stat.size,
    mtime: stat.mtime,
    tags,
    headings: analysis.headings,
    links: analysis.links,
    text: analysis.text,
    tasks: parseTasks(body).slice(0, MAX_TASKS),
  }
  if (front.id !== undefined) record.id = front.id
  if (front.created !== undefined) record.created = front.created
  if (front.marker !== undefined) record.marker = front.marker
  if (front.problem !== undefined) record.issue = { code: 'frontmatter', message: front.problem }
  if (options.problem === true) record.problem = readProblemFrontmatter(frontmatterRaw)
  if (options.course === true) {
    const facts = readCourseFrontmatter(frontmatterRaw)
    const outline = readOutline(body)
    record.course = {
      ...facts,
      issues: [...facts.issues, ...outline.issues],
      modules: outline.modules,
      lessons: outline.lessons,
    }
    const description = coursePresentation(body).text
    if (description !== '') record.course.description = description
  }
  if (options.track === true) {
    const issues: TrackRecord['issues'] = []
    if (front.problem !== undefined) issues.push({ field: 'frontmatter', message: front.problem })
    else if (front.type !== TRACK_TYPE) issues.push({ field: 'type', message: 'no "type: track"' })
    const reading = readRoadmap(body)
    const problems = reading.problems.map((problem) => ({
      field: 'roadmap' as const,
      message: `${problem.line < 0 ? '' : `line ${String(problem.line + 1)}: `}${problem.message} (${problem.code})`,
    }))
    if (problems.length > MAX_ROADMAP_ISSUES) {
      const more = problems.length - MAX_ROADMAP_ISSUES + 1
      problems.splice(MAX_ROADMAP_ISSUES - 1)
      problems.push({ field: 'roadmap', message: `${String(more)} more problems` })
    }
    let category: string | undefined
    if (front.problem === undefined) {
      const fields = frontmatterFields(frontmatterRaw)
      const value = 'data' in fields ? ownField(fields.data, 'category') : undefined
      if (value !== undefined && value !== null) {
        const name = parseRoadmapCategory(value)
        if (name === null) issues.push({ field: 'category', message: 'not a category name' })
        else category = name
      }
    }
    issues.push(...problems)
    record.track = {
      format: reading.format,
      nodes: reading.roadmap.nodes.map((node) => {
        const kept: TrackNodeRecord = {
          key: node.key,
          title: node.title.slice(0, MAX_NODE_TITLE),
          kind: node.kind,
        }
        if (node.parent !== undefined) kept.parent = node.parent
        return kept
      }),
      items: reading.entries,
      issues,
    }
    if (front.title !== undefined) record.track.title = front.title
    if (category !== undefined) record.track.category = category
  }
  if (options.deck === true) record.deck = readDeckFrontmatter(frontmatterRaw)
  if (options.post === true) {
    const fields = postFields(frontmatterRaw)
    if (fields !== null) {
      const date = fields.date ?? localDate(fields.created ?? new Date(stat.mtime))
      const post: PostRecord = {
        date: isCalendarDate(date) ? date : localDate(new Date(stat.mtime)),
        draft: fields.draft,
      }
      if (fields.title !== null) post.title = fields.title
      const created = fields.created?.toISOString()
      // A year beyond four digits is not a time the cache can hold (nor a real one).
      if (created !== undefined && /^\d{4}-/u.test(created)) post.created = created
      record.post = post
    }
  }
  if (front.type === READING_TYPE) {
    const fields = frontmatterFields(frontmatterRaw)
    if ('data' in fields) record.reading = readingFacts(fields.data)
  }
  const isLesson = front.type === LESSON_TYPE
  const isTopic = options.questions === true
  // Only a body that names a card, a lesson or a topic of questions can hold blocks worth reading.
  const blocks = isLesson || isTopic || body.includes('card') ? extractActivities(body) : []
  for (const block of blocks) {
    if (block.kind !== 'card') continue
    if (block.activity?.kind === 'card') {
      const { id, front: cardFront, back, frontImage, backImage } = block.activity
      record.cards ??= []
      if (record.cards.length < MAX_CARDS) {
        const card: CardRecord = { id, front: cardFront, back, line: block.line }
        if (frontImage !== undefined) card.frontImage = frontImage
        if (backImage !== undefined) card.backImage = backImage
        record.cards.push(card)
      }
    } else {
      record.cardIssues ??= []
      const [problem] = block.problems
      if (record.cardIssues.length < MAX_CARDS && problem !== undefined) {
        record.cardIssues.push({
          line: block.line,
          message: problem.where === '' ? problem.message : `${problem.where}: ${problem.message}`,
        })
      }
    }
  }
  if (isTopic) {
    const questions: QuestionsRecord = { quizzes: [], broken: [] }
    for (const block of blocks) {
      if (block.kind !== 'quiz') continue
      if (block.activity !== undefined) {
        questions.quizzes.push({ id: block.activity.id, line: block.line })
        continue
      }
      const [problem] = block.problems
      questions.broken.push({
        line: block.line,
        message:
          problem === undefined
            ? 'the block cannot be read'
            : problem.where === ''
              ? problem.message
              : `${problem.where}: ${problem.message}`,
      })
    }
    record.questions = questions
  }
  if (isLesson) {
    const activities = blocks.flatMap((block) =>
      block.activity === undefined ? [] : [{ id: block.activity.id, kind: block.activity.kind }],
    )
    record.lesson = {
      ...readLessonFrontmatter(frontmatterRaw),
      activities,
      broken: blocks.length - activities.length,
    }
  }
  return record
}

const range = z
  .object({ start: z.number().int().min(0), end: z.number().int().min(0) })
  .refine((value) => value.start <= value.end)

const calendarDate = z.string().refine(isCalendarDate)

const taskSchema = z.object({
  line: z.number().int().min(0),
  raw: z.string(),
  checked: z.boolean(),
  text: z.string(),
  due: calendarDate.optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  done: calendarDate.optional(),
  depth: z.number().int().min(0),
})

const label = z.string().min(1).max(100)

const problemSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  title: z.string().min(1).max(200).optional(),
  difficulty: z.enum(DIFFICULTIES).optional(),
  topics: z.array(label).max(100),
  patterns: z.array(label).max(100),
  source: z.string().min(1).max(2048).optional(),
  issues: z
    .array(
      z.object({
        field: z.enum([
          'file',
          'frontmatter',
          'type',
          'id',
          'title',
          'difficulty',
          'topics',
          'patterns',
          'source',
        ]),
        message: z.string(),
      }),
    )
    .max(20),
})

/** Problem facts read back, with optional fields left out rather than undefined. */
function toProblemFacts(value: z.infer<typeof problemSchema>): ProblemFacts {
  const { id, title, difficulty, source, ...rest } = value
  const facts: ProblemFacts = rest
  if (id !== undefined) facts.id = id
  if (title !== undefined) facts.title = title
  if (difficulty !== undefined) facts.difficulty = difficulty
  if (source !== undefined) facts.source = source
  return facts
}

const shortText = (max: number) => z.string().min(1).max(max)
const issueList = <T extends readonly [string, ...string[]]>(fields: T) =>
  z.array(z.object({ field: z.enum(fields), message: z.string() })).max(1000)

const courseSchema = z.object({
  id: shortText(COURSE_LIMITS.maxIdLength).optional(),
  title: shortText(COURSE_LIMITS.maxTitleLength).optional(),
  level: shortText(COURSE_LIMITS.maxLevelLength).optional(),
  language: shortText(64).optional(),
  origin: z
    .object({
      by: shortText(COURSE_LIMITS.maxOriginLength).optional(),
      at: shortText(64).optional(),
    })
    .optional(),
  category: z
    .array(shortText(CATEGORY_LIMITS.maxNameLength))
    .min(1)
    .max(CATEGORY_LIMITS.maxDepth)
    .optional(),
  issues: issueList([
    'file',
    'frontmatter',
    'type',
    'id',
    'title',
    'level',
    'language',
    'origin',
    'category',
    'outline',
  ]),
  modules: z.array(z.string()).max(COURSE_LIMITS.maxModules),
  description: z.string().min(1).max(COURSE_DESCRIPTION_MAX).optional(),
  lessons: z
    .array(
      z.object({
        target: z.string().min(1),
        title: z.string().min(1).optional(),
        module: z.number().int().min(-1),
        line: z.number().int().min(0),
      }),
    )
    .max(COURSE_LIMITS.maxLessons),
})

const lessonSchema = z.object({
  id: shortText(COURSE_LIMITS.maxIdLength).optional(),
  title: shortText(COURSE_LIMITS.maxTitleLength).optional(),
  course: shortText(COURSE_LIMITS.maxIdLength).optional(),
  issues: issueList(['file', 'frontmatter', 'type', 'id', 'title', 'course']),
  activities: z
    .array(z.object({ id: shortText(ACTIVITY_LIMITS.maxIdLength), kind: z.enum(ACTIVITY_KINDS) }))
    .max(ACTIVITY_LIMITS.maxBlocks),
  broken: z.number().int().min(0),
})

/** Removes keys whose value is undefined (exact optional property types). */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T
}

function toCourseRecord(value: z.infer<typeof courseSchema>): CourseRecord {
  const { origin, lessons, ...rest } = value
  // The schema checked every field; only undefined values are dropped here.
  const record = {
    ...defined(rest),
    lessons: lessons.map((entry) => defined(entry) as OutlineEntry),
  } as CourseRecord
  if (origin !== undefined) record.origin = defined(origin) as NonNullable<CourseRecord['origin']>
  return record
}

const recordSchema = z.object({
  size: z.number().int().min(0),
  mtime: z.number(),
  id: z.string().min(1).max(128).optional(),
  created: z.string().min(1).max(64).optional(),
  marker: z
    .object({ importance: z.enum(IMPORTANCE_LEVELS).nullable(), pinned: z.boolean() })
    .optional(),
  tags: z.array(z.string().min(1).max(100)).max(MAX_TAGS),
  headings: z
    .array(z.object({ level: z.number().int().min(1).max(6), text: z.string().min(1) }))
    .max(MAX_HEADINGS),
  links: z
    .array(
      z
        .object({
          target: z.string(),
          heading: z.string().optional(),
          embed: z.boolean(),
          context: z.string().max(CONTEXT_MAX_LENGTH),
          mention: range,
          line: z.number().int().min(0),
        })
        .refine((link) => link.mention.end <= link.context.length),
    )
    .max(MAX_LINKS),
  text: z.string(),
  tasks: z.array(taskSchema).max(MAX_TASKS),
  issue: z.object({ code: z.literal('frontmatter'), message: z.string() }).optional(),
  problem: problemSchema.optional(),
  course: courseSchema.optional(),
  lesson: lessonSchema.optional(),
  cards: z
    .array(
      z
        .object({
          id: shortText(ACTIVITY_LIMITS.maxIdLength),
          front: z.string().max(ACTIVITY_LIMITS.maxTextLength),
          back: z.string().max(ACTIVITY_LIMITS.maxTextLength),
          frontImage: shortText(ACTIVITY_LIMITS.maxImageRefLength).optional(),
          backImage: shortText(ACTIVITY_LIMITS.maxImageRefLength).optional(),
          line: z.number().int().min(0),
        })
        .refine((card) => card.front !== '' || card.frontImage !== undefined)
        .refine((card) => card.back !== '' || card.backImage !== undefined),
    )
    .min(1)
    .max(MAX_CARDS)
    .optional(),
  cardIssues: z
    .array(z.object({ line: z.number().int().min(0), message: z.string() }))
    .min(1)
    .max(MAX_CARDS)
    .optional(),
  track: z
    .object({
      title: shortText(200).optional(),
      format: z.enum(['roadmap', 'track']),
      nodes: z
        .array(
          z.object({
            key: z.string().min(1).max(MAX_KEY_LENGTH),
            title: z.string().max(MAX_NODE_TITLE),
            kind: z.enum(['main', 'topic']),
            parent: z.string().min(1).max(MAX_KEY_LENGTH).optional(),
          }),
        )
        .max(MAX_ROADMAP_NODES),
      items: z
        .array(
          z.object({
            target: z.string().min(1),
            heading: z.string().min(1).optional(),
            alias: z.string().min(1).optional(),
            text: z.string(),
            line: z.number().int().min(0),
            node: z.string().min(1).max(MAX_KEY_LENGTH),
          }),
        )
        .max(MAX_TRACK_ITEMS),
      category: shortText(CATEGORY_LIMITS.maxNameLength).optional(),
      issues: issueList(['frontmatter', 'type', 'category', 'roadmap']),
    })
    .optional(),
  deck: z
    .object({
      id: shortText(DECK_LIMITS.maxIdLength).optional(),
      title: shortText(DECK_LIMITS.maxTitleLength).optional(),
      description: shortText(DECK_LIMITS.maxDescriptionLength).optional(),
      cover: shortText(DECK_LIMITS.maxMediaRefLength).optional(),
      color: z.enum(DECK_COLORS).optional(),
      issues: issueList([
        'file',
        'frontmatter',
        'type',
        'id',
        'title',
        'description',
        'cover',
        'color',
        'place',
        'media',
      ]),
    })
    .optional(),
  post: z
    .object({
      title: shortText(BLOG_LIMITS.title).optional(),
      date: calendarDate,
      draft: z.boolean(),
      created: z.iso.datetime().optional(),
    })
    .optional(),
  reading: z
    .object({
      id: shortText(READING_LIMITS.maxIdLength).optional(),
      title: shortText(READING_LIMITS.maxTitleLength).optional(),
      // A cached link is checked again: only a safe one may ever reach a page as a link.
      url: z
        .string()
        .refine((url) => safeReadingUrl(url) === url)
        .optional(),
      kind: z.enum(READING_KINDS).optional(),
      status: z.enum(READING_STATUSES),
      added: calendarDate.optional(),
      issues: issueList(['id', 'title', 'url', 'kind', 'status', 'added']).max(10),
    })
    .optional(),
  questions: z
    .object({
      quizzes: z
        .array(
          z.object({
            id: shortText(ACTIVITY_LIMITS.maxIdLength),
            line: z.number().int().min(0),
          }),
        )
        .max(ACTIVITY_LIMITS.maxBlocks),
      broken: z
        .array(z.object({ line: z.number().int().min(0), message: z.string() }))
        .max(ACTIVITY_LIMITS.maxBlocks + 1),
    })
    .optional(),
})

/** A record read back from the cache, or null when it does not have the shape of one. */
export function parseRecord(value: unknown): NoteRecord | null {
  const parsed = recordSchema.safeParse(value)
  if (!parsed.success) return null
  const {
    id,
    created,
    marker,
    issue,
    links,
    tasks,
    problem,
    course,
    lesson,
    cards,
    cardIssues,
    track,
    deck,
    post,
    reading,
    questions,
    ...rest
  } = parsed.data
  const record: NoteRecord = {
    ...rest,
    links: links.map(({ heading, ...link }) =>
      heading === undefined ? link : { ...link, heading },
    ),
    tasks: tasks.map(({ due, priority, done, ...fields }) => {
      const task: ParsedTask = fields
      if (due !== undefined) task.due = due
      if (priority !== undefined) task.priority = priority
      if (done !== undefined) task.done = done
      return task
    }),
  }
  if (id !== undefined) record.id = id
  if (created !== undefined) record.created = created
  if (marker !== undefined) record.marker = marker
  if (issue !== undefined) record.issue = issue
  if (problem !== undefined) record.problem = toProblemFacts(problem)
  if (course !== undefined) record.course = toCourseRecord(course)
  if (lesson !== undefined) record.lesson = defined(lesson) as LessonRecord
  if (cards !== undefined) record.cards = cards.map((card) => defined(card) as CardRecord)
  if (deck !== undefined) record.deck = defined(deck) as DeckFacts
  if (post !== undefined) record.post = defined(post) as PostRecord
  if (reading !== undefined) record.reading = defined(reading) as ReadingFacts
  if (cardIssues !== undefined) record.cardIssues = cardIssues
  if (questions !== undefined) record.questions = questions
  if (track !== undefined) {
    // The schema checked every field; only undefined values are dropped here.
    record.track = {
      ...defined(track),
      nodes: track.nodes.map((node) => defined(node) as TrackNodeRecord),
      items: track.items.map((item) => defined(item) as RoadmapEntry),
    } as TrackRecord
  }
  return record
}
