import { ulid } from 'ulid'
import { isVaultFsError, type Stat, type VaultFS, type VaultPath } from '@/platform/types'
import { isCalendarDate, localDate } from './dates'
import { DELIMITER } from './frontmatter-block'
import {
  frontmatterYamlOf,
  setFrontmatterKey,
  type FrontmatterEditResult,
  type FrontmatterRefusal,
} from './frontmatter-edit'
import { createWithUniqueName, noteFileName, splitExtension } from './names'
import { splitFrontmatter } from './notes'
import { normalizePath } from './paths'

// The reading queue: ordinary notes whose frontmatter says `type: reading`, with the link, kind,
// state and day added; the body is the person's note about it. The type comes from the
// frontmatter, never from the folder (reading/ is only where new ones are made).
//
// The link is untrusted (a synced file can hold anything): only an absolute http(s) link, with no
// space, control character, invisible format character or user name before the host, is ever
// taken; anything else is refused when creating and ignored when reading. The app never fetches
// it: the person opens it.

export const READING_TYPE = 'reading'
/** Where new readings are made. */
export const READING_DIR = 'reading'
export const READING_KINDS = ['artigo', 'video', 'livro', 'curso'] as const
export type ReadingKind = (typeof READING_KINDS)[number]
export const READING_STATUSES = ['quero', 'lendo', 'lido'] as const
export type ReadingStatus = (typeof READING_STATUSES)[number]
export const READING_STATUS_KEY = 'status'

export const READING_LIMITS = {
  /** Longer links are refused: none a person keeps is near this. */
  maxUrlLength: 2048,
  maxTitleLength: 200,
  maxIdLength: 128,
} as const

/** The file name of a reading whose title has no character a name can hold. */
const FALLBACK_NAME = 'Leitura'

/**
 * Spaces, the control characters a URL parser drops without saying (so `java\nscript:`), and the
 * invisible format characters (Unicode Cf: bidirectional overrides and isolates, zero-width spaces
 * and joiners, the soft hyphen), which make a link read as something other than where it goes.
 */
function hasUnsafeCharacter(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true
    if (/[\s\p{Cf}]/u.test(character)) return true
  }
  return false
}

/**
 * The link of a reading when it is one the app may show as a link: an absolute `http:` or
 * `https:` link of at most READING_LIMITS.maxUrlLength characters, without spaces, control
 * characters or invisible format characters (Unicode Cf) and without a user name or password
 * before the host (`https://banco.com@golpe.com` hides where it goes). Returned as written,
 * trimmed; null for anything else.
 */
export function safeReadingUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (text === '' || text.length > READING_LIMITS.maxUrlLength) return null
  if (hasUnsafeCharacter(text)) return null
  // Absolute only: a scheme before anything else (no '//host' nor a path).
  if (!/^https?:\/\//iu.test(text)) return null
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.hostname === '' || url.username !== '' || url.password !== '') return null
  return text
}

/** The site a safe link goes to, as a person reads it: 'exemplo.com' for 'https://www.exemplo.com/a'. */
export function readingHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./iu, '')
  } catch {
    return url
  }
}

export interface ReadingIssue {
  field: 'id' | 'title' | 'url' | 'kind' | 'status' | 'added'
  message: string
}

/** What a reading's frontmatter says; every field checked, the wrong ones left out and reported. */
export interface ReadingFacts {
  id?: string
  title?: string
  /** Absent when there is none or it is not a safe link (see safeReadingUrl). */
  url?: string
  kind?: ReadingKind
  /** 'quero' when the note says none, or one this version does not know. */
  status: ReadingStatus
  /** 'AAAA-MM-DD'. */
  added?: string
  issues: ReadingIssue[]
}

function own(data: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(data, key) ? data[key] : undefined
}

/** A word as compared: no accents, no capitals, no spaces around. */
function wordOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
}

function oneOf<T extends string>(values: readonly T[], value: unknown): T | null {
  const word = wordOf(value)
  return values.find((candidate) => candidate === word) ?? null
}

function oneLine(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.replace(/\s+/gu, ' ').trim()
  return text === '' || text.length > max ? undefined : text
}

function dateOf(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : null
  }
  return typeof value === 'string' && isCalendarDate(value.trim()) ? value.trim() : null
}

/**
 * The reading facts of a frontmatter read as a mapping (the values untrusted). Whether the note is
 * a reading (`type: reading`) is the caller's to check.
 */
export function readingFacts(data: Record<string, unknown>): ReadingFacts {
  const facts: ReadingFacts = { status: 'quero', issues: [] }
  const issue = (field: ReadingIssue['field'], message: string) => {
    facts.issues.push({ field, message })
  }
  const id = oneLine(own(data, 'id'), READING_LIMITS.maxIdLength)
  if (id !== undefined) facts.id = id
  const title = oneLine(own(data, 'title'), READING_LIMITS.maxTitleLength)
  if (title !== undefined) facts.title = title
  else if (own(data, 'title') !== undefined) issue('title', 'not a title on one line')

  const rawUrl = own(data, 'url')
  if (rawUrl !== undefined && rawUrl !== null && rawUrl !== '') {
    const url = safeReadingUrl(rawUrl)
    if (url === null) issue('url', 'not an http(s) link')
    else facts.url = url
  }
  const rawKind = own(data, 'kind')
  if (rawKind !== undefined && rawKind !== null) {
    const kind = oneOf(READING_KINDS, rawKind)
    if (kind === null) issue('kind', 'not a kind of reading')
    else facts.kind = kind
  }
  const rawStatus = own(data, READING_STATUS_KEY)
  if (rawStatus !== undefined && rawStatus !== null) {
    const status = oneOf(READING_STATUSES, rawStatus)
    if (status === null) issue('status', 'not a state of reading')
    else facts.status = status
  }
  const rawAdded = own(data, 'added')
  if (rawAdded !== undefined && rawAdded !== null) {
    const added = dateOf(rawAdded)
    if (added === null) issue('added', 'not a date')
    else facts.added = added
  }
  return facts
}

