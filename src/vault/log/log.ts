import {
  VaultFsError,
  isVaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { META_DIR } from '@/vault/vault'
import {
  InvalidEventError,
  LOG_VERSION,
  checkEvent,
  compareEvents,
  isDeviceId,
  logEventSchema,
  type LogEvent,
} from './events'

// The event log: one folder per device, one file per month, one JSON object per line. Files are
// only ever appended to: the bytes already in a file are written back exactly as read.

export const LOG_DIR = `${META_DIR}/log`
/** A line longer than this (in bytes) is skipped unread; events are a few hundred bytes. */
export const MAX_LINE_BYTES = 64 * 1024
/** Rounds of read-and-write before an append gives up because the file keeps changing. */
export const MAX_APPEND_ATTEMPTS = 20

const LF = 0x0a
const CR = 0x0d
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

/**
 * Why a line was not taken as an event: `encoding`: not UTF-8; `too-long`: above MAX_LINE_BYTES;
 * `json`: not JSON; `version`: written by a newer version (`v` above LOG_VERSION); `shape`: JSON,
 * but not an event this version knows; `unreadable`: the whole file could not be read (`line` 0).
 */
export type SkipReason = 'encoding' | 'too-long' | 'json' | 'version' | 'shape' | 'unreadable'

export interface SkippedLine {
  path: VaultPath
  /** 1-based; 0 when the whole file was skipped. */
  line: number
  reason: SkipReason
}

/** '.studydom/log/<device>/<YYYY-MM>.jsonl', the month of `at` in UTC. */
export function logFilePath(device: string, at: string): VaultPath {
  if (!isDeviceId(device)) {
    throw new VaultFsError('invalid-path', `${LOG_DIR}/${device}`, { detail: 'not a device id' })
  }
  return `${LOG_DIR}/${device}/${at.slice(0, 7)}.jsonl`
}

/** True for a file the log reads: any '.jsonl' under LOG_DIR, conflict copies included. */
export function isLogFile(path: VaultPath): boolean {
  return path.startsWith(`${LOG_DIR}/`) && path.toLowerCase().endsWith('.jsonl')
}

function isBlank(bytes: Uint8Array): boolean {
  return bytes.every((byte) => byte === 0x20 || byte === 0x09 || byte === CR)
}

function classify(value: unknown): LogEvent | 'version' | 'shape' {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const version = (value as { v?: unknown }).v
    if (typeof version === 'number' && version > LOG_VERSION) return 'version'
  }
  const parsed = logEventSchema.safeParse(value)
  return parsed.success ? parsed.data : 'shape'
}

/**
 * The events in the bytes of one log file, in file order, and the lines skipped. Lines end in LF;
 * a CR before it is ignored, as is a byte order mark at the start and any blank line. A line that
 * is not an event is skipped and reported, never repaired (restriction 30).
 */
export function parseLog(
  bytes: Uint8Array,
  path: VaultPath,
): { events: LogEvent[]; skipped: SkippedLine[] } {
  const events: LogEvent[] = []
  const skipped: SkippedLine[] = []
  let start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  for (let number = 1; start < bytes.length; number++) {
    const newline = bytes.indexOf(LF, start)
    const end = newline === -1 ? bytes.length : newline
    const line = bytes.subarray(start, end)
    start = end + 1
    if (isBlank(line)) continue
    if (line.length > MAX_LINE_BYTES) {
      skipped.push({ path, line: number, reason: 'too-long' })
      continue
    }
    let text: string
    try {
      text = decoder.decode(line)
    } catch {
      skipped.push({ path, line: number, reason: 'encoding' })
      continue
    }
    let value: unknown
    try {
      value = JSON.parse(text)
    } catch {
      skipped.push({ path, line: number, reason: 'json' })
      continue
    }
    const event = classify(value)
    if (typeof event === 'string') skipped.push({ path, line: number, reason: event })
    else events.push(event)
  }
  return { events, skipped }
}

/**
 * The events of several files as one log: duplicates by `id` dropped (the same event in a file
 * read twice, or in a conflict copy of a file), ordered by (at, id). Of two events with the same id
 * the one that sorts first is kept; lists are taken in the order given.
 */
export function mergeEvents(lists: Iterable<readonly LogEvent[]>): {
  events: LogEvent[]
  duplicates: number
} {
  const all: LogEvent[] = []
  for (const list of lists) all.push(...list)
  all.sort(compareEvents)
  const seen = new Set<string>()
  const events: LogEvent[] = []
  for (const event of all) {
    if (seen.has(event.id)) continue
    seen.add(event.id)
    events.push(event)
  }
  return { events, duplicates: all.length - events.length }
}

