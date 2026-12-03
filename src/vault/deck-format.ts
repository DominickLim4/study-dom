import { isVaultFsError, type VaultFS, type VaultPath } from '@/platform/types'
import { hasImageSignature } from './package-format'
import { splitExtension } from './names'
import { basename, dirname, isValidName, joinPath, pathKey } from './paths'

// The format of flashcard packs, without the YAML library (page code may import this module;
// reading a deck.md's frontmatter and editing its cards is in decks.ts, which loads it).
//
//   flashcards/<category>/…/<pack>/deck.md   type: deck, id, title, description, cover, color
//                                            body: free Markdown and the pack's ```card blocks
//   flashcards/<category>/…/<pack>/media/…   the images the cards and the cover show
//
// A pack is a folder under flashcards/ that holds a deck.md; the folders between flashcards/ and
// the pack are its categories, outermost first. Moving the folder changes the categories and
// nothing else: the pack's id and its cards' ids stay, and so does their review history.

export const DECKS_DIR = 'flashcards'
export const DECK_FILE = 'deck.md'
export const DECK_MEDIA_DIR = 'media'
export const DECK_TYPE = 'deck'

/** The frontmatter fields of a deck.md, in the order the app writes them. */
export const DECK_FIELDS = ['type', 'id', 'title', 'description', 'cover', 'color'] as const

/** The theme's named hues a pack may take. */
export const DECK_COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'] as const
export type DeckColor = (typeof DECK_COLORS)[number]

export function isDeckColor(value: unknown): value is DeckColor {
  return typeof value === 'string' && (DECK_COLORS as readonly string[]).includes(value)
}

export const DECK_LIMITS = {
  maxTitleLength: 200,
  maxDescriptionLength: 2000,
  maxIdLength: 128,
  /** One image, in bytes: an animated GIF of a few seconds fits. */
  maxMediaBytes: 8 * 1024 * 1024,
  /** Every file of a pack's media/ folder together, in bytes; storing past it is refused. */
  maxPackMediaBytes: 64 * 1024 * 1024,
  /** Characters of a media path as written in a card or in `cover`. */
  maxMediaRefLength: 512,
} as const

/**
 * The image types a pack may hold, by extension (compared without case), with their media type.
 * SVG is allowed because the app only ever shows a pack's images with an <img> element, where an
 * SVG's scripts and external loads do not run; it is never put into the page's DOM.
 */
export const DECK_MEDIA_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
} as const satisfies Record<string, string>

export type DeckMediaType = (typeof DECK_MEDIA_TYPES)[keyof typeof DECK_MEDIA_TYPES]

/**
 * Why an image of a pack cannot be shown. The card or the pack stays usable; only that image is
 * replaced by the problem.
 * - path: the path leaves the pack's media/ folder, or is not a path this format accepts;
 * - type: the extension is not one of DECK_MEDIA_TYPES;
 * - missing: no file at the path (or a folder);
 * - too-large: above DECK_LIMITS.maxMediaBytes;
 * - content: the file's first bytes are not those of its type (found only when it is read).
 */
export interface DeckMediaProblem {
  code: 'path' | 'type' | 'missing' | 'too-large' | 'content'
  message: string
}

/** An image a card or a cover names, as the index checked it against the vault's files. */
export interface DeckMedia {
  /** As written in the card or in `cover`. */
  ref: string
  /** The file it names, when the path is one this format accepts (it may still be missing). */
  path: VaultPath | null
  /** Why it cannot be shown; absent when it can be read (its content is checked on reading). */
  problem?: DeckMediaProblem
}

/** True for 'flashcards/…/<pack>/deck.md' with at least one folder for the pack. */
export function isDeckPath(path: VaultPath): boolean {
  const parts = path.split('/')
  return (
    parts.length >= 3 &&
    pathKey(parts[0] ?? '') === DECKS_DIR &&
    pathKey(parts[parts.length - 1] ?? '') === DECK_FILE
  )
}

