import { z } from 'zod'
import type { Stat } from '@/platform/types'
import { isCalendarDate } from '@/vault/dates'
import { splitFrontmatter } from '@/vault/notes'
import { TASK_PRIORITIES, parseTasks, type ParsedTask } from '@/vault/tasks'
import { readFrontmatter } from './frontmatter'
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
 */
export const INDEX_VERSION = 2
/** Beyond this count a note's extra tasks are left out of the index. */
export const MAX_TASKS = 5000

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
  tags: string[]
  headings: NoteHeading[]
  links: AnalyzedLink[]
  /** The body as plain text, for search and snippets. */
  text: string
  tasks: ParsedTask[]
  /** Only 'frontmatter' issues are part of a record: the others mean there is no record. */
  issue?: NoteIssue
}

export function analyzeNote(text: string, stat: Stat): NoteRecord {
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
  if (front.problem !== undefined) record.issue = { code: 'frontmatter', message: front.problem }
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

const recordSchema = z.object({
  size: z.number().int().min(0),
  mtime: z.number(),
  id: z.string().min(1).max(128).optional(),
  created: z.string().min(1).max(64).optional(),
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
        })
        .refine((link) => link.mention.end <= link.context.length),
    )
    .max(MAX_LINKS),
  text: z.string(),
  tasks: z.array(taskSchema).max(MAX_TASKS),
  issue: z.object({ code: z.literal('frontmatter'), message: z.string() }).optional(),
})

/** A record read back from the cache, or null when it does not have the shape of one. */
export function parseRecord(value: unknown): NoteRecord | null {
  const parsed = recordSchema.safeParse(value)
  if (!parsed.success) return null
  const { id, created, issue, links, tasks, ...rest } = parsed.data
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
  if (issue !== undefined) record.issue = issue
  return record
}
