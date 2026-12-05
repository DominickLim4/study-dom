import { parseDocument } from 'yaml'
import { frontmatterYaml } from '@/vault/notes'
import { MARKER_KEY, isImportant, markerOfValue, type NoteMarker } from '@/vault/note-marker'
import { addTags, isValidTag } from './markdown'

/** Frontmatter longer than this (in characters) is not parsed; the note's body is still indexed. */
export const MAX_FRONTMATTER_LENGTH = 64 * 1024
const MAX_ID_LENGTH = 128
const MAX_CREATED_LENGTH = 64
const MAX_TYPE_LENGTH = 64
const MAX_TITLE_LENGTH = 200
const MAX_TAGS = 200
/** Aliases a document may expand; far above what a person writes, far below a resource attack. */
const MAX_ALIAS_COUNT = 100

export interface FrontmatterFacts {
  id?: string
  created?: string
  /** What the note is, as `type: lesson`; short text, compared exactly. */
  type?: string
  /** A `title` to show instead of the file name (typed notes: tracks, lessons…). */
  title?: string
  tags: string[]
  /** The importance marker (`marker: alta`), when it says anything this version knows. */
  marker?: NoteMarker
  /** Why the frontmatter could not be read; nothing was taken from it then. */
  problem?: string
}

function shortString(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' || trimmed.length > max ? undefined : trimmed
}

function tagValues(value: unknown): string[] {
  const items = Array.isArray(value) ? (value as unknown[]) : [value]
  const tags: string[] = []
  for (const item of items.slice(0, MAX_TAGS)) {
    if (typeof item !== 'string' && typeof item !== 'number') continue
    for (const part of String(item).split(/[,\s]+/u)) {
      const tag = part.replace(/^#+/u, '')
      if (isValidTag(tag)) tags.push(tag)
    }
  }
  return tags
}

/**
 * The fields of a frontmatter block (as split by splitFrontmatter): `data` when it is a readable
 * mapping (an empty block or none gives `{}`), otherwise `problem` says why it is not. The values
 * are untrusted. Invalid YAML, a value that is not a mapping, or a document too large or too
 * self-referencing to expand is a problem.
 */
export function frontmatterFields(
  raw: string | null,
): { data: Record<string, unknown> } | { problem: string } {
  if (raw === null) return { data: {} }
  const yaml = frontmatterYaml(raw)
  if (yaml === null) return { problem: 'not a frontmatter block' }
  if (yaml.length > MAX_FRONTMATTER_LENGTH)
    return { problem: 'the frontmatter is too large to read' }

  let data: unknown
  try {
    const document = parseDocument(yaml, { prettyErrors: false })
    const [error] = document.errors
    if (error !== undefined) return { problem: error.message }
    data = document.toJS({ maxAliasCount: MAX_ALIAS_COUNT })
  } catch (error) {
    return { problem: error instanceof Error ? error.message : String(error) }
  }
  if (data === null || data === undefined) return { data: {} }
  if (typeof data !== 'object' || Array.isArray(data)) {
    return { problem: 'the frontmatter is not a set of fields' }
  }
  return { data: data as Record<string, unknown> }
}

/** The value of an own field; never one inherited from the prototype. */
export function ownField(data: object, key: string): unknown {
  return Object.hasOwn(data, key) ? (data as Record<string, unknown>)[key] : undefined
}

/**
 * What the index takes from a note's frontmatter block. Unreadable frontmatter (see
 * frontmatterFields) gives a problem and nothing else; fields of the wrong type or size are
 * ignored one by one.
 */
export function readFrontmatter(raw: string | null): FrontmatterFacts {
  const fields = frontmatterFields(raw)
  if ('problem' in fields) return { tags: [], problem: fields.problem }
  const { data } = fields

  const facts: FrontmatterFacts = { tags: [] }
  const id = shortString(ownField(data, 'id'), MAX_ID_LENGTH)
  if (id !== undefined) facts.id = id
  const created = shortString(ownField(data, 'created'), MAX_CREATED_LENGTH)
  if (created !== undefined) facts.created = created
  const type = shortString(ownField(data, 'type'), MAX_TYPE_LENGTH)
  if (type !== undefined) facts.type = type
  const title = shortString(ownField(data, 'title'), MAX_TITLE_LENGTH)
  if (title !== undefined) facts.title = title.replace(/\s+/gu, ' ')
  const marker = markerOfValue(ownField(data, MARKER_KEY))
  if (isImportant(marker)) facts.marker = marker
  addTags(facts.tags, new Set(), [
    ...tagValues(ownField(data, 'tags')),
    ...tagValues(ownField(data, 'tag')),
  ])
  return facts
}
