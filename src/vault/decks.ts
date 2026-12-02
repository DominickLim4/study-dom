import { ulid } from 'ulid'
import {
  VaultFsError,
  isVaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import { extractActivities, type ActivityBlock } from './activities'
import {
  ActivityInputError,
  activityBlock,
  activityYaml,
  newActivityId,
  type CardActivity,
} from './activity-format'
import {
  DECKS_DIR,
  DECK_FILE,
  DECK_LIMITS,
  DECK_MEDIA_DIR,
  DECK_TYPE,
  deckMediaType,
  hasDeckMediaSignature,
  isDeckColor,
  isDeckPath,
  resolveDeckMedia,
  type DeckColor,
  type DeckFacts,
} from './deck-format'
import { renameEntry, type RenameResult } from './files'
import { setFrontmatterText } from './frontmatter-edit'
import { frontmatterFields, ownField, readFrontmatter } from './indexer/frontmatter'
import {
  FOLDER_PLACEHOLDER,
  attachmentFileName,
  createWithUniqueName,
  folderName,
  splitExtension,
} from './names'
import { splitFrontmatter } from './notes'
import { basename, dirname, joinPath, normalizePath, pathKey } from './paths'

// Flashcard packs: reading a deck.md's frontmatter, creating packs, editing their cards one block
// at a time, storing their images and moving them between categories. Loads the YAML library (to
// read card blocks): page code reaches it only through modules it loads on demand (@/vault/lazy).

function cleanText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim()
}

function shortText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = cleanText(value)
  return text === '' || text.length > max ? null : text
}

/**
 * What a deck.md's frontmatter says, field by field: a field missing or of the wrong kind is
 * reported in `issues` and left out; nothing here throws on what the file holds. Missing
 * `description`, `cover` and `color` are normal; missing `type`, `id` and `title` are issues (the
 * pack still works: its title is then its folder's name).
 */
export function readDeckFrontmatter(raw: string | null): DeckFacts {
  const facts: DeckFacts = { issues: [] }
  const issues = facts.issues
  const fields = frontmatterFields(raw)
  if ('problem' in fields) {
    issues.push({ field: 'frontmatter', message: fields.problem })
    return facts
  }
  const { data } = fields
  const type = ownField(data, 'type')
  if (type === undefined) issues.push({ field: 'type', message: `no "type: ${DECK_TYPE}"` })
  else if (type !== DECK_TYPE) issues.push({ field: 'type', message: `type is not "${DECK_TYPE}"` })

  const id = readFrontmatter(raw).id
  if (id !== undefined) facts.id = id
  else if (ownField(data, 'id') === undefined) issues.push({ field: 'id', message: 'no id' })
  else issues.push({ field: 'id', message: 'the id is not usable text' })

  const title = shortText(ownField(data, 'title'), DECK_LIMITS.maxTitleLength)
  if (title !== null) facts.title = title
  else issues.push({ field: 'title', message: 'no title of 1 to 200 characters' })

  const description = ownField(data, 'description')
  if (typeof description === 'string' && description.trim() !== '') {
    if (description.length <= DECK_LIMITS.maxDescriptionLength) {
      facts.description = description.trim()
    } else {
      issues.push({ field: 'description', message: 'the description is too long' })
    }
  } else if (description !== undefined && description !== null && description !== '') {
    issues.push({ field: 'description', message: 'the description is not text' })
  }

  const cover = ownField(data, 'cover')
  if (typeof cover === 'string' && cover !== '' && cover.length <= DECK_LIMITS.maxMediaRefLength) {
    facts.cover = cover
  } else if (cover !== undefined && cover !== null && cover !== '') {
    issues.push({ field: 'cover', message: 'the cover is not a media path' })
  }

  const color = ownField(data, 'color')
  if (isDeckColor(color)) facts.color = color
  else if (color !== undefined && color !== null) {
    issues.push({ field: 'color', message: 'the color is not one of the theme hues' })
  }
  return facts
}

/** A value given to a pack writer that the format cannot hold. */
export class DeckInputError extends Error {
  /**
   * title, description, color, cover: that field; card: a card's content; type, too-large,
   * content, pack-full: an image refused (see storeDeckImage); place: where the pack would go;
   * block: the card's block cannot be edited safely here (edit it in the note).
   */
  readonly code:
    | 'title'
    | 'description'
    | 'color'
    | 'cover'
    | 'card'
    | 'type'
    | 'too-large'
    | 'content'
    | 'pack-full'
    | 'place'
    | 'block'