/** True for 'flashcards/deck.md': not a pack (it would hold every other pack); reported. */
export function isMisplacedDeckPath(path: VaultPath): boolean {
  const parts = path.split('/')
  return (
    parts.length === 2 &&
    pathKey(parts[0] ?? '') === DECKS_DIR &&
    pathKey(parts[1] ?? '') === DECK_FILE
  )
}

/** True for flashcards/ and everything under it, compared as the vault compares paths. */
export function isInDecksDir(path: VaultPath): boolean {
  const key = pathKey(path)
  return key === DECKS_DIR || key.startsWith(`${DECKS_DIR}/`)
}

/** The categories of the pack in `dir` ('flashcards/A/B/Pack' → ['A', 'B']). */
export function deckCategories(dir: VaultPath): string[] {
  return dir.split('/').slice(1, -1)
}

/** The folder of the deck.md at `path`. */
export function deckDirOf(path: VaultPath): VaultPath {
  return dirname(path)
}

/** The media type of an allowed image file name, or null. */
export function deckMediaType(name: string): DeckMediaType | null {
  const ext = splitExtension(basename(name)).ext.toLowerCase()
  return Object.hasOwn(DECK_MEDIA_TYPES, ext)
    ? DECK_MEDIA_TYPES[ext as keyof typeof DECK_MEDIA_TYPES]
    : null
}

function mediaProblem(code: DeckMediaProblem['code'], message: string): DeckMediaProblem {
  return { code, message }
}

/**
 * The file a media path written in a pack (in a card or in `cover`) names, relative to the pack's
 * folder `dir`, or why it names none. Only 'media/<name>' and 'media/<folders>/<name>' are
 * accepted, exactly as written: no '.', '..' or empty segment, no leading '/', no '\\', no '%'
 * (an encoded separator cannot sneak in), no ':' (no drive or scheme), every segment a valid file
 * name, the first one `media` (compared as the vault compares names). Nothing is normalized but
 * Unicode (NFC), so what passes is what is read. The extension must be an allowed image type.
 */
export function resolveDeckMedia(
  dir: VaultPath,
  ref: unknown,
): { path: VaultPath } | { problem: DeckMediaProblem } {
  if (typeof ref !== 'string' || ref === '' || ref.length > DECK_LIMITS.maxMediaRefLength) {
    return { problem: mediaProblem('path', 'not a media path') }
  }
  const written = ref.normalize('NFC')
  if (/[\\%:]|\p{Cc}/u.test(written) || written.startsWith('/')) {
    return { problem: mediaProblem('path', 'the path must be like media/name.png') }
  }
  const segments = written.split('/')
  if (segments.length < 2 || pathKey(segments[0] ?? '') !== DECK_MEDIA_DIR) {
    return {
      problem: mediaProblem(
        'path',
        `the image must be inside the pack's ${DECK_MEDIA_DIR}/ folder`,
      ),
    }
  }
  if (segments.some((segment) => !isValidName(segment))) {
    return { problem: mediaProblem('path', 'the path has a name no file can have, or "." or ".."') }
  }
  if (deckMediaType(written) === null) {
    return {
      problem: mediaProblem(
        'type',
        `only ${Object.keys(DECK_MEDIA_TYPES).join(', ')} images are shown`,
      ),
    }
  }
  return { path: joinPath(dir, written) }
}

const SVG_SNIFF_BYTES = 4096
const svgDecoder = new TextDecoder('utf-8', { fatal: false })

/**
 * True when `bytes` start like an SVG document: optional byte order mark and white space, then
 * any XML declaration, comments, processing instructions and doctype, then an `<svg` element.
 */