/** What the person writes to add a reading. */
export interface ReadingInput {
  title: string
  /** '' for none (a book). */
  url: string
  kind: ReadingKind
}

export type ReadingInputProblem = 'title' | 'url' | 'kind'

/** What is wrong with an input, in the form's order; empty when it can be created. */
export function readingInputProblems(input: {
  title: string
  url: string
  kind: string
}): ReadingInputProblem[] {
  const problems: ReadingInputProblem[] = []
  if (oneLine(input.title, READING_LIMITS.maxTitleLength) === undefined) problems.push('title')
  if (input.url.trim() !== '' && safeReadingUrl(input.url) === null) problems.push('url')
  if (!(READING_KINDS as readonly string[]).includes(input.kind)) problems.push('kind')
  return problems
}

export class ReadingInputError extends Error {
  constructor(readonly problems: ReadingInputProblem[]) {
    super(`a reading cannot be made of this: ${problems.join(', ')}`)
    this.name = 'ReadingInputError'
  }
}

/**
 * The whole text of a new reading: its frontmatter, one field per line (title and link as JSON
 * strings, so they read back as that exact text), state 'quero', added today, and an empty body.
 * The input must be valid (see readingInputProblems).
 */
export function readingText(input: ReadingInput, options: { id: string; now: Date }): string {
  const problems = readingInputProblems(input)
  if (problems.length > 0) throw new ReadingInputError(problems)
  const url = input.url.trim()
  const lines = [
    DELIMITER,
    `type: ${READING_TYPE}`,
    `id: ${options.id}`,
    `title: ${JSON.stringify(oneLine(input.title, READING_LIMITS.maxTitleLength))}`,
    ...(url === '' ? [] : [`url: ${JSON.stringify(url)}`]),
    `kind: ${frontmatterYamlOf(input.kind)}`,
    `${READING_STATUS_KEY}: quero`,
    `added: ${localDate(options.now)}`,
    DELIMITER,
    '',
  ]
  return lines.join('\n')
}

/**
 * Creates a reading in `dir` (reading/ by default), named after its title and numbered when the
 * name is taken; every write is a creation (`ifUnchanged: null`). A wrong input throws
 * ReadingInputError before anything is written.
 */
export async function createReading(
  fs: VaultFS,
  input: ReadingInput,
  options: { now?: Date; dir?: VaultPath } = {},
): Promise<{ path: VaultPath; stat: Stat }> {
  const now = options.now ?? new Date()
  const text = readingText(input, { id: ulid(now.getTime()), now })
  const dir = normalizePath(options.dir ?? READING_DIR)
  const name = noteFileName(input.title) ?? `${FALLBACK_NAME}.md`
  return createWithUniqueName(fs, dir, splitExtension(name), async (path) => {
    const stat = await fs.write(path, text, { ifUnchanged: null })
    return { path, stat }
  })
}

/**
 * The reading `text` with its state set, changing only the `status` line of the frontmatter (added
 * as the last line when there is none). Refused, nothing changed, when that line cannot be edited
 * on its own (see FrontmatterRefusal).
 */
export function withReadingStatus(text: string, status: ReadingStatus): FrontmatterEditResult {
  if (!(READING_STATUSES as readonly string[]).includes(status)) {
    throw new TypeError(`not a state of reading: ${status}`)
  }
  return setFrontmatterKey(text, READING_STATUS_KEY, status)
}

export type ReadingStatusWriteResult =
  /** Written, or already so (nothing written); the note's stat now. */
  | { status: 'saved'; stat: Stat }
  /** No such note (moved, deleted, or a folder took its place); nothing written. */
  | { status: 'missing' }
  /** The frontmatter cannot be edited line by line; nothing written. */
  | { status: 'refused'; reason: FrontmatterRefusal }
  /** The note changed again under every attempt; nothing written. */
  | { status: 'changed' }

/** Attempts in a row when another tab or device keeps changing the note meanwhile. */
const MAX_ATTEMPTS = 3

/**
 * Sets the state of the reading at `path`, the way the importance marker is set: each attempt
 * reads the note, changes only its `status` line and writes it over the version read
 * (`ifUnchanged`); when the note changed in between, the line is set again on the newer version.
 * The body is never rewritten (checked before writing). Whoever holds unsaved text of the note
 * must save it first.
 */
export async function writeReadingStatus(
  fs: VaultFS,
  path: VaultPath,
  status: ReadingStatus,
): Promise<ReadingStatusWriteResult> {
  if (!/\.md$/iu.test(path)) throw new TypeError(`not a note: ${path}`)
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let read: { text: string; stat: Stat }
    try {
      read = await fs.readText(path)
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return { status: 'missing' }
      throw error
    }
    const edited = withReadingStatus(read.text, status)
    if (!edited.ok) return { status: 'refused', reason: edited.reason }
    if (!edited.changed) return { status: 'saved', stat: read.stat }
    if (splitFrontmatter(edited.text).body !== splitFrontmatter(read.text).body) {
      throw new Error(`the state of ${path} could not be written on its own line; nothing written`)
    }
    try {
      const stat = await fs.write(path, edited.text, { ifUnchanged: read.stat })
      return { status: 'saved', stat }
    } catch (error) {
      if (isVaultFsError(error, 'exists') || isVaultFsError(error, 'not-found')) {
        return { status: 'missing' }
      }
      if (!isVaultFsError(error, 'changed')) throw error
    }
  }
  return { status: 'changed' }
}