  constructor(code: DeckInputError['code'], message: string) {
    super(message)
    this.name = 'DeckInputError'
    this.code = code
  }
}

function invalidName(where: VaultPath, what: string): VaultFsError {
  return new VaultFsError('invalid-path', where, {
    detail: `the ${what} has no character a folder name can hold`,
  })
}

/** The folders of `categories` under flashcards/, each cleaned like any folder name. */
function categoryDir(categories: readonly string[]): VaultPath {
  const names = categories.map((category) => {
    const name = folderName(category)
    if (name === null) throw invalidName(DECKS_DIR, 'category')
    return name
  })
  return joinPath(DECKS_DIR, ...names)
}

/** Throws DeckInputError('place') when a folder from flashcards/ down to `dir` is a pack. */
async function refuseInsidePack(fs: VaultFS, dir: VaultPath): Promise<void> {
  const parts = dir.split('/')
  for (let depth = 2; depth <= parts.length; depth++) {
    const folder = parts.slice(0, depth).join('/')
    if ((await fs.stat(joinPath(folder, DECK_FILE))) !== null) {
      throw new DeckInputError('place', `"${folder}" is a pack: a pack cannot go inside another`)
    }
  }
}

function checkTitle(title: string): string {
  const text = cleanText(title)
  if (text === '' || text.length > DECK_LIMITS.maxTitleLength) {
    throw new DeckInputError('title', 'a title of 1 to 200 characters is required')
  }
  return text
}

function checkDescription(description: string): string {
  if (description.length > DECK_LIMITS.maxDescriptionLength) {
    throw new DeckInputError('description', 'the description is too long')
  }
  return description.trim()
}

function checkColor(color: unknown): DeckColor {
  if (!isDeckColor(color)) throw new DeckInputError('color', 'not one of the theme hues')
  return color
}

export interface NewDeck {
  title: string
  /** Outermost first: ['Programação', 'Python']. Each is cleaned like a folder name. */
  categories?: readonly string[]
  description?: string
  color?: DeckColor
}

/** The text of a new deck.md: its frontmatter, nothing else. */
export function deckText(input: NewDeck, id: string): string {
  const lines = ['---', `type: ${DECK_TYPE}`, `id: ${id}`]
  lines.push(`title: ${JSON.stringify(checkTitle(input.title))}`)
  const description = input.description === undefined ? '' : checkDescription(input.description)
  if (description !== '') lines.push(`description: ${JSON.stringify(description)}`)
  if (input.color !== undefined) lines.push(`color: ${checkColor(input.color)}`)
  lines.push('---', '')
  return lines.join('\n')
}

export interface CreatedDeck {
  /** 'flashcards/<categories>/<pack>' */
  dir: VaultPath
  /** '<dir>/deck.md' */
  path: VaultPath
  id: string
  stat: Stat
}

/**
 * Creates a pack: a folder named after the title under the categories' folders (numbered when the
 * name is taken), its deck.md with a new id, and an empty media/ folder. Throws
 * VaultFsError('invalid-path') for a title or category with no usable character, DeckInputError
 * for a value the format cannot hold or a category inside another pack. Never writes over
 * anything: deck.md is created with `ifUnchanged: null`.
 */
export async function createDeck(
  fs: VaultFS,
  input: NewDeck,
  now: Date = new Date(),
): Promise<CreatedDeck> {
  const folder = folderName(input.title)
  if (folder === null) throw invalidName(DECKS_DIR, 'title')
  const parent = categoryDir(input.categories ?? [])
  const id = ulid(now.getTime())
  const text = deckText(input, id)
  await refuseInsidePack(fs, parent)
  const created = await createWithUniqueName(fs, parent, { stem: folder, ext: '' }, async (dir) => {
    const path = joinPath(dir, DECK_FILE)
    try {
      const stat = await fs.write(path, text, { ifUnchanged: null })
      return { dir, path, id, stat }
    } catch (error) {
      // Taken meanwhile by another writer: the folder, its deck.md, or a file in its place.
      const taken = isVaultFsError(error, 'exists') && (error.path === dir || error.path === path)
      throw taken ? new VaultFsError('exists', dir) : error
    }
  })
  try {
    await fs.write(joinPath(created.dir, DECK_MEDIA_DIR, FOLDER_PLACEHOLDER), '', {
      ifUnchanged: null,
    })
  } catch (error) {
    if (!isVaultFsError(error, 'exists')) throw error
  }
  return created
}

// ---- cards ------------------------------------------------------------------------------------

