import type { VaultFS, VaultPath } from '@/platform/types'
import {
  DailyAppendError,
  appendExplanation,
  dailyNotePath,
  frontmatterKeyValue,
  frontmatterYaml,
  readNote,
} from '@/vault'

// "Guardar" of "Explicar de memória": the explanation goes to today's daily note (created the way
// the app creates it), under a heading linking to the note; then, and only when that write landed,
// a `studied {note}` event is recorded. A note without an id is not recorded, the way "Marcar nota
// como estudada" refuses it: the log names notes by id, and adding one would rewrite the note.
// When the index cannot tell the id, the note's file is read; when that cannot tell either, the
// record is said to have failed, never that the note has no id.

/** How the `studied` event went: written, waiting in this device's outbox, or not recorded. */
export type StudiedRecord = 'saved' | 'queued' | 'failed'

export interface KeepDeps {
  fs: VaultFS
  /** Saves what an editor holds of `path`; false when text there stays unsaved. */
  flushPending: (path: VaultPath) => Promise<boolean>
  /** The text of a link to `path` written in `from`, as the editor writes it. */
  linkTextFor: (path: VaultPath, from: VaultPath) => string
  /**
   * The note's frontmatter id, as the index read it; null when it has none; undefined when the
   * index cannot tell (not open, not holding the note yet). The id is then read from the file.
   */
  noteId: (path: VaultPath) => Promise<string | null | undefined>
  /** Records `studied {note}` through the device's outbox. */
  recordStudied: (noteId: string) => Promise<StudiedRecord>
  now?: () => Date
}

/**
 * - kept: the section is in the daily note; `studied` says what became of the event (`no-id`: the
 *   note has no id, so none was recorded);
 * - unsaved: the daily note has text in an editor that could not be saved; nothing was written;
 * - blocked: nothing was written, because the daily note ends where a section would not be read
 *   (`daily`: an open code block or comment), or because the text leaves a code block or comment
 *   open that would swallow what the day adds after it (`text`), for the person to close;
 * - error: storage failed; nothing is known to be written.
 */
export type KeepOutcome =
  | { kept: true; daily: VaultPath; studied: StudiedRecord | 'no-id' }
  | { kept: false; reason: 'unsaved' | 'error' }
  | { kept: false; reason: 'blocked'; where: 'daily' | 'text' }

/** Anything in the frontmatter that may be an `id` key, however it and its value are written. */
const ID_KEY = /(?:^|[\s{,])["']?id["']?\s*:/u

/**
 * The note's id read from its file, as other parts of the app read a frontmatter key: null when
 * the file has no frontmatter or no `id` key; undefined when the key is there but not written as
 * one plain value on its own line. Rejects when the file cannot be read.
 */
async function idInFile(fs: VaultFS, path: VaultPath): Promise<string | null | undefined> {
  const note = await readNote(fs, path)
  if (note.frontmatterRaw === null) return null
  const value = frontmatterKeyValue(note.frontmatterRaw, 'id')?.trim()
  if (value !== undefined && value !== '') return value
  const yaml = frontmatterYaml(note.frontmatterRaw)
  return yaml !== null && !ID_KEY.test(yaml) ? null : undefined
}

export async function keepExplanation(
  deps: KeepDeps,
  path: VaultPath,
  text: string,
): Promise<KeepOutcome> {
  const now = (deps.now ?? (() => new Date()))()
  const daily = dailyNotePath(now)
  try {
    if (!(await deps.flushPending(daily))) return { kept: false, reason: 'unsaved' }
    await appendExplanation(deps.fs, deps.linkTextFor(path, daily), text, now)
  } catch (error) {
    return error instanceof DailyAppendError
      ? { kept: false, reason: 'blocked', where: error.where }
      : { kept: false, reason: 'error' }
  }
  const indexed = await deps.noteId(path).catch(() => undefined)
  const id = indexed === undefined ? await idInFile(deps.fs, path).catch(() => undefined) : indexed
  // Not knowing whether the note has an id is not the same as it having none.
  if (id === undefined) return { kept: true, daily, studied: 'failed' }
  if (id === null) return { kept: true, daily, studied: 'no-id' }
  const studied = await deps.recordStudied(id).catch((): StudiedRecord => 'failed')
  return { kept: true, daily, studied }
}
