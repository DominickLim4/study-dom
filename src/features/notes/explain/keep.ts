import type { VaultFS, VaultPath } from '@/platform/types'
import { DailyAppendError, appendExplanation, dailyNotePath } from '@/vault'

// "Guardar" of "Explicar de memória": the explanation goes to today's daily note (created the way
// the app creates it), under a heading linking to the note; then, and only when that write landed,
// a `studied {note}` event is recorded. A note without an id is not recorded, the way "Marcar nota
// como estudada" refuses it: the log names notes by id, and adding one would rewrite the note.

/** How the `studied` event went: written, waiting in this device's outbox, or not recorded. */
export type StudiedRecord = 'saved' | 'queued' | 'failed'

export interface KeepDeps {
  fs: VaultFS
  /** Saves what an editor holds of `path`; false when text there stays unsaved. */
  flushPending: (path: VaultPath) => Promise<boolean>
  /** The text of a link to `path` written in `from`, as the editor writes it. */
  linkTextFor: (path: VaultPath, from: VaultPath) => string
  /** The note's frontmatter id, as the index read it; null when it has none. */
  noteId: (path: VaultPath) => Promise<string | null>
  /** Records `studied {note}` through the device's outbox. */
  recordStudied: (noteId: string) => Promise<StudiedRecord>
  now?: () => Date
}

/**
 * - kept: the section is in the daily note; `studied` says what became of the event (`no-id`: the
 *   note has no id, so none was recorded);
 * - unsaved: the daily note has text in an editor that could not be saved; nothing was written;
 * - blocked: the daily note ends where a section would not be read (an open code block);
 * - error: storage failed; nothing is known to be written.
 */
export type KeepOutcome =
  | { kept: true; daily: VaultPath; studied: StudiedRecord | 'no-id' }
  | { kept: false; reason: 'unsaved' | 'blocked' | 'error' }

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
    return { kept: false, reason: error instanceof DailyAppendError ? 'blocked' : 'error' }
  }
  const id = await deps.noteId(path).catch(() => null)
  if (id === null) return { kept: true, daily, studied: 'no-id' }
  const studied = await deps.recordStudied(id).catch((): StudiedRecord => 'failed')
  return { kept: true, daily, studied }
}