/** What a card shows: each side's text ('' for none) and image path as written. */
export interface DeckCardContent {
  front: string
  back: string
  frontImage?: string
  backImage?: string
}

/** A change to a card: a value to set, null to remove it, absent to keep it. */
export interface DeckCardChange {
  front?: string | null
  back?: string | null
  frontImage?: string | null
  backImage?: string | null
}

/**
 * The outcome of a card edit. `saved`: written (or nothing to write), with the file's new stat;
 * `missing-file`: no deck.md at the path; `missing-card`: no valid card with that id in it now;
 * `card-changed`: the card is not what the screen showed (`current` is what it is now); nothing
 * was written in the last three.
 */
export type DeckCardResult =
  | { kind: 'saved'; id: string; stat: Stat; text: string }
  | { kind: 'missing-file' }
  | { kind: 'missing-card' }
  | { kind: 'card-changed'; current: DeckCardContent }

/** Tries made when the file changes between reading it and writing it. */
const MAX_TRIES = 5

function contentOf(card: CardActivity): DeckCardContent {
  const content: DeckCardContent = { front: card.front, back: card.back }
  if (card.frontImage !== undefined) content.frontImage = card.frontImage
  if (card.backImage !== undefined) content.backImage = card.backImage
  return content
}

function sameContent(a: DeckCardContent, b: DeckCardContent): boolean {
  return (
    a.front === b.front &&
    a.back === b.back &&
    (a.frontImage ?? '') === (b.frontImage ?? '') &&
    (a.backImage ?? '') === (b.backImage ?? '')
  )
}

function cardBlocks(body: string): (ActivityBlock & { activity: CardActivity })[] {
  return extractActivities(body).filter(
    (block): block is ActivityBlock & { activity: CardActivity } =>
      block.kind === 'card' && block.activity?.kind === 'card',
  )
}

type Edit<T> = { write: string } | { stop: T }

/**
 * Reads the file, applies `edit` to its text and writes the result over exactly the version read
 * (`ifUnchanged`). When the file changes in between, it is read again and `edit` applied to what
 * it holds now, so a change made elsewhere is never written over: `edit` decides again from it.
 * Gives the written text and stat (the read ones when there was nothing to write), what `edit`
 * stopped with, or null when there is no file at `path`.
 */
async function editFile<T>(
  fs: VaultFS,
  path: VaultPath,
  edit: (text: string) => Edit<T>,
): Promise<{ text: string; stat: Stat } | { stop: T } | null> {
  for (let attempt = 1; ; attempt++) {
    let read: { text: string; stat: Stat }
    try {
      read = await fs.readText(path)
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return null
      throw error
    }
    const outcome = edit(read.text)
    if ('stop' in outcome) return outcome
    if (outcome.write === read.text) return read
    try {
      const stat = await fs.write(path, outcome.write, { ifUnchanged: read.stat })
      return { text: outcome.write, stat }
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return null
      const retry = isVaultFsError(error, 'changed') || isVaultFsError(error, 'exists')
      if (!retry || attempt >= MAX_TRIES) throw error
    }
  }
}

type CardStop = Extract<DeckCardResult, { kind: 'missing-card' | 'card-changed' }>

/** editFile for a card edit, as a DeckCardResult. */
async function editCards(
  fs: VaultFS,
  path: VaultPath,
  id: string,
  edit: (text: string) => Edit<CardStop>,
): Promise<DeckCardResult> {
  const result = await editFile(fs, path, edit)
  if (result === null) return { kind: 'missing-file' }
  if ('stop' in result) return result.stop
  return { kind: 'saved', id, ...result }
}

function lineBreakOf(text: string): string {
  const newline = text.indexOf('\n')
  return newline > 0 && text[newline - 1] === '\r' ? '\r\n' : '\n'
}

/** The content of a card as a new block body would hold it, or a DeckInputError. */
function cardYaml(id: string, content: DeckCardContent): string {
  try {
    const card: Parameters<typeof activityYaml>[0] = {
      kind: 'card',
      id,
      front: content.front,
      back: content.back,
    }
    if (content.frontImage !== undefined) card.frontImage = content.frontImage
    if (content.backImage !== undefined) card.backImage = content.backImage
    return activityYaml(card)
  } catch (error) {
    if (error instanceof ActivityInputError) throw new DeckInputError('card', error.message)
    throw error
  }
}

const KEYS: Record<keyof DeckCardChange, string> = {
  front: 'front',
  back: 'back',
  frontImage: 'front_image',
  backImage: 'back_image',
}

