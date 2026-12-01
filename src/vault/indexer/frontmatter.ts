import { parseDocument } from 'yaml'
import { frontmatterYaml } from '@/vault/notes'
import { addTags, isValidTag } from './markdown'

/** Frontmatter longer than this (in characters) is not parsed; the note's body is still indexed. */
export const MAX_FRONTMATTER_LENGTH = 64 * 1024
const MAX_ID_LENGTH = 128
const MAX_CREATED_LENGTH = 64
const MAX_TAGS = 200
/** Aliases a document may expand; far above what a person writes, far below a resource attack. */
const MAX_ALIAS_COUNT = 100

export interface FrontmatterFacts {
  id?: string
  created?: string
  tags: string[]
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

function own(data: object, key: string): unknown {
  return Object.hasOwn(data, key) ? (data as Record<string, unknown>)[key] : undefined
}

function failed(problem: string): FrontmatterFacts {
  return { tags: [], problem }
}

/**
 * What the index takes from a note's frontmatter block (as split by splitFrontmatter). The block
 * is untrusted: invalid YAML, a value that is not a mapping, or a document too large or too
 * self-referencing to expand gives a problem and nothing else; fields of the wrong type or size
 * are ignored one by one.
 */
export function readFrontmatter(raw: string | null): FrontmatterFacts {
  if (raw === null) return { tags: [] }
  const yaml = frontmatterYaml(raw)
  if (yaml === null) return failed('not a frontmatter block')
  if (yaml.length > MAX_FRONTMATTER_LENGTH) return failed('the frontmatter is too large to read')

  let data: unknown
  try {
    const document = parseDocument(yaml, { prettyErrors: false })
    const [error] = document.errors
    if (error !== undefined) return failed(error.message)
    data = document.toJS({ maxAliasCount: MAX_ALIAS_COUNT })
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error))
  }
  if (data === null || data === undefined) return { tags: [] }
  if (typeof data !== 'object' || Array.isArray(data)) {
    return failed('the frontmatter is not a set of fields')
  }

  const facts: FrontmatterFacts = { tags: [] }
  const id = shortString(own(data, 'id'), MAX_ID_LENGTH)
  if (id !== undefined) facts.id = id
  const created = shortString(own(data, 'created'), MAX_CREATED_LENGTH)
  if (created !== undefined) facts.created = created
  addTags(facts.tags, new Set(), [...tagValues(own(data, 'tags')), ...tagValues(own(data, 'tag'))])
  return facts
}
