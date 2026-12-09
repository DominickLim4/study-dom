import { z } from 'zod'
import { VaultFsError, type VaultFsErrorCode } from '@/platform/types'
import type { IndexEvent, IndexStatus, VaultIndex } from '@/vault'

// Messages between the vault index client (page) and the index worker. Both sides validate what
// they receive: a message that does not fit is a bug or a version mismatch, never trusted.

export const INDEX_METHODS = [
  'tree',
  'note',
  'notes',
  'noteList',
  'byId',
  'backlinks',
  'resolveLink',
  'search',
  'rebuild',
  'catalog',
  'tasks',
  'problems',
  'patterns',
  'courses',
  'reviewQueue',
  'tracks',
  'activity',
  'decks',
  'deck',
  'profile',
  'profileHistory',
  'readings',
  'health',
  'marks',
  'questions',
] as const

export type IndexMethod = (typeof INDEX_METHODS)[number]
export type MethodArgs<M extends IndexMethod> = Parameters<VaultIndex[M]>
export type MethodResult<M extends IndexMethod> = Awaited<ReturnType<VaultIndex[M]>>

const VAULT_FS_ERROR_CODES = [
  'not-found',
  'exists',
  'changed',
  'invalid-path',
  'unavailable',
  'quota',
  'io',
] as const satisfies readonly VaultFsErrorCode[]

const path = z.string().max(4096)

export const argsSchemas = {
  tree: z.tuple([]),
  note: z.tuple([path]),
  notes: z.tuple([]),
  noteList: z.tuple([]),
  byId: z.tuple([z.string().max(1024)]),
  backlinks: z.tuple([path]),
  resolveLink: z.tuple([z.string().max(4096), path]),
  search: z.tuple([z.string().max(10_000), z.number().int().min(0).max(100_000).optional()]),
  rebuild: z.tuple([]),
  catalog: z.tuple([]),
  tasks: z.tuple([]),
  problems: z.tuple([]),
  patterns: z.tuple([z.iso.datetime(), z.string().min(1).max(100).optional()]),
  courses: z.tuple([]),
  reviewQueue: z.tuple([z.iso.datetime(), z.string().min(1).max(100).optional()]),
  tracks: z.tuple([]),
  activity: z.tuple([z.iso.datetime(), z.string().min(1).max(100).optional()]),
  decks: z.tuple([z.iso.datetime(), z.string().min(1).max(100).optional()]),
  deck: z.tuple([path, z.iso.datetime(), z.string().min(1).max(100).optional()]),
  profile: z.tuple([z.iso.datetime(), z.string().min(1).max(100).optional()]),
  profileHistory: z.tuple([
    z.string().max(8192).nullable(),
    z.number().int().min(1).max(1000),
    z.string().min(1).max(100).optional(),
  ]),
  readings: z.tuple([]),
  health: z.tuple([]),
  marks: z.tuple([z.string().min(1).max(128)]),
  questions: z.tuple([]),
} satisfies Record<IndexMethod, z.ZodType>

const withPath = z.looseObject({ path: z.string() })

const deckSummary = z.looseObject({
  path: z.string(),
  dir: z.string(),
  title: z.string(),
  categories: z.array(z.string()),
  cards: z.number(),
  due: z.number(),
  fresh: z.number(),
  mastery: z.number(),
  issues: z.array(z.looseObject({ field: z.string(), message: z.string() })),
})