/**
 * The block's YAML with `change` applied key by key on the lines of those keys only (comments,
 * order and other keys kept), or null when the block is not plain enough for that (a value on
 * several lines, flow style, a repeated key, indentation).
 */
function editLines(yaml: string, change: DeckCardChange): string | null {
  const eol = lineBreakOf(yaml)
  // The block is edited as a frontmatter block, which has the same shape: lines of `key: value`.
  let text = `---${eol}${yaml}---${eol}`
  for (const [field, key] of Object.entries(KEYS) as [keyof DeckCardChange, string][]) {
    const value = change[field]
    if (value === undefined) continue
    const result = setFrontmatterText(text, key, value === '' ? null : value)
    if (!result.ok) return null
    text = result.text
  }
  if (!text.startsWith(`---${eol}`) || !text.endsWith(`---${eol}`)) return null
  return text.slice(3 + eol.length, text.length - 3 - eol.length)
}

/** Where the body starts in the file. */
function bodyOffset(text: string): number {
  return text.length - splitFrontmatter(text).body.length
}

function merged(current: DeckCardContent, change: DeckCardChange): DeckCardContent {
  const pick = (value: string | null | undefined, before: string) =>
    value === undefined ? before : (value ?? '')
  const next: DeckCardContent = {
    front: pick(change.front, current.front),
    back: pick(change.back, current.back),
  }
  const frontImage = pick(change.frontImage, current.frontImage ?? '')
  const backImage = pick(change.backImage, current.backImage ?? '')
  if (frontImage !== '') next.frontImage = frontImage
  if (backImage !== '') next.backImage = backImage
  return next
}

/** True when the body's card blocks are exactly `expected` (by id and content), in order. */
function cardsAre(body: string, expected: readonly { id: string; content: DeckCardContent }[]) {
  const cards = cardBlocks(body)
  return (
    cards.length === expected.length &&
    cards.every((block, index) => {
      const want = expected[index]
      return want?.id === block.activity.id && sameContent(contentOf(block.activity), want.content)
    })
  )
}

/**
 * Adds a card at the end of the pack's deck.md (or of any note) as a new ```card block with a new
 * id, after a blank line. Nothing else in the file changes. Throws DeckInputError('card') for a
 * card without text or image on a side, or an image field that is not a media path.
 */
export async function addDeckCard(
  fs: VaultFS,
  path: VaultPath,
  card: DeckCardContent,
  now: Date = new Date(),
): Promise<DeckCardResult> {
  const id = newActivityId('card', now)
  cardYaml(id, card)
  for (const [field, image] of [
    ['front_image', card.frontImage],
    ['back_image', card.backImage],
  ] as const) {
    if (image !== undefined && 'problem' in resolveDeckMedia(dirname(path), image)) {
      throw new DeckInputError('card', `${field}: not a path in the pack's media folder`)
    }
  }
  return editCards(fs, path, id, (text) => {
    const body = splitFrontmatter(text).body
    const before = cardBlocks(body).map((block) => ({
      id: block.activity.id,
      content: contentOf(block.activity),
    }))
    const eol = lineBreakOf(text)
    const block = activityBlock({ kind: 'card', id, ...card }).replaceAll('\n', eol)
    let next = text
    if (next !== '' && !next.endsWith('\n')) next += eol
    // A blank line between what the body holds and the new card.
    if (body.trim() !== '' && !next.endsWith(`${eol}${eol}`)) next += eol
    next += block
    const content = merged({ front: '', back: '' }, { ...card })
    if (!cardsAre(splitFrontmatter(next).body, [...before, { id, content }])) {
      throw new DeckInputError('block', 'the card would not read back as written')
    }
    return { write: next }
  })
}

/**
 * Changes one card of the file, found by `id`, touching only that card's block: the lines of the
 * changed keys when the block is plain `key: value` lines, else the block's content rewritten
 * from its fields (other keys written in that block are then dropped). `expect` is the card as the
 * screen showed it: if the file now holds something else for it, nothing is written
 * (`card-changed`). Call `flushPending` for the path first when it may be open in the editor.
 */
