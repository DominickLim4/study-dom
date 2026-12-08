import { z } from 'zod'
import { COURSE_LIMITS } from '@/vault/course-format'
import { CATEGORY_LIMITS } from '@/vault/course-category'
import { PACKAGE_LIMITS } from '@/vault/package-format'
import { OUTLINE_LIMITS } from '@/vault/roadmap-outline'

// The shapes the tools accept. Everything here is written by a model: untrusted. Every object is
// strict (an unknown key is refused, so a misspelt field never passes silently), every string and
// list is bounded, and text cannot carry control characters or the marks that reorder text on
// screen. What the app's own rules check (file names, categories, links, activities) is checked
// again by the app's code downstream; these bounds come first, before anything is read.

/** Bounds of the MCP tools that the app has no constant for; format_guide prints them. */
export const TOOL_LIMITS = {
  /** A title of a roadmap, block, topic, resource or course. */
  maxTitle: COURSE_LIMITS.maxTitleLength,
  /** A short text: a roadmap's description, a block's or topic's text. */
  maxText: 4000,
  /** A note after a reference or a resource. */
  maxNote: 300,
  /** A path or a title used to find something in the vault. */
  maxLookup: 500,
  maxUrl: 2000,
  topicsPerBlock: 30,
  subtopicsPerTopic: 20,
  resourcesPerBlock: 10,
  referencesPerBlock: 10,
  /** Lesson files in one course: the package's file limit, course.md aside. */
  maxLessonFiles: PACKAGE_LIMITS.maxFiles - 1,
  /** The Markdown of one lesson, in UTF-8 bytes (room left for its frontmatter). */
  maxLessonBytes: PACKAGE_LIMITS.maxTextBytes - 4096,
  maxCourseBytes: PACKAGE_LIMITS.maxTotalBytes,
} as const

// C0 and C1 controls (tab, line feed and carriage return aside), and the bidirectional overrides
// and isolates that make text read differently from what it is.
// eslint-disable-next-line no-control-regex -- refusing them is the point
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u
const LINE_BREAK = /[\r\n\u2028\u2029]/u

/** One line of text: trimmed, not empty, at most `max` characters. */
export function line(max: number, description: string) {
  return z
    .string()
    .trim()
    .min(1, 'must not be empty')
    .max(max, `must be at most ${String(max)} characters`)
    .refine((text) => !CONTROL.test(text), 'must not contain control characters')
    .refine((text) => !LINE_BREAK.test(text), 'must be a single line')
    .describe(description)
}

/** Text that may span lines (Markdown), at most `max` characters. */
export function text(max: number, description: string) {
  return z
    .string()
    .max(max, `must be at most ${String(max)} characters`)
    .refine((value) => !CONTROL.test(value), 'must not contain control characters')
    .describe(description)
}

export function isWebAddress(value: string): boolean {
  if (/[\s<>]/u.test(value)) return false
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
  } catch {
    return false
  }
}

const resource = z
  .strictObject({
    title: line(TOOL_LIMITS.maxTitle, 'What the link is, as shown to the person.'),
    url: z
      .string()
      .trim()
      .max(TOOL_LIMITS.maxUrl)
      .refine(isWebAddress, 'must be an http:// or https:// address with no spaces')
      .describe('An http(s) address you are sure exists (official docs, open books).'),
    note: line(TOOL_LIMITS.maxNote, 'Optional short note shown after the link.').optional(),
  })
  .describe('An outside resource to study from.')

const reference = z
  .strictObject({
    path: line(
      TOOL_LIMITS.maxLookup,
      'Vault-relative path of an item, as list_courses/get_course/list_roadmaps show it (e.g. "courses/Python/course.md" or "notes/Heap.md").',
    ).optional(),
    title: line(
      TOOL_LIMITS.maxLookup,
      'Exact title of a note, lesson, course, problem or roadmap in the vault.',
    ).optional(),
    note: line(TOOL_LIMITS.maxNote, 'Optional short note shown after the item.').optional(),
  })
  .refine(
    (value) => (value.path === undefined) !== (value.title === undefined),
    'give exactly one of "path" or "title"',
  )
  .describe('An item already in the vault to link from this block (by path or by exact title).')

const nodeFields = {
  title: line(TOOL_LIMITS.maxTitle, 'Short title, up to about six words, no numbering.'),
  text: text(
    TOOL_LIMITS.maxText,
    'Optional short Markdown explaining the block in one or two sentences. Plain paragraphs only: no headings and no list items (use topics for those).',
  ).optional(),
  resources: z.array(resource).max(TOOL_LIMITS.resourcesPerBlock).optional(),
  references: z.array(reference).max(TOOL_LIMITS.referencesPerBlock).optional(),
}

const subtopic = z.strictObject(nodeFields)

const topic = z.strictObject({
  ...nodeFields,
  subtopics: z.array(subtopic).max(TOOL_LIMITS.subtopicsPerTopic).optional(),
})

