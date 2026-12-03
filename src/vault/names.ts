import { isVaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { basename, isValidName, joinPath, pathKey } from './paths'
import { strings } from './strings'
import { META_DIR } from './vault'

/** The longest file name, in UTF-8 bytes, that every platform a vault travels to accepts. */
export const MAX_NAME_BYTES = 255
/** Room left after a title-derived stem for a number, a conflict label and an extension. */
const MAX_STEM_BYTES = 200
/** Consecutive names refused by other writers before giving up on finding a free one. */
const MAX_REFUSALS = 100

/**
 * The file that stands for a folder created empty: the vault has no empty folders, so a folder
 * exists only while a file is in it. It is hidden from notes and attachments.
 */
export const FOLDER_PLACEHOLDER = '.keep'

// Characters a file name cannot hold (see paths.ts) plus those that end or split a wikilink.
const unsafeInName = /[<>:"/\\|?*#^[\]\p{Cc}]/gu
const linkBreaking = /[#^[\]|]/u
const encoder = new TextEncoder()
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function byteLength(text: string): number {
  return encoder.encode(text).length
}

/** The longest prefix of `text` within `max` UTF-8 bytes that does not split a character. */
function truncateToBytes(text: string, max: number): string {
  if (byteLength(text) <= max) return text
  let out = ''
  let used = 0
  for (const { segment } of graphemes.segment(text)) {
    const size = byteLength(segment)
    if (used + size > max) break
    out += segment
    used += size
  }
  return out
}

/** Leading dots would hide the file; trailing dots and spaces are invalid on Windows. */
function trimName(text: string): string {
  return text.replace(/^[.\s]+/u, '').replace(/[.\s]+$/u, '')
}

function cleanStem(text: string): string {
  const cleaned = trimName(text.normalize('NFC').replace(unsafeInName, ' ').replace(/\s+/gu, ' '))
  return trimName(truncateToBytes(cleaned, MAX_STEM_BYTES))
}

/** Appends '_' to a Windows device name ('CON', 'aux.') so the name becomes usable. */
function avoidReserved(stem: string, ext: string): string {
  if (isValidName(stem + ext)) return stem
  const dot = stem.indexOf('.')
  const head = (dot === -1 ? stem : stem.slice(0, dot)).trimEnd()
  return `${head}_${stem.slice(head.length)}`
}

export function splitExtension(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? { stem: name, ext: '' } : { stem: name.slice(0, dot), ext: name.slice(dot) }
}

/**
 * The file name for a note title. Characters a file name cannot hold, and those that would break
 * a wikilink to the note (`# ^ [ ] |`), become spaces; runs of spaces collapse; leading and
 * trailing dots and spaces go; a Windows device name gets a '_'; a very long title is cut at a
 * character boundary. An empty title gives the untitled name. A title with text but no usable
 * character gives null, so the caller can say so instead of the title vanishing.
 */
export function noteFileName(title: string): string | null {
  const stem = cleanStem(title)
  if (stem === '') return title.trim() === '' ? `${strings.untitledNote}.md` : null
  return `${avoidReserved(stem, '.md')}.md`
}

/** A folder name typed by the user, by the rules of noteFileName; null when nothing is usable. */
export function folderName(title: string): string | null {
  const stem = cleanStem(title)
  return stem === '' ? null : avoidReserved(stem, '')
}

/** A usable, embeddable file name for an attachment, keeping its extension when it can. */
export function attachmentFileName(fileName: string): string {
  const { stem, ext } = splitExtension(fileName.normalize('NFC'))
  const cleanExt = ext.replace(unsafeInName, '').replace(/\s+/gu, '')
  const usableExt = cleanExt === '.' ? '' : cleanExt
  const cleaned = cleanStem(stem)
  const base = cleaned === '' ? strings.attachment : cleaned
  const name = avoidReserved(base, usableExt) + usableExt
  return isValidName(name) ? name : avoidReserved(base, '')
}

/** True for `.studydom` and everything inside it, compared as the vault compares paths. */
export function isInMetaDir(path: VaultPath): boolean {
  const key = pathKey(path)
  const meta = pathKey(META_DIR)
  return key === meta || key.startsWith(`${meta}/`)
}

export function isFolderPlaceholder(path: VaultPath): boolean {
  return basename(path) === FOLDER_PLACEHOLDER
}

/** A wikilink cannot point to a name containing `# ^ [ ] |`. */
export function isLinkableName(name: string): boolean {
  return !linkBreaking.test(name)
}

function fitName(stem: string, suffix: string, ext: string): string {
  const budget = MAX_NAME_BYTES - byteLength(suffix + ext)
  const fitted =
    byteLength(stem) <= budget ? stem : truncateToBytes(stem, budget).replace(/[.\s]+$/u, '')
  return fitted + suffix + ext
}

/**
 * The name createWithUniqueName tries at `number`: `stem+ext` for 1, `stem 2+ext` for 2…, the stem
 * shortened when the name would be too long.
 */
export function numberedName(stem: string, number: number, ext: string): string {
  return fitName(stem, number === 1 ? '' : ` ${String(number)}`, ext)
}

/**
 * The path createWithUniqueName would try first in `dir` right now: `stem+ext`, else the first
 * free numbered name. For showing before creating; another writer may still take it meanwhile,
 * and then the creation moves on to the next number.
 */
export async function firstFreeName(
  fs: VaultFS,
  dir: VaultPath,
  name: { stem: string; label?: string; ext: string },
): Promise<VaultPath> {
  const taken = new Set<string>()
  try {
    for (const entry of await fs.list(dir)) taken.add(pathKey(entry.path))
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
  for (let number = 1; ; number++) {
    const suffix = (name.label ?? '') + (number === 1 ? '' : ` ${String(number)}`)
    const candidate = joinPath(dir, fitName(name.stem, suffix, name.ext))
    if (!taken.has(pathKey(candidate))) return candidate
  }
}

/**
 * Creates something under the first free name in `dir`:`stem+label+ext`, then `stem+label 2+ext`,
 * `stem+label 3+ext`… A name too long is shortened in `stem`, never in `label`. `attempt` must
 * refuse an existing destination with VaultFsError('exists') for that same path (a write with
 * `ifUnchanged: null`, or a rename); another writer taking a name between the listing and the
 * attempt then just moves on to the next one. Any other error is rethrown.
 */
export async function createWithUniqueName<T>(
  fs: VaultFS,
  dir: VaultPath,
  name: { stem: string; label?: string; ext: string },
  attempt: (path: VaultPath) => Promise<T>,
): Promise<T> {
  const taken = new Set<string>()
  try {
    for (const entry of await fs.list(dir)) taken.add(pathKey(entry.path))
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
  let refused = 0
  for (let number = 1; ; number++) {
    const suffix = (name.label ?? '') + (number === 1 ? '' : ` ${String(number)}`)
    const candidate = joinPath(dir, fitName(name.stem, suffix, name.ext))
    if (taken.has(pathKey(candidate))) continue
    try {
      return await attempt(candidate)
    } catch (error) {
      if (!isVaultFsError(error, 'exists') || error.path !== candidate) throw error
      taken.add(pathKey(candidate))
      refused += 1
      if (refused >= MAX_REFUSALS) throw error
    }
  }
}