export async function updateDeckCard(
  fs: VaultFS,
  path: VaultPath,
  id: string,
  change: DeckCardChange,
  expect: DeckCardContent,
): Promise<DeckCardResult> {
  for (const [field, image] of [
    ['front_image', change.frontImage],
    ['back_image', change.backImage],
  ] as const) {
    if (
      typeof image === 'string' &&
      image !== '' &&
      'problem' in resolveDeckMedia(dirname(path), image)
    ) {
      throw new DeckInputError('card', `${field}: not a path in the pack's media folder`)
    }
  }
  return editCards(fs, path, id, (text) => {
    const offset = bodyOffset(text)
    const body = text.slice(offset)
    const blocks = cardBlocks(body)
    const target = blocks.find((block) => block.activity.id === id)
    if (target === undefined) return { stop: { kind: 'missing-card' } }
    const current = contentOf(target.activity)
    if (!sameContent(current, expect)) return { stop: { kind: 'card-changed', current } }
    const next = merged(current, change)
    const yaml = cardYaml(id, next)
    const expected = blocks.map((block) =>
      block === target
        ? { id, content: next }
        : { id: block.activity.id, content: contentOf(block.activity) },
    )
    const opening = body.slice(target.start, target.contentStart)
    const indent = /^ */u.exec(opening)?.[0] ?? ''
    const written = body.slice(target.contentStart, target.contentEnd)
    const replace = (content: string) =>
      text.slice(0, offset + target.contentStart) + content + text.slice(offset + target.contentEnd)
    if (indent === '') {
      const edited = editLines(written, change)
      if (edited !== null) {
        const candidate = replace(edited)
        if (cardsAre(splitFrontmatter(candidate).body, expected)) return { write: candidate }
      }
    }
    const eol = lineBreakOf(written === '' ? text : written)
    const rewritten = yaml
      .split('\n')
      .map((line) => (line === '' ? line : indent + line))
      .join(eol)
    const candidate = replace(rewritten)
    if (!cardsAre(splitFrontmatter(candidate).body, expected)) {
      throw new DeckInputError('block', 'the card would not read back as written')
    }
    return { write: candidate }
  })
}

/**
 * Removes one card of the file, found by `id`: its whole block, and the blank line before it
 * when there is one. Nothing else changes. `expect` as for updateDeckCard. The card's review
 * history stays in the log (it returns if a block with that id comes back).
 */
export async function removeDeckCard(
  fs: VaultFS,
  path: VaultPath,
  id: string,
  expect: DeckCardContent,
): Promise<DeckCardResult> {
  return editCards(fs, path, id, (text) => {
    const offset = bodyOffset(text)
    const body = text.slice(offset)
    const blocks = cardBlocks(body)
    const target = blocks.find((block) => block.activity.id === id)
    if (target === undefined) return { stop: { kind: 'missing-card' } }
    const current = contentOf(target.activity)
    if (!sameContent(current, expect)) return { stop: { kind: 'card-changed', current } }
    let start = offset + target.start
    const before = text.slice(0, start)
    const blank = /(?:\r?\n)(\r?\n)$/u.exec(before)
    if (blank !== null && start - (blank[1]?.length ?? 0) >= offset) {
      start -= blank[1]?.length ?? 0
    }
    const candidate = text.slice(0, start) + text.slice(offset + target.end)
    const expected = blocks
      .filter((block) => block !== target)
      .map((block) => ({ id: block.activity.id, content: contentOf(block.activity) }))
    if (!cardsAre(splitFrontmatter(candidate).body, expected)) {
      throw new DeckInputError('block', 'the other cards would not read back as they were')
    }
    return { write: candidate }
  })
}

// ---- pack details -----------------------------------------------------------------------------

/** A change to a pack's frontmatter: a value to set, null to remove it, absent to keep it. */
export interface DeckInfoChange {
  title?: string
  description?: string | null
  color?: DeckColor | null
  /** A media path of the pack, as 'media/capa.png'. */
  cover?: string | null
}

export type DeckInfoResult =
  | { kind: 'saved'; stat: Stat }
  | { kind: 'missing-file' }
  /** The frontmatter is not plain enough to change one line (see FrontmatterRefusal). */
  | { kind: 'refused'; field: string }

/**
 * Changes fields of a deck.md's frontmatter, each on its own line only (see setFrontmatterText);
 * the body and every other line stay byte for byte. Written over exactly the version read; when
 * the file changed meanwhile the change is applied again to what it holds now.
 */