const block = z.strictObject({
  ...nodeFields,
  topics: z.array(topic).max(TOOL_LIMITS.topicsPerBlock).optional(),
})

export const createRoadmapInput = z.strictObject({
  title: line(TOOL_LIMITS.maxTitle, 'The roadmap title; also its file name in tracks/.'),
  description: text(
    TOOL_LIMITS.maxText,
    'Optional one or two sentences about the roadmap (plain paragraph).',
  ).optional(),
  category: line(
    CATEGORY_LIMITS.maxNameLength,
    'Optional category: one name (no "/"), such as "Linguagens". Prefer one vault_overview lists.',
  ).optional(),
  blocks: z
    .array(block)
    .min(OUTLINE_LIMITS.minBlocks)
    .max(OUTLINE_LIMITS.maxBlocks)
    .describe('The main blocks, in study order (the spine of the map).'),
})
export type CreateRoadmapInput = z.infer<typeof createRoadmapInput>
export type RoadmapNodeInput = z.infer<typeof subtopic>

export const lookup = (description: string) => line(TOOL_LIMITS.maxLookup, description)

export const getRoadmapInput = z.strictObject({
  roadmap: lookup('The roadmap: its path ("tracks/Python.md") or its exact title.'),
})

export const listRoadmapsInput = z.strictObject({})
export const listCoursesInput = z.strictObject({})
export const overviewInput = z.strictObject({})

export const formatGuideInput = z.strictObject({
  topic: z
    .enum(['roadmap', 'course', 'all'])
    .optional()
    .describe('Which format to explain; "all" when absent.'),
})

const lessonMarkdown = text(
  TOOL_LIMITS.maxLessonBytes,
  'The lesson body in Markdown, without frontmatter. May contain activity blocks (quiz, exercise, card) as format_guide describes; do not write ids.',
)

export const getCourseInput = z.strictObject({
  course: lookup(
    'The course: its folder ("courses/Python"), its course.md path, or its exact title.',
  ),
  lesson: lookup(
    'Optional: a lesson of the course, by its outline name ("03-heaps") or its exact title. Without it, the outline is returned.',
  ).optional(),
})

export const createCourseInput = z.strictObject({
  title: line(COURSE_LIMITS.maxTitleLength, 'The course title; also its folder name in courses/.'),
  level: line(COURSE_LIMITS.maxLevelLength, 'Optional level, e.g. "iniciante".').optional(),
  category: line(
    CATEGORY_LIMITS.maxNameLength * CATEGORY_LIMITS.maxDepth + CATEGORY_LIMITS.maxDepth,
    'Optional category path of 1 to 4 names separated by "/", e.g. "Backend/Python".',
  ).optional(),
  language: line(16, 'Optional language tag of the content: "pt", "en", "pt-BR".').optional(),
  description: text(
    TOOL_LIMITS.maxText,
    'Optional short presentation: what the course teaches and for whom (one paragraph).',
  ).optional(),
  modules: z
    .array(
      z.strictObject({
        title: line(COURSE_LIMITS.maxTitleLength, 'Module title.'),
        lessons: z
          .array(
            z.strictObject({
              title: line(COURSE_LIMITS.maxTitleLength, 'Lesson title.'),
              markdown: lessonMarkdown
                .optional()
                .describe(
                  'The lesson body (Markdown, no frontmatter). Leave it out to keep the lesson pending: it shows in the outline and can be written later with write_lesson.',
                ),
            }),
          )
          .min(1)
          .max(TOOL_LIMITS.maxLessonFiles),
      }),
    )
    .min(1)
    .max(COURSE_LIMITS.maxModules)
    .describe('Modules in order, each with its lessons in order.'),
})
export type CreateCourseInput = z.infer<typeof createCourseInput>

export const writeLessonInput = z.strictObject({
  course: lookup(
    'The course: its folder ("courses/Python"), its course.md path, or its exact title.',
  ),
  lesson: lookup('The pending lesson: its outline name ("03-heaps") or its exact title.'),
  markdown: lessonMarkdown,
})

export const addLessonInput = z.strictObject({
  course: lookup(
    'The course: its folder ("courses/Python"), its course.md path, or its exact title.',
  ),
  title: line(COURSE_LIMITS.maxTitleLength, 'The new lesson title.'),
  module: line(
    COURSE_LIMITS.maxTitleLength,
    'Optional module title (as get_course lists it). Absent: the last module.',
  ).optional(),
  position: z
    .number()
    .int()
    .min(1)
    .max(COURSE_LIMITS.maxLessons)
    .optional()
    .describe('Optional 1-based position among the lessons of that module. Absent: at the end.'),
  markdown: lessonMarkdown
    .optional()
    .describe(
      'The lesson body. Leave it out to add the lesson as pending (write it later with write_lesson).',
    ),
})
