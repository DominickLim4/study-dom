import type { VaultPath } from '@/platform/types'
import { isFolderPlaceholder, isInMetaDir } from './names'
import { basename, dirname, pathKey } from './paths'

export interface WikiLink {
  /** The link as written, '!' of an embed included: `body.slice(start, end) === raw`. */
  raw: string
  /** File name or path, spaces around it trimmed; '' for a link to a heading of the same note. */
  target: string
  heading?: string
  alias?: string
  embed: boolean
  start: number
  end: number
}

interface ParsedLink {
  link: WikiLink
  /** Where the trimmed target text sits in the body: the only span a rename rewrites. */
  targetStart: number
  targetEnd: number
}

interface Range {
  start: number
  end: number
}

// A fence may sit in a quote or a list item, indented or opened on the item's own line. Being
// generous here only means links in odd code-looking lines are left alone.
const fenceOpening = /^(?:[ \t]*>)*[ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,})(.*)$/u
const fenceClosing = /^(?:[ \t]*>)*[ \t]*(`{3,}|~{3,})[ \t]*$/u
const blankLine = /^[ \t]*\r?$/u
const asciiPunctuation = /^[!-/:-@[-`{-~]$/u
/** What a target written into a link may not contain without changing how the link reads. */
const unsafeInTarget = /[[\]|#\\\r\n]/u

/** Calls `visit` with the start, end (line break excluded) and next-line index of each line. */
function forEachLine(
  text: string,
  visit: (start: number, end: number, next: number) => void,
): void {
  let start = 0
  for (;;) {
    const newline = text.indexOf('\n', start)
    if (newline === -1) {
      visit(start, text.length, text.length)
      return
    }
    visit(start, newline, newline + 1)
    start = newline + 1
  }
}

/** Fenced code blocks, from the opening line to the end of the closing one (or of the text). */
export function fencedBlocks(body: string): Range[] {
  const blocks: Range[] = []
  let open: { marker: string; length: number; start: number } | null = null
  forEachLine(body, (start, end, next) => {
    const line = body.slice(start, end).replace(/\r$/u, '')
    if (open === null) {
      const [, fence = '', info = ''] = fenceOpening.exec(line) ?? []
      if (fence !== '' && !(fence.startsWith('`') && info.includes('`'))) {
        open = { marker: fence.charAt(0), length: fence.length, start }
      }
      return
    }
    const [, fence = ''] = fenceClosing.exec(line) ?? []
    if (fence.startsWith(open.marker) && fence.length >= open.length) {
      blocks.push({ start: open.start, end: next })
      open = null
    }
  })
  // The callback assigns `open`; without the cast TypeScript keeps it narrowed to null here.
  const unclosed = open as { start: number } | null
  if (unclosed !== null) blocks.push({ start: unclosed.start, end: body.length })
  return blocks
}

/** Starts of blank lines and of fences: an inline code span never reaches past one. */
function spanLimits(body: string, fences: Range[]): number[] {
  const limits = fences.map((fence) => fence.start)
  forEachLine(body, (start, end) => {
    if (blankLine.test(body.slice(start, end))) limits.push(start)
  })
  return limits.sort((a, b) => a - b)
}

function runLength(text: string, start: number, char: string): number {
  let end = start
  while (text[end] === char) end++
  return end - start
}

/** End of the backtick run of exactly `length` that closes a code span, or -1. */
function closingRun(body: string, from: number, length: number, limit: number): number {
  let index = from
  while (index < limit) {
    if (body[index] !== '`') {
      index++
      continue
    }
    const run = runLength(body, index, '`')
    if (run === length) return index + run
    index += run
  }
  return -1
}

/** The link whose '[[' is at `open`, or null if none starts there. */
function linkAt(body: string, open: number, embed: boolean): ParsedLink | null {
  const contentStart = open + 2
  let close = contentStart
  for (;;) {
    if (close >= body.length) return null
    const char = body[close]
    if (char === '\n' || char === '\r') return null
    if (body.startsWith(']]', close)) break
    // A later opening starts the real link; the scan reaches it next.
    if (body.startsWith('[[', close)) return null
    close++
  }

  const content = body.slice(contentStart, close)
  const pipe = content.indexOf('|')
  // Inside a table the pipe is written escaped: '[[Nota\|apelido]]'. A name cannot hold '\'.
  const targetPartEnd =
    pipe === -1 ? content.length : pipe > 0 && content[pipe - 1] === '\\' ? pipe - 1 : pipe
  const targetPart = content.slice(0, targetPartEnd)
  const hash = targetPart.indexOf('#')
  const rawTarget = hash === -1 ? targetPart : targetPart.slice(0, hash)
  const target = rawTarget.trim()
  const heading = hash === -1 ? undefined : targetPart.slice(hash + 1).trim()
  if (target === '' && (heading === undefined || heading === '')) return null

  const start = embed ? open - 1 : open
  const end = close + 2
  const link: WikiLink = { raw: body.slice(start, end), target, embed, start, end }
  if (heading !== undefined) link.heading = heading
  if (pipe !== -1) link.alias = content.slice(pipe + 1)
  const targetStart = contentStart + rawTarget.length - rawTarget.trimStart().length
  return { link, targetStart, targetEnd: targetStart + target.length }
}

/**
 * Wikilinks of a Markdown body, skipping fenced code, inline code, HTML comments and escaped
 * brackets. Indented code blocks are not recognized: telling them from the content of nested list
 * items needs a full Markdown parser, and lists are far more common in notes.
 */
function parseLinks(body: string): ParsedLink[] {
  const fences = fencedBlocks(body)
  const limits = spanLimits(body, fences)
  const links: ParsedLink[] = []
  let fence = 0
  let limit = 0
  let escapeEnd = -1
  let index = 0
  while (index < body.length) {
    while (fence < fences.length && (fences[fence]?.end ?? 0) <= index) fence++
    const block = fences[fence]
    if (block !== undefined && block.start <= index) {
      index = block.end
      continue
    }
    const char = body[index]
    if (char === '\\') {
      index += asciiPunctuation.test(body[index + 1] ?? '') ? 2 : 1
      escapeEnd = index
    } else if (body.startsWith('<!--', index)) {
      const close = body.indexOf('-->', index + 2)
      index = close === -1 ? body.length : close + 3
    } else if (char === '`') {
      const run = runLength(body, index, '`')
      while (limit < limits.length && (limits[limit] ?? 0) <= index) limit++
      const close = closingRun(body, index + run, run, limits[limit] ?? body.length)
      index = close === -1 ? index + run : close
    } else if (body.startsWith('[[[', index)) {
      index++
    } else if (body.startsWith('[[', index)) {
      const embed = index > 0 && body[index - 1] === '!' && escapeEnd !== index
      const parsed = linkAt(body, index, embed)
      if (parsed !== null) links.push(parsed)
      index = parsed === null ? index + 2 : parsed.link.end
    } else {
      index++
    }
  }
  return links
}

export function extractWikiLinks(body: string): WikiLink[] {
  return parseLinks(body).map((parsed) => parsed.link)
}

/**
 * Rewrites link targets: `rename` returns the new target text, or null to keep the link. Only the
 * target text changes; every other byte of the body, heading, alias and '!' included, stays.
 */
export function rewriteWikiLinks(
  body: string,
  rename: (target: string, link: WikiLink) => string | null,
): string {
  let out = ''
  let copied = 0
  for (const { link, targetStart, targetEnd } of parseLinks(body)) {
    const next = rename(link.target, link)
    if (next === null || next === link.target) continue
    if (!isLinkTarget(next)) throw new Error(`"${next}" cannot be written as a wikilink target`)
    out += body.slice(copied, targetStart) + next
    copied = targetEnd
  }
  return out + body.slice(copied)
}

/** Whether `text` can be written as the target of a wikilink and read back as the same target. */
export function isLinkTarget(text: string): boolean {
  return text.trim() === text && text !== '' && !unsafeInTarget.test(text)
}

export interface ResolvedLink {
  path: VaultPath
  /** More than one file matches; `path` is the shallowest of them, then the first by path. */
  ambiguous: boolean
}

export interface LinkResolver {
  /** The file a link target written in the note at `from` points to, or null. */
  resolve(target: string, from: VaultPath): ResolvedLink | null
}

function closestFirst(a: VaultPath, b: VaultPath): number {
  const depth = a.split('/').length - b.split('/').length
  return depth !== 0 ? depth : a < b ? -1 : a > b ? 1 : 0
}

function joinRelative(dir: VaultPath, relative: string): string | null {
  const segments = dir === '' ? [] : dir.split('/')
  for (const segment of relative.split('/')) {
    if (segment === '.') continue
    if (segment === '..') {
      if (segments.pop() === undefined) return null
    } else {
      segments.push(segment)
    }
  }
  return segments.join('/')
}

/**
 * Link resolution, as Obsidian does it. A target without '/' is a file name: the note with that
 * name ('.md' implied) or else the file with exactly that name, ignoring case and Unicode form.
 * A target with '/' is a path: relative to the note when it starts with './' or '../'; otherwise
 * from the vault root, or else the end of a longer path. Several matches make the link ambiguous.
 * Files in `.studydom/` and folder placeholders are never targets.
 */
export function createLinkResolver(files: Iterable<VaultPath>): LinkResolver {
  const byPath = new Map<string, VaultPath>()
  const byName = new Map<string, VaultPath[]>()
  for (const path of files) {
    if (isInMetaDir(path) || isFolderPlaceholder(path)) continue
    byPath.set(pathKey(path), path)
    const name = pathKey(basename(path))
    const sameName = byName.get(name)
    if (sameName === undefined) byName.set(name, [path])
    else sameName.push(path)
  }
  for (const paths of byName.values()) paths.sort(closestFirst)

  const found = (paths: VaultPath[] | undefined): ResolvedLink | null => {
    const [first] = paths ?? []
    return first === undefined ? null : { path: first, ambiguous: (paths?.length ?? 0) > 1 }
  }
  const exact = (path: string): ResolvedLink | null => {
    const match = byPath.get(pathKey(`${path}.md`)) ?? byPath.get(pathKey(path))
    return match === undefined ? null : { path: match, ambiguous: false }
  }
  const ending = (path: string): ResolvedLink | null => {
    for (const candidate of [`${path}.md`, path]) {
      const suffix = `/${pathKey(candidate)}`
      const matches = byName
        .get(pathKey(basename(candidate)))
        ?.filter((file) => pathKey(file).endsWith(suffix))
      if (matches !== undefined && matches.length > 0) return found(matches)
    }
    return null
  }

  return {
    resolve(target, from) {
      const text = target.trim()
      if (text === '') return null
      if (!text.includes('/')) {
        return found(byName.get(pathKey(`${text}.md`)) ?? byName.get(pathKey(text)))
      }
      if (text.startsWith('./') || text.startsWith('../')) {
        const path = joinRelative(dirname(from), text)
        return path === null ? null : exact(path)
      }
      const path = text.startsWith('/') ? text.slice(1) : text
      return exact(path) ?? ending(path)
    },
  }
}
