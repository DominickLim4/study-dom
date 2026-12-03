import { ulid } from 'ulid'
import {
  VaultFsError,
  isVaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { BOM, DELIMITER, findFrontmatter } from './frontmatter-block'
import { createWithUniqueName, isInMetaDir, noteFileName, splitExtension } from './names'
import { basename, dirname, normalizePath } from './paths'
import { strings } from './strings'

export interface NoteFile {
  path: VaultPath
  /**
   * The frontmatter block exactly as on disk, from the first byte of the file (a byte order mark
   * included) through the line break after the closing '---'; null when the note has none.
   */
  frontmatterRaw: string | null
  /** Everything after the frontmatter. Without frontmatter it may start with a byte order mark. */
  body: string
  /** The stat the file had when this content was read or written. */
  stat: Stat
}

/**
 * A change of the whole file text applied on the way to the disk, given the text as it would be
 * written: in practice frontmatter edits (`text => applyFrontmatterEdits(text, edits).text`). It is
 * a function, not the edits, so that pages loading this module do not load the frontmatter editor.
 */
export type TextEdit = (text: string) => string

export type SaveResult =
  | { status: 'saved'; stat: Stat; note: NoteFile }
  /** The file changed on disk; nothing was written. `current` is what it holds now. */
  | { status: 'conflict'; current: NoteFile }
  /** The note is no longer at its path (deleted, renamed or replaced); nothing was written. */
  | { status: 'missing' }

/** `joinFrontmatter(...Object.values(splitFrontmatter(x)))` is `x` for every string. */
export function splitFrontmatter(text: string): { frontmatterRaw: string | null; body: string } {
  const block = findFrontmatter(text)
  if (block === null) return { frontmatterRaw: null, body: text }
  return { frontmatterRaw: text.slice(0, block.end), body: text.slice(block.end) }
}

/** Puts a line break between a frontmatter that ends the file without one and a body after it. */
export function joinFrontmatter(frontmatterRaw: string | null, body: string): string {
  if (frontmatterRaw === null) return body
  if (body !== '' && !frontmatterRaw.endsWith('\n')) return `${frontmatterRaw}\n${body}`
  return frontmatterRaw + body
}

/** The YAML text between the delimiters of a frontmatter block, or null if `raw` is not one. */
export function frontmatterYaml(raw: string): string | null {
  const block = findFrontmatter(raw)
  if (block?.end !== raw.length) return null
  return raw.slice(block.yamlStart, block.yamlEnd)
}

/** Restriction 14 for the text the app writes: LF line breaks and exactly one at the end. */
function normalizeBody(body: string): string {
  const content = body.replace(/\r\n?/gu, '\n').replace(/\n+$/u, '')
  return content === '' ? '' : `${content}\n`
}

/**
 * The file text for `body` under the frontmatter of `note`. The frontmatter is kept byte for byte
 * (restriction 12) even if it uses CRLF; only the body, which the editor produced, is normalized.
 * A byte order mark the file started with is kept.
 */
function composeText(note: NoteFile, body: string): string {
  const bom = note.frontmatterRaw === null && note.body.startsWith(BOM) ? BOM : ''
  const content = normalizeBody(body.startsWith(BOM) ? body.slice(1) : body)
  return joinFrontmatter(note.frontmatterRaw, bom + content)
}

/** The file text saveNoteBody writes for `body` over `note` (without an edit): for previews. */
export function composedNoteText(note: NoteFile, body: string): string {
  return body === note.body
    ? joinFrontmatter(note.frontmatterRaw, note.body)
    : composeText(note, body)
}

function newNoteText(now: Date): string {
  return `${DELIMITER}\nid: ${ulid(now.getTime())}\ncreated: ${now.toISOString()}\n${DELIMITER}\n`
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

function localDate(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Reads a note. Never writes, whatever the file looks like (restriction 11). */
export async function readNote(fs: VaultFS, path: VaultPath): Promise<NoteFile> {
  const normalized = normalizePath(path)
  const { text, stat } = await fs.readText(normalized)
  return { path: normalized, ...splitFrontmatter(text), stat }
}

/**
 * Creates a note named after `title` (see noteFileName) in `dir`, numbered if the name is taken,
 * with an `id` and a `created` time in its frontmatter. Throws VaultFsError('invalid-path') for a
 * title with no usable character or a folder inside `.studydom`.
 */
export async function createNote(
  fs: VaultFS,
  dir: VaultPath,
  title: string,
  now: Date = new Date(),
): Promise<NoteFile> {
  const folder = normalizePath(dir)
  if (isInMetaDir(folder)) {
    throw new VaultFsError('invalid-path', folder, { detail: 'notes do not go in .studydom' })
  }
  const name = noteFileName(title)
  if (name === null) {
    throw new VaultFsError('invalid-path', folder, {
      detail: 'the title has no character a file name can hold',
    })
  }
  const text = newNoteText(now)
  return createWithUniqueName(fs, folder, splitExtension(name), async (path) => {
    const stat = await fs.write(path, text, { ifUnchanged: null })
    return { path, frontmatterRaw: text, body: '', stat }
  })
}

/**
 * Saves `body` under the frontmatter `note` was read with, only if the file is still in the state
 * `note.stat` describes. Writes nothing when the text would not change, so opening and saving
 * untouched never rewrites a file. When the file changed meanwhile it is read again and returned
 * as a conflict, or as saved if it already holds this very text.
 *
 * `edit` changes the file text on the way (frontmatter keys, see TextEdit). A body equal to
 * `note.body` is kept byte for byte, so a change of the frontmatter alone never normalizes it.
 */
export async function saveNoteBody(
  fs: VaultFS,
  note: NoteFile,
  body: string,
  edit?: TextEdit,
): Promise<SaveResult> {
  const original = joinFrontmatter(note.frontmatterRaw, note.body)
  if (body === note.body && edit === undefined) {
    return { status: 'saved', stat: note.stat, note }
  }
  const text = composeEdited(note, body, edit)
  if (text === original) return { status: 'saved', stat: note.stat, note }
  let stat: Stat
  try {
    stat = await fs.write(note.path, text, { ifUnchanged: note.stat })
  } catch (error) {
    // 'exists': a folder took the path, or a file took the place of a parent folder.
    if (isVaultFsError(error, 'exists')) return { status: 'missing' }
    if (!isVaultFsError(error, 'changed')) throw error
    return readAfterChange(fs, note.path, text)
  }
  return { status: 'saved', stat, note: { path: note.path, ...splitFrontmatter(text), stat } }
}

/** The file text for `body` over `note`, changed by `edit`. */
function composeEdited(note: NoteFile, body: string, edit: TextEdit | undefined): string {
  const text =
    body === note.body ? joinFrontmatter(note.frontmatterRaw, note.body) : composeText(note, body)
  return edit === undefined ? text : edit(text)
}

async function readAfterChange(fs: VaultFS, path: VaultPath, text: string): Promise<SaveResult> {
  let current: NoteFile
  try {
    current = await readNote(fs, path)
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return { status: 'missing' }
    throw error
  }
  if (joinFrontmatter(current.frontmatterRaw, current.body) === text) {
    return { status: 'saved', stat: current.stat, note: current }
  }
  return { status: 'conflict', current }
}

/**
 * Saves `body` (under the frontmatter of `note`, kept verbatim unless `edit` changes it) as a new
 * file beside the note:
 * 'Nome (conflito AAAA-MM-DD HHmm).md' in local time, numbered if taken. The original file is not
 * touched and need not exist any more.
 */
export async function keepBoth(
  fs: VaultFS,
  note: NoteFile,
  body: string,
  now: Date = new Date(),
  edit?: TextEdit,
): Promise<NoteFile> {
  const composed = composeText(note, body)
  const text = edit === undefined ? composed : edit(composed)
  const { stem, ext } = splitExtension(basename(note.path))
  const label = ` (${strings.conflict} ${localDate(now)} ${pad(now.getHours())}${pad(now.getMinutes())})`
  return createWithUniqueName(fs, dirname(note.path), { stem, label, ext }, async (path) => {
    const stat = await fs.write(path, text, { ifUnchanged: null })
    return { path, ...splitFrontmatter(text), stat }
  })
}

/** 'daily/AAAA-MM-DD.md' for the local date of `date`. */
export function dailyNotePath(date: Date): VaultPath {
  return `daily/${localDate(date)}.md`
}

/**
 * Reads the daily note of `date`, creating it if missing. When two tabs create it at once, one
 * creation wins and the other reads what the winner wrote.
 */
export async function openDailyNote(
  fs: VaultFS,
  date: Date,
  now: Date = new Date(),
): Promise<NoteFile> {
  const path = dailyNotePath(date)
  try {
    return await readNote(fs, path)
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
  const text = newNoteText(now)
  try {
    const stat = await fs.write(path, text, { ifUnchanged: null })
    return { path, frontmatterRaw: text, body: '', stat }
  } catch (error) {
    if (!isVaultFsError(error, 'exists')) throw error
    return readNote(fs, path)
  }
}
