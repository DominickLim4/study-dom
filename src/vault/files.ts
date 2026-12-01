import {
  VaultFsError,
  isVaultFsError,
  type Stat,
  type VaultFS,
  type VaultPath,
} from '@/platform/types'
import {
  createLinkResolver,
  isLinkTarget,
  rewriteWikiLinks,
  type LinkResolver,
  type ResolvedLink,
} from './links'
import {
  FOLDER_PLACEHOLDER,
  attachmentFileName,
  createWithUniqueName,
  isInMetaDir,
  isLinkableName,
  splitExtension,
} from './names'
import { joinFrontmatter, splitFrontmatter } from './notes'
import { basename, dirname, joinPath, normalizePath, pathKey } from './paths'

export const ATTACHMENTS_DIR = 'attachments'

/**
 * Why a note was not (fully) updated by a rename:
 * - changed: it changed, moved or disappeared between being read and being rewritten;
 * - unreadable: it could not be read as text;
 * - unlinkable: a link in it could not be rewritten to keep pointing at the same file;
 * - failed: storage refused the write.
 */
export type RenameSkipReason = 'changed' | 'unreadable' | 'unlinkable' | 'failed'

export interface RenameResult {
  updatedLinks: { path: VaultPath; count: number }[]
  skipped: { path: VaultPath; reason: RenameSkipReason }[]
}

interface Rewrite {
  /** Where the note is after the rename. */
  path: VaultPath
  /** The text and stat it was read with, before the rename. */
  text: string
  stat: Stat
  rewritten: string
  count: number
}

interface Resolvers {
  before: LinkResolver
  after: LinkResolver
}

const READ_CONCURRENCY = 8

function isNote(path: VaultPath): boolean {
  return path.toLowerCase().endsWith('.md')
}

function byPath(a: { path: VaultPath }, b: { path: VaultPath }): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
}

function refuse(path: VaultPath, detail: string): never {
  throw new VaultFsError('invalid-path', path, { detail })
}

/** Path segments a link target spells out ('a/b' spells 2, '../a' and 'a' spell 1). */
function spelledSegments(target: string): number {
  const named = target.split('/').filter((part) => part !== '' && part !== '.' && part !== '..')
  return Math.max(1, named.length)
}

function lastSegments(path: VaultPath, count: number): string {
  return path.split('/').slice(-count).join('/')
}

function relativeLink(fromDir: VaultPath, path: VaultPath): string {
  const from = fromDir === '' ? [] : fromDir.split('/')
  const to = path.split('/')
  let common = 0
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++
  const rest = to.slice(common).join('/')
  const up = from.length - common
  return up === 0 ? `./${rest}` : `${'../'.repeat(up)}${rest}`
}

function pointsTo(resolved: ResolvedLink | null, path: VaultPath): boolean {
  return resolved !== null && resolved.path === path && !resolved.ambiguous
}

/**
 * The text for a link to `dest` written in the note at `from`, in the style of `written` (which
 * pointed at `previous`): a name stays a name, a path from the root a path from the root, the end
 * of a path an end with as many segments, a relative path relative, '.md' written out only if it
 * was. Falls back to the full path when the style would be ambiguous; null when no text can point
 * to `dest` unambiguously.
 */
function linkTextFor(
  dest: VaultPath,
  written: string,
  previous: VaultPath,
  from: VaultPath,
  after: LinkResolver,
): string | null {
  const display =
    isNote(dest) && !written.toLowerCase().endsWith('.md') ? dest.slice(0, -'.md'.length) : dest
  const spelled = spelledSegments(written)
  const styled =
    written.startsWith('./') || written.startsWith('../')
      ? relativeLink(dirname(from), display)
      : written.startsWith('/')
        ? `/${display}`
        : !written.includes('/')
          ? basename(display)
          : spelled >= previous.split('/').length
            ? display
            : lastSegments(display, spelled)
  return (
    [styled, display].find(
      (candidate) => isLinkTarget(candidate) && pointsTo(after.resolve(candidate, from), dest),
    ) ?? null
  )
}

/**
 * Rewrites, in the body of one note, the links whose file the rename moves or whose resolution
 * the rename would change, so each link points after the rename at the file it pointed at before.
 * A link is left as written when it still points there and the part of the path it spells did not
 * change: moving a file without renaming it keeps its name links.
 */
function planLinks(
  text: string,
  oldPath: VaultPath,
  newPath: VaultPath,
  move: (path: VaultPath) => VaultPath,
  { before, after }: Resolvers,
): { text: string; count: number; unlinkable: boolean } {
  let count = 0
  let unlinkable = false
  const { frontmatterRaw, body } = splitFrontmatter(text)
  const rewritten = rewriteWikiLinks(body, (written) => {
    const was = before.resolve(written, oldPath)
    if (was === null) return null
    const expected = move(was.path)
    const now = after.resolve(written, newPath)
    const stillPoints = now?.path === expected && (was.ambiguous || !now.ambiguous)
    const spelled = spelledSegments(written)
    const respelled = lastSegments(was.path, spelled) !== lastSegments(expected, spelled)
    if (stillPoints && !respelled) return null
    const replacement = linkTextFor(expected, written, was.path, newPath, after)
    if (replacement === null) {
      unlinkable = true
      return null
    }
    if (replacement !== written) count += 1
    return replacement
  })
  return { text: joinFrontmatter(frontmatterRaw, rewritten), count, unlinkable }
}