/** Results are checked for shape, not field by field: they come from this app's own worker. */
export const resultSchemas = {
  tree: z.array(withPath),
  note: withPath.nullable(),
  notes: z.array(withPath),
  noteList: z.array(withPath),
  byId: z.array(withPath),
  backlinks: z.array(z.looseObject({ from: z.string(), context: z.string() })),
  resolveLink: z.string().nullable(),
  search: z.array(z.looseObject({ path: z.string(), snippet: z.string() })),
  rebuild: z.undefined(),
  catalog: z.array(
    z.looseObject({
      kind: z.enum(['problem', 'course', 'lesson', 'deck', 'roadmap', 'reading']),
      path: z.string(),
      title: z.string(),
    }),
  ),
  tasks: z.array(
    z.looseObject({ path: z.string(), line: z.number(), raw: z.string(), checked: z.boolean() }),
  ),
  problems: z.array(
    z.looseObject({
      path: z.string(),
      title: z.string(),
      status: z.enum(['untried', 'attempted', 'solved']),
      attempts: z.number(),
      solutions: z.array(z.looseObject({ path: z.string(), lang: z.string() })),
      issues: z.array(z.looseObject({ field: z.string(), message: z.string() })),
    }),
  ),
  patterns: z.looseObject({
    patterns: z.array(
      z.looseObject({
        label: z.string(),
        problems: z.number(),
        tried: z.number(),
        solved: z.number(),
        practice: z.looseObject({ dir: z.string(), title: z.string() }).nullable(),
      }),
    ),
    tried: z.number(),
    ready: z.boolean(),
  }),
  courses: z.array(
    z.looseObject({
      path: z.string(),
      dir: z.string(),
      title: z.string(),
      modules: z.array(z.string()),
      lessons: z.array(
        z.looseObject({
          target: z.string(),
          path: z.string().nullable(),
          title: z.string(),
          module: z.number(),
          done: z.boolean(),
          activities: z.array(
            z.looseObject({ id: z.string(), kind: z.string(), attempts: z.number() }),
          ),
          issues: z.array(z.looseObject({ field: z.string(), message: z.string() })),
        }),
      ),
      done: z.number(),
      total: z.number(),
      next: z.looseObject({ target: z.string(), path: z.string().nullable() }).nullable(),
      issues: z.array(z.looseObject({ field: z.string(), message: z.string() })),
    }),
  ),
  reviewQueue: (() => {
    const item = z.looseObject({
      key: z.string(),
      kind: z.enum(['card', 'problem']),
      id: z.string(),
      memory: z.looseObject({ state: z.string(), due: z.string() }).nullable(),
      preview: z.array(
        z.looseObject({ rating: z.number(), due: z.string(), interval: z.number() }),
      ),
    })
    return z.looseObject({
      now: z.string(),
      today: z.string(),
      due: z.array(item),
      fresh: z.array(item),
      counts: z.looseObject({
        due: z.number(),
        fresh: z.number(),
        unseen: z.number(),
        startedToday: z.number(),
        doneToday: z.number(),
      }),
      forecast: z.array(z.looseObject({ date: z.string(), due: z.number() })),
      duplicates: z.array(z.looseObject({ id: z.string() })),
      broken: z.array(z.looseObject({ path: z.string(), message: z.string() })),
      skipped: z.array(z.looseObject({ event: z.string(), reason: z.string() })),
    })
  })(),
  tracks: z.array(
    z.looseObject({
      path: z.string(),
      title: z.string(),
      items: z.array(
        z.looseObject({
          target: z.string(),
          kind: z.string(),
          path: z.string().nullable(),
          title: z.string(),
          status: z.enum(['done', 'open', 'none']),
        }),
      ),
      repeated: z.array(z.looseObject({ target: z.string(), line: z.number() })),
      done: z.number(),
      total: z.number(),
      next: z.looseObject({ target: z.string(), path: z.string().nullable() }).nullable(),
      issues: z.array(z.looseObject({ field: z.string(), message: z.string() })),
    }),
  ),
  activity: z.looseObject({
    now: z.string(),
    today: z.string(),
    weekStart: z.string(),
    days: z.array(
      z.looseObject({ date: z.string(), studied: z.boolean(), focusMinutes: z.number() }),
    ),
    totals: z.looseObject({
      today: z.looseObject({}),
      week: z.looseObject({}),
      all: z.looseObject({}),
    }),
    streak: z.looseObject({ current: z.number(), longest: z.number() }),
    forecast: z.array(z.looseObject({ date: z.string(), due: z.number() })),
  }),
  decks: z.looseObject({
    now: z.string(),
    today: z.string(),
    root: z.looseObject({
      name: z.string(),
      path: z.string(),
      decks: z.array(z.string()),
      children: z.array(z.unknown()),
    }),
    decks: z.array(deckSummary),
    misplaced: z.array(z.looseObject({ path: z.string(), message: z.string() })),
  }),
  deck: deckSummary
    .extend({
      cardList: z.array(
        z.looseObject({
          id: z.string(),
          front: z.string(),
          back: z.string(),
          due: z.boolean(),
          mastered: z.boolean(),
        }),
      ),
      brokenCards: z.array(z.looseObject({ line: z.number(), message: z.string() })),
    })
    .nullable(),
  // The profile's shape only; its numbers come from this app's own worker.
  profile: z.looseObject({
    today: z.string(),
    totals: z.looseObject({}),
    badges: z.array(z.looseObject({ id: z.string() })),
    grid: z.looseObject({ cells: z.array(z.looseObject({ date: z.string() })) }),
    series: z.array(z.looseObject({ date: z.string() })),
  }),
  profileHistory: z.looseObject({
    days: z.array(z.looseObject({ date: z.string(), entries: z.array(z.looseObject({})) })),
    next: z.string().nullable(),
  }),
  readings: z.array(
    z.looseObject({
      path: z.string(),
      title: z.string(),
      status: z.enum(['quero', 'lendo', 'lido']),
      issues: z.array(z.looseObject({ field: z.string(), message: z.string() })),
    }),
  ),
  health: z.looseObject({
    groups: z.array(
      z.looseObject({ kind: z.string(), count: z.number(), findings: z.array(z.looseObject({})) }),
    ),
    total: z.number(),
  }),
  marks: z.array(
    z.looseObject({
      type: z.enum(['mark', 'mark-change']),
      id: z.string(),
      at: z.string(),
      lesson: z.string(),
    }),
  ),
  questions: z.looseObject({
    topics: z.array(
      z.looseObject({
        path: z.string(),
        source: z.enum(['own', 'course']),
        title: z.string(),
        groups: z.array(z.string()),
        questions: z.array(
          z.looseObject({ id: z.string(), state: z.enum(['new', 'right', 'wrong']) }),
        ),
        broken: z.array(z.looseObject({ line: z.number(), message: z.string() })),
        total: z.number(),
        answered: z.number(),
        right: z.number(),
        wrong: z.number(),
      }),
    ),
  }),
} satisfies Record<IndexMethod, z.ZodType>