export async function updateDeckInfo(
  fs: VaultFS,
  path: VaultPath,
  change: DeckInfoChange,
): Promise<DeckInfoResult> {
  const edits: [string, string | null][] = []
  if (change.title !== undefined) edits.push(['title', checkTitle(change.title)])
  if (change.description !== undefined) {
    const text = change.description === null ? '' : checkDescription(change.description)
    edits.push(['description', text === '' ? null : text])
  }
  if (change.color !== undefined) {
    edits.push(['color', change.color === null ? null : checkColor(change.color)])
  }
  if (change.cover !== undefined) {
    if (change.cover !== null && 'problem' in resolveDeckMedia(dirname(path), change.cover)) {
      throw new DeckInputError('cover', "the cover must be an image in the pack's media folder")
    }
    edits.push(['cover', change.cover])
  }
  const result = await editFile<string>(fs, path, (text) => {
    let next = text
    for (const [key, value] of edits) {
      const edited = setFrontmatterText(next, key, value)
      if (!edited.ok) return { stop: key }
      next = edited.text
    }
    return { write: next }
  })
  if (result === null) return { kind: 'missing-file' }
  if ('stop' in result) return { kind: 'refused', field: result.stop }
  return { kind: 'saved', stat: result.stat }
}

// ---- images -----------------------------------------------------------------------------------

/**
 * Stores an image in the pack's media/ folder under a usable, unique name made from `fileName`,
 * and returns the path to write in a card or as the cover ('media/<name>') and its vault path.
 * Refused with DeckInputError: an extension that is not an allowed image (`type`), bytes that do
 * not start as that type (`content`), above DECK_LIMITS.maxMediaBytes (`too-large`), or a pack
 * whose media would pass DECK_LIMITS.maxPackMediaBytes (`pack-full`). Never writes over a file.
 */
export async function storeDeckImage(
  fs: VaultFS,
  dir: VaultPath,
  bytes: Uint8Array,
  fileName: string,
): Promise<{ ref: string; path: VaultPath }> {
  const pack = normalizePath(dir)
  if (
    !isDeckPath(joinPath(pack, DECK_FILE)) ||
    (await fs.stat(joinPath(pack, DECK_FILE))) === null
  ) {
    throw new DeckInputError('place', 'not a pack folder')
  }
  if (deckMediaType(fileName) === null) {
    throw new DeckInputError('type', 'only PNG, JPEG, WebP, GIF and SVG images are accepted')
  }
  if (bytes.length > DECK_LIMITS.maxMediaBytes) {
    throw new DeckInputError('too-large', 'the image is larger than 8 MB')
  }
  if (!hasDeckMediaSignature(fileName, bytes)) {
    throw new DeckInputError('content', 'the file is not the image its name says')
  }
  const media = joinPath(pack, DECK_MEDIA_DIR)
  let used = 0
  try {
    for (const entry of await fs.list(media, { recursive: true })) {
      if (entry.kind === 'file') used += entry.size
    }
  } catch (error) {
    if (!isVaultFsError(error, 'not-found')) throw error
  }
  if (used + bytes.length > DECK_LIMITS.maxPackMediaBytes) {
    throw new DeckInputError('pack-full', 'the pack has no room for more images')
  }
  const name = splitExtension(attachmentFileName(fileName))
  return createWithUniqueName(fs, media, name, async (path) => {
    await fs.write(path, bytes, { ifUnchanged: null })
    return { ref: `${DECK_MEDIA_DIR}/${basename(path)}`, path }
  })
}

// ---- moving -----------------------------------------------------------------------------------

/**
 * Moves (and may rename) the pack in `dir` to `categories`, under the folder name `folder` (its
 * current one when absent): a rename of the folder (see renameEntry), so links to its notes are
 * kept. The pack's id and its cards' ids do not change, so neither does their review history.
 * Throws VaultFsError('exists') when the destination is taken, DeckInputError('place') when `dir`
 * is not a pack or the destination is inside a pack.
 */
export async function moveDeck(
  fs: VaultFS,
  dir: VaultPath,
  to: { categories: readonly string[]; folder?: string },
): Promise<{ dir: VaultPath; rename: RenameResult }> {
  const source = normalizePath(dir)
  if (
    !isDeckPath(joinPath(source, DECK_FILE)) ||
    (await fs.stat(joinPath(source, DECK_FILE))) === null
  ) {
    throw new DeckInputError('place', 'not a pack folder')
  }
  const name = folderName(to.folder ?? basename(source))
  if (name === null) throw invalidName(source, 'name')
  const parent = categoryDir(to.categories)
  const target = joinPath(parent, name)
  if (pathKey(parent) === pathKey(source) || pathKey(parent).startsWith(`${pathKey(source)}/`)) {
    throw new DeckInputError('place', 'a pack cannot go inside itself')
  }
  await refuseInsidePack(fs, parent)
  const rename = await renameEntry(fs, source, target)
  return { dir: target, rename }
}