async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0
  const worker = async () => {
    for (let item = items[next++]; item !== undefined; item = items[next++]) await run(item)
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/** Writes a planned rewrite only over the text it was planned from. */
async function writeRewrite(fs: VaultFS, rewrite: Rewrite): Promise<'written' | RenameSkipReason> {
  let stat = rewrite.stat
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await fs.write(rewrite.path, rewrite.rewritten, { ifUnchanged: stat })
      return 'written'
    } catch (error) {
      if (!(error instanceof VaultFsError)) throw error
      if (error.code === 'exists') return 'changed'
      if (error.code !== 'changed') return 'failed'
    }
    // The stat moved. If the text did not (moving a folder by copying it does that), writing
    // loses nothing; otherwise the note now belongs to whoever changed it.
    let current: { text: string; stat: Stat }
    try {
      current = await fs.readText(rewrite.path)
    } catch (error) {
      if (isVaultFsError(error, 'not-found') || isVaultFsError(error, 'io')) return 'changed'
      if (error instanceof VaultFsError) return 'failed'
      throw error
    }
    if (current.text !== rewrite.text) return 'changed'
    stat = current.stat
  }
  return 'changed'
}

/**
 * Renames or moves a file or folder and rewrites, in every note of the vault, the wikilinks that
 * pointed at what moved (see planLinks), keeping alias, heading and '!'. Links in note bodies
 * only: frontmatter is never rewritten.
 *
 * Steps: (1) read every note and plan its rewrite, writing nothing; (2) rename; (3) write each
 * planned note with `ifUnchanged`, skipping and reporting a note that changed meanwhile. A failure
 * in (1) or (2) leaves the vault untouched.
 */
export async function renameEntry(
  fs: VaultFS,
  from: VaultPath,
  to: VaultPath,
): Promise<RenameResult> {
  const source = normalizePath(from)
  const target = normalizePath(to)
  if (source === '' || target === '') refuse(target, 'the vault root cannot be renamed')
  if (isInMetaDir(source) || isInMetaDir(target)) refuse(target, '.studydom is not renamed')
  if (pathKey(target).startsWith(`${pathKey(source)}/`)) {
    refuse(target, 'a folder cannot move into itself')
  }
  if (basename(target) !== basename(source) && !isLinkableName(basename(target))) {
    refuse(target, 'a wikilink cannot point to a name with # ^ [ ] or |')
  }

  const entries = await fs.list('', { recursive: true })
  const found =
    entries.find((entry) => entry.path === source) ??
    entries.find((entry) => pathKey(entry.path) === pathKey(source))
  if (found === undefined) throw new VaultFsError('not-found', source)
  const origin = found.path
  if (origin === target) return { updatedLinks: [], skipped: [] }
  if (entries.some((entry) => pathKey(entry.path) === pathKey(target) && entry.path !== origin)) {
    throw new VaultFsError('exists', target)
  }

  const move = (path: VaultPath): VaultPath =>
    path === origin
      ? target
      : path.startsWith(`${origin}/`)
        ? target + path.slice(origin.length)
        : path
  const before = entries
    .filter((entry) => entry.kind === 'file' && !isInMetaDir(entry.path))
    .map((entry) => entry.path)
  const resolvers: Resolvers = {
    before: createLinkResolver(before),
    after: createLinkResolver(before.map(move)),
  }

  const rewrites: Rewrite[] = []
  const skipped: RenameResult['skipped'] = []
  await forEachLimited(before.filter(isNote), READ_CONCURRENCY, async (path) => {
    let read: { text: string; stat: Stat }
    try {
      read = await fs.readText(path)
    } catch (error) {
      if (isVaultFsError(error, 'not-found')) return
      if (!isVaultFsError(error, 'io')) throw error
      skipped.push({ path: move(path), reason: 'unreadable' })
      return
    }
    const plan = planLinks(read.text, path, move(path), move, resolvers)
    if (plan.unlinkable) skipped.push({ path: move(path), reason: 'unlinkable' })
    if (plan.count > 0) {
      rewrites.push({ path: move(path), ...read, rewritten: plan.text, count: plan.count })
    }
  })

  await fs.rename(origin, target)

  const updatedLinks: RenameResult['updatedLinks'] = []
  for (const rewrite of rewrites.sort(byPath)) {
    const outcome = await writeRewrite(fs, rewrite)
    if (outcome === 'written') updatedLinks.push({ path: rewrite.path, count: rewrite.count })
    else skipped.push({ path: rewrite.path, reason: outcome })
  }
  return { updatedLinks, skipped: skipped.sort(byPath) }
}

/**
 * Creates an empty folder. The vault has no empty folders, so the folder holds a hidden, empty
 * placeholder file (see FOLDER_PLACEHOLDER): it survives export and import and works the same on
 * every adapter. Throws 'exists' if anything is at `path`.
 */
export async function createFolder(fs: VaultFS, path: VaultPath): Promise<void> {
  const folder = normalizePath(path)
  if (folder === '' || isInMetaDir(folder)) refuse(folder, 'not a place for a folder')
  if ((await fs.stat(folder)) !== null) throw new VaultFsError('exists', folder)
  const placeholder = joinPath(folder, FOLDER_PLACEHOLDER)
  try {
    await fs.write(placeholder, '', { ifUnchanged: null })
  } catch (error) {
    if (isVaultFsError(error, 'exists') && error.path === placeholder) {
      throw new VaultFsError('exists', folder)
    }
    throw error
  }
}

/** Stores `bytes` as 'attachments/<name>', with a usable name made unique. Returns the path. */
export async function addAttachment(
  fs: VaultFS,
  bytes: Uint8Array,
  fileName: string,
): Promise<VaultPath> {
  const name = splitExtension(attachmentFileName(fileName))
  return createWithUniqueName(fs, ATTACHMENTS_DIR, name, async (path) => {
    await fs.write(path, bytes, { ifUnchanged: null })
    return path
  })
}