function looksLikeSvg(bytes: Uint8Array): boolean {
  let text = svgDecoder.decode(bytes.subarray(0, SVG_SNIFF_BYTES))
  if (text.startsWith('﻿')) text = text.slice(1)
  for (;;) {
    text = text.trimStart()
    if (text.startsWith('<?')) {
      const end = text.indexOf('?>')
      if (end === -1) return false
      text = text.slice(end + 2)
    } else if (text.startsWith('<!--')) {
      const end = text.indexOf('-->')
      if (end === -1) return false
      text = text.slice(end + 3)
    } else if (/^<!doctype/iu.test(text)) {
      const end = text.indexOf('>')
      if (end === -1) return false
      text = text.slice(end + 1)
    } else {
      return /^<svg[\s>/]/u.test(text)
    }
  }
}

/**
 * True when `bytes` start as an image of the type the file name's extension says: PNG, JPEG,
 * WebP and GIF by their signature bytes, SVG by its first element. False for any other extension.
 */
export function hasDeckMediaSignature(name: string, bytes: Uint8Array): boolean {
  const type = deckMediaType(name)
  if (type === null) return false
  if (type === 'image/svg+xml') return looksLikeSvg(bytes)
  const ext = splitExtension(basename(name)).ext.toLowerCase()
  return hasImageSignature(ext, bytes)
}

/** An image of a pack, read and checked, ready to be shown with an <img> element. */
export interface DeckMediaFile {
  path: VaultPath
  bytes: Uint8Array
  type: DeckMediaType
}

/**
 * Reads the image a pack's card or cover names (`ref`, relative to the pack folder `dir`), with
 * every check: the path rules of resolveDeckMedia, the size (from the file's stat before reading,
 * and again after), and the first bytes against the type. Anything wrong is a problem, never an
 * exception; storage failures other than a missing file are thrown.
 */
export async function readDeckMedia(
  fs: VaultFS,
  dir: VaultPath,
  ref: unknown,
): Promise<{ file: DeckMediaFile } | { problem: DeckMediaProblem }> {
  const resolved = resolveDeckMedia(dir, ref)
  if ('problem' in resolved) return resolved
  const { path } = resolved
  const type = deckMediaType(path)
  if (type === null) return { problem: mediaProblem('type', 'not an allowed image type') }
  const missing = { problem: mediaProblem('missing', 'no image at this path') }
  const tooLarge = {
    problem: mediaProblem(
      'too-large',
      `larger than ${String(DECK_LIMITS.maxMediaBytes / (1024 * 1024))} MB`,
    ),
  }
  const stat = await fs.stat(path)
  if (stat === null) return missing
  if (stat.size > DECK_LIMITS.maxMediaBytes) return tooLarge
  let bytes: Uint8Array
  try {
    ;({ bytes } = await fs.readBytes(path))
  } catch (error) {
    if (isVaultFsError(error, 'not-found')) return missing
    throw error
  }
  if (bytes.length > DECK_LIMITS.maxMediaBytes) return tooLarge
  if (!hasDeckMediaSignature(path, bytes)) {
    return { problem: mediaProblem('content', 'the file is not the image its name says') }
  }
  return { file: { path, bytes, type } }
}

/**
 * True when a change to `paths` (as an index event reports them) may change what the packs show:
 * something under flashcards/, or the whole vault.
 */
export function affectsDecks(paths: readonly VaultPath[]): boolean {
  return paths.some((path) => path === '' || isInDecksDir(path))
}

/** A field of a deck.md that is missing or could not be used, or a problem of the pack's place. */
export interface DeckIssue {
  field:
    | 'file'
    | 'frontmatter'
    | 'type'
    | 'id'
    | 'title'
    | 'description'
    | 'cover'
    | 'color'
    | 'place'
    | 'media'
  message: string
}

/** What could be read from the frontmatter of a deck.md; the rest is in `issues`. */
export interface DeckFacts {
  id?: string
  title?: string
  description?: string
  /** The `cover` field as written: a media path of the pack (checked against the files later). */
  cover?: string
  color?: DeckColor
  issues: DeckIssue[]
}