const ulid = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/u

export const requestSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('init'),
    vaultId: z.string().regex(ulid),
    namespace: z.string().min(1).max(200).optional(),
  }),
  z.object({
    kind: z.literal('call'),
    id: z.number().int().min(0),
    method: z.enum(INDEX_METHODS),
    args: z.array(z.unknown()).max(4),
  }),
  z.object({ kind: z.literal('ping'), id: z.number().int().min(0) }),
])

export type IndexRequest = z.infer<typeof requestSchema>

export const statusSchema = z.object({
  phase: z.enum(['idle', 'scanning', 'ready', 'error']),
  indexed: z.number().int().min(0),
  total: z.number().int().min(0),
  error: z.string().optional(),
  errorCode: z.enum([...VAULT_FS_ERROR_CODES, 'internal', 'worker']).optional(),
})

export const wireErrorSchema = z.object({
  name: z.string(),
  message: z.string(),
  code: z.enum(VAULT_FS_ERROR_CODES).optional(),
  path: z.string().optional(),
})

export type WireError = z.infer<typeof wireErrorSchema>

export const replySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('result'), id: z.number().int(), value: z.unknown() }),
  z.object({ kind: z.literal('failure'), id: z.number().int(), error: wireErrorSchema }),
  z.object({ kind: z.literal('event'), changed: z.array(z.string()), status: statusSchema }),
  z.object({ kind: z.literal('pong'), id: z.number().int() }),
])

export type IndexReply = z.infer<typeof replySchema>

/** Optional fields left out rather than set to undefined (exact optional property types). */
export function toStatus(status: z.infer<typeof statusSchema>): IndexStatus {
  const { error, errorCode, ...rest } = status
  const result: IndexStatus = { ...rest }
  if (error !== undefined) result.error = error
  if (errorCode !== undefined) result.errorCode = errorCode
  return result
}

export function eventReply(event: IndexEvent): IndexReply {
  return { kind: 'event', changed: event.changed, status: event.status }
}

/** An error as data: VaultFsError keeps its code and path across the boundary. */
export function toWireError(error: unknown): WireError {
  if (error instanceof VaultFsError) {
    const wire: WireError = { name: error.name, message: error.message, code: error.code }
    if (error.path !== undefined) wire.path = error.path
    return wire
  }
  if (error instanceof Error) return { name: error.name, message: error.message }
  return { name: 'Error', message: String(error) }
}

export function fromWireError(wire: WireError): Error {
  if (wire.code !== undefined) {
    const error = new VaultFsError(wire.code, wire.path)
    error.message = wire.message
    return error
  }
  const error = new Error(wire.message)
  error.name = wire.name
  return error
}
