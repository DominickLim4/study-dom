import type { VaultPath } from '@/platform/types'
import { isFolderPlaceholder, isInMetaDir } from './names'
import { basename, dirname, pathKey } from './paths'
import { scanBody, type ParsedLink, type WikiLink } from './scan'

export type { WikiLink } from './scan'

/** What a target written into a link may not contain without changing how the link reads. */
const unsafeInTarget = /[[\]|#\\\r\n]/u

/**
 * Wikilinks of a Markdown body, read by the scanner every vault rule shares: fenced code, inline
 * code, HTML comments, Obsidian %% comments and escaped brackets hide them. Indented code blocks
 * and raw HTML blocks are still read for links, as before.
 */
function parseLinks(body: string): ParsedLink[] {
  return scanBody(body).links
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

/**
 * A link's heading (`[[Nota#Seção]]`) as compared with a note's or a course's headings: spaces
 * squeezed, case ignored.
 */
export function headingKey(heading: string): string {
  return heading.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('pt-BR')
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