export interface LogRead {
  /** Every distinct event of every device, by (at, id). */
  events: LogEvent[]
  skipped: SkippedLine[]
  /** Events left out because another line had the same id. */
  duplicates: number
}

/** Every log file under LOG_DIR, by path. */
export async function listLogFiles(
  fs: VaultFS,
): Promise<{ path: VaultPath; size: number; mtime: number }[]> {
  let entries
  try {
    entries = await fs.list(LOG_DIR, { recursive: true })
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return []
    throw error
  }
  return entries
    .filter((entry) => entry.kind === 'file' && isLogFile(entry.path))
    .map(({ path, size, mtime }) => ({ path, size, mtime }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * Reads the events of every device (Q4). Every '.jsonl' file under LOG_DIR is read, whatever its
 * name, so a conflict copy like '2026-12 (1).jsonl' counts; what it repeats is dropped by id. A
 * line that is not an event, or a file that cannot be read, is skipped and reported; storage
 * that is gone ('unavailable') is thrown.
 */
export async function readEvents(fs: VaultFS): Promise<LogRead> {
  const lists: LogEvent[][] = []
  const skipped: SkippedLine[] = []
  for (const file of await listLogFiles(fs)) {
    let bytes: Uint8Array
    try {
      bytes = (await fs.readBytes(file.path)).bytes
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) continue
      if (isVaultFsError(error, 'unavailable') || !(error instanceof VaultFsError)) throw error
      skipped.push({ path: file.path, line: 0, reason: 'unreadable' })
      continue
    }
    const parsed = parseLog(bytes, file.path)
    lists.push(parsed.events)
    skipped.push(...parsed.skipped)
  }
  return { ...mergeEvents(lists), skipped }
}

export type AppendResult =
  | { status: 'appended'; path: VaultPath; stat: Stat }
  /** The file already holds an event with this id; nothing was written. */
  | { status: 'present'; path: VaultPath }
  /** Nothing was written; `event` is the event, to keep and append later (restriction 31). */
  | { status: 'failed'; path: VaultPath; event: LogEvent; error: Error }

function withLine(bytes: Uint8Array, line: Uint8Array): Uint8Array {
  const separator = bytes.length > 0 && bytes[bytes.length - 1] !== LF ? 1 : 0
  const result = new Uint8Array(bytes.length + separator + line.length)
  result.set(bytes)
  if (separator === 1) result[bytes.length] = LF
  result.set(line, bytes.length + separator)
  return result
}

/**
 * Appends `event` to its month file in the folder of `device` (Q3). There is no append primitive:
 * the file is read and written back as the bytes read plus one line, with `ifUnchanged` (or
 * `ifUnchanged: null` to create it); when another writer got there first it starts over from what
 * that writer left, so two tabs appending at once both land. Existing bytes are never changed or
 * reordered: a file that does not end in LF gets one before the new line; CRLF line ends already in
 * the file stay as they are, and the new line ends in LF. If the file already holds an event with
 * this id, nothing is written, so appending again after an unclear failure never duplicates.
 *
 * Throws only for a caller error: an event of an unknown shape, an invalid device id, or an event
 * of another device. Every storage failure is returned as 'failed' with the event.
 */
export async function appendEvent(
  fs: VaultFS,
  device: string,
  event: LogEvent,
): Promise<AppendResult> {
  const valid = checkEvent(event)
  if (valid.device !== device) {
    throw new InvalidEventError(`the event is of device "${valid.device}", not "${device}"`)
  }
  const path = logFilePath(device, valid.at)
  const line = encoder.encode(`${JSON.stringify(valid)}\n`)
  try {
    for (let attempt = 0; attempt < MAX_APPEND_ATTEMPTS; attempt++) {
      let current: { bytes: Uint8Array; stat: Stat } | null = null
      try {
        current = await fs.readBytes(path)
      } catch (error) {
        if (!isVaultFsError(error, 'not-found')) throw error
      }
      if (current !== null && parseLog(current.bytes, path).events.some((e) => e.id === valid.id)) {
        return { status: 'present', path }
      }
      try {
        const stat = await fs.write(path, current === null ? line : withLine(current.bytes, line), {
          ifUnchanged: current?.stat ?? null,
        })
        return { status: 'appended', path, stat }
      } catch (error) {
        const raced =
          isVaultFsError(error, 'changed') ||
          (isVaultFsError(error, 'exists') && error.path === path)
        if (!raced) throw error
      }
    }
    throw new VaultFsError('changed', path, { detail: 'the log file kept changing' })
  } catch (error) {
    return {
      status: 'failed',
      path,
      event: valid,
      error: error instanceof Error ? error : new Error(String(error)),
    }
  }
}
