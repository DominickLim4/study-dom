import { isLinkTarget } from './links'
import { scanBody, type WikiLink } from './scan'
import { MAX_TRACK_ITEMS, readTrackItems, type TrackEntry } from './tracks'

/**
 * Roadmaps: a track (a note under tracks/ with `type: track`, `id`, `title`) read as a map of study
 * blocks. Pure text in and out; no YAML library, no platform: page code may import this module.
 *
 * The file is Markdown a person can read and edit by hand, plus one fenced block for what Markdown
 * cannot say:
 *
 * ```markdown
 * ---
 * type: track
 * id: 01JE…
 * title: "Python"
 * ---
 * Do primeiro script a programas organizados.        ← the description: text before the first block
 *
 * ## Fundamentos                                       ← a main block (spine, in this order)
 *
 * Variáveis, tipos e controle de fluxo.               ← its text (short Markdown)
 *
 * - [[Variáveis e tipos]] — ler primeiro               ← a vault item of the block (and a note on it)
 * - [Tutorial oficial](https://docs.python.org/3/)    ← an outside resource of the block
 * - Controle de fluxo                                  ← a topic hanging off the block
 *   Condicionais e laços.                              ← the topic's text (indented under it)
 *   - [[Condicionais]]                                 ← the topic's item
 *   - Laços                                            ← a subtopic
 * - Tipos básicos ^tipos                               ← `^key`: the topic's key, when not the usual one
 *
 * ## Funções
 *
 * ```roadmap
 * version 1
 * node tipos side=left x=-420 y=40                     ← layout: side, position (one line per block)
 * edge tipos -> funcoes dotted                         ← a link beyond the tree (solid or dotted)
 * ```
 * ```
 *
 * - **Blocks.** Every `## ` heading is a main block; the main blocks are the spine, joined top to
 *   bottom by solid lines. List items under a block are its topics, nested items their subtopics,
 *   joined by dotted lines. A list item whose text starts with a wikilink is a vault item of the
 *   block above it (the rest of the line is a note on it); one that starts with `[title](url)` is a
 *   resource. Other lines under a heading (or indented under a topic) are the block's text. Text
 *   before the first heading is the roadmap's description. The rest of the note's syntax (code,
 *   quotes, tables, other headings) is text.
 * - **Keys.** A block's key comes from its title (`Tipos básicos` → `tipos-basicos`, `-2`, `-3` for
 *   repeats, in file order, after keys written out); `^key` at the end of the line fixes another
 *   one. Keys name blocks in the roadmap block and in the log (manual marks), so a key never
 *   changes once written: renaming a block in the app writes its old key out.
 * - **The roadmap block** is the last fenced block whose info is `roadmap` at the top level. Its
 *   lines: `version N`, `node <key> [side=left|right] [x=<int> y=<int>]`,
 *   `edge <from> -> <to> solid|dotted`, `# comment`. Lines it does not know, or that name a block
 *   that does not exist, are kept as written (and reported). A note without the block is an old
 *   track: each list item with a wikilink is a main block, in order (see readRoadmap).
 * - **Writing** (serializeRoadmap) gives the same text for the same roadmap: description, blocks in
 *   order (text, items, resources, then topics), the roadmap block last.
 */

export const ROADMAP_FENCE = 'roadmap'
/** The version of the roadmap block this code reads and writes. */
export const ROADMAP_VERSION = 1
/** Blocks read from one roadmap; a file with more opens read-only. */
export const MAX_ROADMAP_NODES = MAX_TRACK_ITEMS
/** Links beyond the tree that a roadmap holds; further edge lines are kept as text. */
export const MAX_ROADMAP_EDGES = 2000
export const MAX_KEY_LENGTH = 64
/** Positions are whole numbers within ±this. */
export const MAX_POSITION = 1_000_000

export type RoadmapNodeKind = 'main' | 'topic'
export type RoadmapSide = 'left' | 'right'
export type RoadmapEdgeStyle = 'solid' | 'dotted'

/** A vault item of a block: a wikilink, resolved as tracks resolve their items. */
export interface RoadmapLink {
  /** The file name or path, as written in `[[…]]`. */
  target: string
  /** `[[Nota#Seção]]`: the heading. */
  heading?: string
  alias?: string
  /** The rest of the item's line. */
  note?: string
}

/** An outside resource of a block: the app only opens it. */
export interface RoadmapResource {
  title: string
  url: string
  note?: string
}

export interface RoadmapNode {
  /** Stable and unique in the roadmap: letters, digits and '-', at most 64 (see isRoadmapKey). */
  key: string
  title: string
  kind: RoadmapNodeKind
  /** A topic's block above it (a main block or another topic); absent for a main block. */
  parent?: string
  /** Short Markdown; '' for none. */
  body: string
  links: RoadmapLink[]
  resources: RoadmapResource[]
  /** Where the person put it; absent: placed by layoutRoadmap. */
  position?: { x: number; y: number }
  /** For a topic right under a main block: the side of the spine it goes on. */
  side?: RoadmapSide
}

/** A line between two blocks beyond the tree (the tree's own lines come from its shape). */
export interface RoadmapEdge {
  from: string
  to: string
  style: RoadmapEdgeStyle
}

export interface Roadmap {
  /** Markdown before the first block; '' for none. */
  description: string
  /**
   * Main blocks in spine order; a topic's place among its siblings is its order in this list.
   * Read from a file, each main block is followed by its topics, depth first.
   */
  nodes: RoadmapNode[]
  /** Lines beyond the tree, in the order written. */
  edges: RoadmapEdge[]
  /** Lines of the roadmap block this version does not use, kept as written. */
  extraLines: string[]
}

export type RoadmapProblemCode =
  /** The roadmap block says a newer version: the roadmap opens read-only. */
  | 'newer-version'
  /** More blocks than MAX_ROADMAP_NODES: the rest is left out and the roadmap opens read-only. */
  | 'too-many-nodes'
  /** More edges than MAX_ROADMAP_EDGES: the rest is kept as text. */
  | 'too-many-edges'
  /** A line of the roadmap block this version does not know: kept as written. */
  | 'unknown-line'
  /** A known line that cannot be read: kept as written. */
  | 'bad-line'
  /** A line naming a block that does not exist: kept as written. */
  | 'missing-node'
  /** A second `^key` already taken: that block gets its usual key. */
  | 'duplicate-key'
  /** A second line for the same block or edge: kept as written. */
  | 'duplicate-line'
  /** A task box on a block's line: it is not written back. */
  | 'task-box'
  /** The roadmap block was not closed: everything after it is its content. */
  | 'unclosed-block'
  /** A code block above the roadmap block was not closed: the roadmap opens read-only. */
  | 'unclosed-code'

export interface RoadmapProblem {
  code: RoadmapProblemCode
  /** 0-based line in the body. */
  line: number
  message: string
}

/** A vault item of a roadmap as the index keeps it: a track item and the block it is in. */
export interface RoadmapEntry extends TrackEntry {
  node: string
}

export interface RoadmapReading {
  roadmap: Roadmap
  /** 'roadmap': the note has the roadmap block; 'track': an old track, read as a spine. */
  format: 'roadmap' | 'track'
  problems: RoadmapProblem[]
  /**
   * False when writing this reading back would lose what it could not read (a newer version, too
   * many blocks, an unclosed code block): the roadmap is shown but not saved.
   */
  editable: boolean
  /** Every vault item, block by block in order, with its body line. */
  entries: RoadmapEntry[]
}

export interface ReadRoadmapOptions {
  /**
   * The title of an old track's block from its item (the index knows the item's title): only for
   * notes without the roadmap block. Absent or undefined: the alias, else the target's name.
   */
  titleOf?: (link: { target: string; alias?: string }) => string | undefined
}

/** A roadmap given to serializeRoadmap that a file cannot hold. */
export class RoadmapInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RoadmapInputError'
  }
}

// ---- keys ----------------------------------------------------------------------------------------

const KEY = /^[A-Za-z0-9][A-Za-z0-9-]*$/u
const KEY_MARK = /(?:^|[ \t]+)\^([A-Za-z0-9][A-Za-z0-9-]*)$/u
const SLUG_LENGTH = 48

/** A key a block can have. */
export function isRoadmapKey(value: string): boolean {
  return value.length <= MAX_KEY_LENGTH && KEY.test(value)
}

/** The usual key of a title: lowercase ASCII letters and digits joined by '-'; 'bloco' for none. */
export function slugKey(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, SLUG_LENGTH)
    .replace(/-+$/u, '')
  return slug === '' ? 'bloco' : slug
}

/**
 * The key each block gets: its `^key` when it has one (the first block with a key keeps it),
 * otherwise its title's slug, numbered from 2 past any key already used or written out.
 */
function assignKeys(drafts: readonly { title: string; explicit?: string }[]): {
  keys: string[]
  repeated: number[]
} {
  const explicit = new Set<string>()
  const repeated: number[] = []
  const owner = new Map<string, number>()
  drafts.forEach((draft, index) => {
    if (draft.explicit === undefined) return
    if (owner.has(draft.explicit)) repeated.push(index)
    else owner.set(draft.explicit, index)
  })
  for (const key of owner.keys()) explicit.add(key)
  const used = new Set<string>(explicit)
  const keys = drafts.map((draft, index) => {
    if (draft.explicit !== undefined && owner.get(draft.explicit) === index) return draft.explicit
    const base = slugKey(draft.title)
    let key = base
    for (let number = 2; used.has(key); number++) key = `${base}-${String(number)}`
    used.add(key)
    return key
  })
  return { keys, repeated }
}

// ---- text helpers --------------------------------------------------------------------------------

const PUNCTUATION = /[!-/:-@[-`{-~]/u
const ESCAPED = /\\([!-/:-@[-`{-~])/gu
const LIST_ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:([ \t]+)|$)/u
const MAIN_HEADING = /^ {0,3}##(?:[ \t]+(.*?))?[ \t]*$/u
const CLOSING_HASHES = /[ \t]+#+$|^#+$/u
const TASK_BOX = /^\[[ xX]\](?:[ \t]+|$)/u
const RESOURCE =
  /^\[((?:\\.|[^\\[\]])*)\]\((?:<([^<>\n]*)>|([^\s()<>]+(?:\([^\s()<>]*\)[^\s()<>]*)*))\)/u
const BARE_URL = /^[^\s()<>]+(?:\([^\s()<>]*\)[^\s()<>]*)*$/u
const EDGES = /^[\s\-–—:|,;.]+|[\s\-–—:|,;]+$/gu
const BLANK = /^[ \t]*$/u
const DATA_FENCE_LINE = /^(`{3,}|~{3,})[ \t]*roadmap[ \t]*$/iu
const CLOSING_FENCE = /^(`{3,}|~{3,})[ \t]*$/u

function unescapeText(text: string): string {
  return text.replace(ESCAPED, '$1')
}

/** Backslashes that unescapeText would read as escapes are doubled. */
function escapeBackslashes(text: string): string {
  let out = ''
  for (let index = 0; index < text.length; index++) {
    const char = text.charAt(index)
    const next = text.charAt(index + 1)
    out += char === '\\' && next !== '' && PUNCTUATION.test(next) ? '\\\\' : char
  }
  return out
}

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

function columns(prefix: string): number {
  let column = 0
  for (const char of prefix) column = char === '\t' ? column + 4 - (column % 4) : column + 1
  return column
}

function indentOf(line: string): number {
  return columns(/^[ \t]*/u.exec(line)?.[0] ?? '')
}

/** `line` without up to `count` columns of leading space. */
function dedent(line: string, count: number): string {
  let column = 0
  let index = 0
  while (index < line.length && column < count) {
    const char = line.charAt(index)
    if (char === ' ') column++
    else if (char === '\t') column += 4 - (column % 4)
    else break
    index++
  }
  return (column > count ? ' '.repeat(column - count) : '') + line.slice(index)
}

/** The lines joined, without blank lines at either end. */
function trimBlankLines(lines: readonly string[]): string {
  let start = 0
  let end = lines.length
  while (start < end && BLANK.test(lines[start] ?? '')) start++
  while (end > start && BLANK.test(lines[end - 1] ?? '')) end--
  return lines.slice(start, end).join('\n')
}

function targetName(target: string): string {
  const last = target.slice(target.lastIndexOf('/') + 1)
  return last.toLowerCase().endsWith('.md') ? last.slice(0, -3) : last
}

/** Line starts of a text, to turn offsets of a scan into lines. */
class Lines {
  readonly lines: string[]
  private readonly starts: number[] = []

  constructor(text: string) {
    this.lines = text.split('\n')
    let at = 0
    for (const line of this.lines) {
      this.starts.push(at)
      at += line.length + 1
    }
  }

  startOf(line: number): number {
    return this.starts[line] ?? 0
  }

  lineOf(offset: number): number {
    let low = 0
    let high = this.starts.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if ((this.starts[middle] ?? 0) <= offset) low = middle
      else high = middle - 1
    }
    return low
  }
}

/** Each fenced code block of `scan` by its first line: its last line. */
function fencedLines(
  scan: { fences: readonly { start: number; end: number }[] },
  lines: Lines,
  except?: unknown,
): Map<number, number> {
  const fenced = new Map<number, number>()
  for (const fence of scan.fences) {
    if (fence === except) continue
    const open = lines.lineOf(fence.start)
    fenced.set(open, Math.max(open, lines.lineOf(Math.max(fence.end - 1, fence.start))))
  }
  return fenced
}

function isDataInfo(info: string): boolean {
  return (info.split(/\s+/u)[0] ?? '').toLowerCase() === ROADMAP_FENCE
}

function stripKey(content: string): { text: string; explicit?: string } {
  const mark = KEY_MARK.exec(content)
  if (mark === null || !isRoadmapKey(mark[1] ?? '')) return { text: content }
  return { text: content.slice(0, mark.index), explicit: mark[1] ?? '' }
}

/** The title and `^key` of a heading's or an item's text. */
function titleParts(content: string, heading: boolean): { title: string; explicit?: string } {
  const { text, explicit } = stripKey(heading ? content.replace(CLOSING_HASHES, '') : content)
  const parts: { title: string; explicit?: string } = { title: unescapeText(text).trim() }
  if (explicit !== undefined) parts.explicit = explicit
  return parts
}

function noteOf(rest: string): string {
  return rest.replace(EDGES, '').replace(/\s+/gu, ' ').trim()
}

function linkOf(link: WikiLink, note: string): RoadmapLink {
  const out: RoadmapLink = { target: link.target }
  if (link.heading !== undefined && link.heading !== '') out.heading = link.heading
  const alias = link.alias?.trim() ?? ''
  if (alias !== '') out.alias = alias
  if (note !== '') out.note = note
  return out
}

// ---- reading -------------------------------------------------------------------------------------

interface Draft {
  title: string
  explicit?: string
  kind: RoadmapNodeKind
  /** Index of the block above, -1 for a main block. */
  parent: number
  body: string[]
  links: RoadmapLink[]
  resources: RoadmapResource[]
  /** The body line of each link. */
  linkLines: number[]
  line: number
}

interface Frame {
  /** The block that owns what is indented under this item. */
  owner: number
  contentColumn: number
}

interface DataRange {
  /** The opening line. */
  open: number
  /** The closing line, or the last line of the body when it is not closed. */
  last: number
  closed: boolean
}

/** The roadmap block: the last one at the top level, or the last line opening one (see below). */
function findDataBlock(
  scan: ReturnType<typeof scanBody>,
  lines: Lines,
): { range: DataRange; fence: unknown; hidden: boolean } | null {
  // At the top level: its opening line starts the line (a fence inside a list item or a quote
  // is indented or quoted).
  const fence = scan.fences
    .filter(
      (item) => isDataInfo(item.info) && /^[`~]/u.test(lines.lines[lines.lineOf(item.start)] ?? ''),
    )
    .at(-1)
  if (fence !== undefined) {
    const open = lines.lineOf(fence.start)
    const last = fence.closed ? lines.lineOf(fence.contentEnd) : lines.lines.length - 1
    return { range: { open, last, closed: fence.closed }, fence, hidden: false }
  }
  // A code block left open above the roadmap block hides it from the scan: it is found by its
  // line, so that a roadmap is never taken for an old track (and converted) by mistake.
  const open = lines.lines.findLastIndex((line) => DATA_FENCE_LINE.test(line))
  if (open === -1) return null
  const marker = DATA_FENCE_LINE.exec(lines.lines[open] ?? '')?.[1] ?? '```'
  const close = lines.lines.findIndex((line, index) => {
    const closing = CLOSING_FENCE.exec(line)?.[1]
    return (
      index > open &&
      closing?.startsWith(marker.charAt(0)) === true &&
      closing.length >= marker.length
    )
  })
  const last = close === -1 ? lines.lines.length - 1 : close
  return { range: { open, last, closed: close !== -1 }, fence: null, hidden: true }
}

/**
 * Reads a track's body as a roadmap (see the module notes). Never throws and never needs the
 * vault. A note without the roadmap block is an old track: each list item with a wikilink is a
 * main block, in order, keyed by its link as written; every other line goes to the description,
 * level-2 headings as level 3 (they would be blocks once the roadmap is written).
 */
export function readRoadmap(body: string, options: ReadRoadmapOptions = {}): RoadmapReading {
  const text = (body.startsWith('﻿') ? body.slice(1) : body).replace(/\r\n?/gu, '\n')
  const scan = scanBody(text)
  const lines = new Lines(text)
  const data = findDataBlock(scan, lines)
  if (data === null) return readOldTrack(body, options)
  const { range } = data
  const problems: RoadmapProblem[] = []
  let editable = true
  if (data.hidden) {
    editable = false
    problems.push({
      code: 'unclosed-code',
      line: range.open,
      message: 'a code block above the roadmap block is not closed',
    })
  }
  if (!range.closed) {
    problems.push({
      code: 'unclosed-block',
      line: range.open,
      message: 'the roadmap block is not closed',
    })
  }
  const inData = (line: number) => line >= range.open && line <= range.last

  const links = new Map<number, WikiLink>()
  for (const parsed of scan.links) {
    if (!parsed.link.embed && parsed.link.target !== '') links.set(parsed.link.start, parsed.link)
  }
  const fenced = fencedLines(scan, lines, data.fence)

  const drafts: Draft[] = []
  const description: string[] = []
  let main = -1
  let stack: Frame[] = []
  /** Set when a block past MAX_ROADMAP_NODES was met. */
  const cut = { truncated: false }
  let gap = false

  const newDraft = (
    draft: { title: string; explicit?: string },
    kind: RoadmapNodeKind,
    parent: number,
    line: number,
  ) => {
    if (drafts.length >= MAX_ROADMAP_NODES) {
      cut.truncated = true
      return -1
    }
    drafts.push({ ...draft, kind, parent, line, body: [], links: [], resources: [], linkLines: [] })
    return drafts.length - 1
  }
  /** Lines `first`..`last` (a paragraph line, or a whole code block) as text of their owner. */
  const addText = (first: number, last: number) => {
    let owner = main
    let by = 0
    while (
      stack.length > 0 &&
      (stack.at(-1)?.contentColumn ?? 0) > indentOf(lines.lines[first] ?? '')
    )
      stack.pop()
    const top = stack.at(-1)
    if (top !== undefined) {
      owner = top.owner
      by = top.contentColumn
    }
    const draft = drafts[owner]
    if (draft === undefined) return
    if (gap && draft.body.length > 0) draft.body.push('')
    for (let at = first; at <= last; at++) {
      if (!inData(at)) draft.body.push(dedent(lines.lines[at] ?? '', by))
    }
  }

  for (let index = 0; index < lines.lines.length && !cut.truncated; index++) {
    if (inData(index)) continue
    const line = lines.lines[index] ?? ''
    const fenceLast = fenced.get(index)
    if (fenceLast === undefined && BLANK.test(line)) {
      if (main === -1) description.push('')
      gap = true
      continue
    }
    const heading = fenceLast === undefined ? MAIN_HEADING.exec(line) : null
    if (heading !== null) {
      stack = []
      gap = false
      const content = heading[1] ?? ''
      main = newDraft(titleParts(content, true), 'main', -1, index)
      const draft = drafts[main]
      if (draft === undefined) break
      // `## [[Nota]]`: a block named after the item it is about.
      const bare = stripKey(content.replace(CLOSING_HASHES, '')).text.trim()
      const link = links.get(lines.startOf(index) + line.indexOf(bare))
      if (bare !== '' && link?.raw === bare) {
        const alias = link.alias?.trim() ?? ''
        draft.title = alias === '' ? targetName(link.target) : alias
        draft.links.push(linkOf(link, ''))
        draft.linkLines.push(index)
      }
      continue
    }
    if (main === -1) {
      const last = fenceLast ?? index
      for (let at = index; at <= last; at++) {
        if (!inData(at)) description.push(lines.lines[at] ?? '')
      }
      index = last
      continue
    }
    const marker = fenceLast === undefined ? LIST_ITEM.exec(line) : null
    if (marker === null) {
      addText(index, fenceLast ?? index)
      index = fenceLast ?? index
      gap = false
      continue
    }
    const lead = marker[1] ?? ''
    const sign = marker[2] ?? ''
    const spaces = marker[3] ?? ''
    while (stack.length > 0 && (stack.at(-1)?.contentColumn ?? 0) > columns(lead)) stack.pop()
    const owner = stack.at(-1)?.owner ?? main
    const markerEnd = columns(lead + sign)
    const width = columns(lead + sign + spaces) - markerEnd
    const contentColumn = spaces === '' || width > 4 ? markerEnd + 1 : markerEnd + width
    let start = marker[0].length
    const box = TASK_BOX.exec(line.slice(start))
    if (box !== null) {
      start += box[0].length
      problems.push({ code: 'task-box', line: index, message: 'a task box is not written back' })
    }
    const content = line.slice(start).replace(/[ \t]+$/u, '')
    const link = links.get(lines.startOf(index) + start)
    const resource = link === undefined ? RESOURCE.exec(content) : null
    const ownerDraft = drafts[owner]
    gap = false
    if (
      ownerDraft !== undefined &&
      link !== undefined &&
      link.end <= lines.startOf(index) + line.length
    ) {
      ownerDraft.links.push(linkOf(link, noteOf(content.slice(link.raw.length))))
      ownerDraft.linkLines.push(index)
      stack.push({ owner, contentColumn })
    } else if (ownerDraft !== undefined && resource !== null) {
      const item: RoadmapResource = {
        title: unescapeText(resource[1] ?? '').trim(),
        url: resource[2] ?? resource[3] ?? '',
      }
      const note = noteOf(content.slice(resource[0].length))
      if (note !== '') item.note = note
      ownerDraft.resources.push(item)
      stack.push({ owner, contentColumn })
    } else {
      const topic = newDraft(titleParts(content, false), 'topic', owner, index)
      if (topic === -1) break
      stack.push({ owner: topic, contentColumn })
    }
  }

  if (cut.truncated) {
    editable = false
    problems.push({
      code: 'too-many-nodes',
      line: -1,
      message: `more than ${String(MAX_ROADMAP_NODES)} blocks: the rest is left out`,
    })
  }
  const { keys, repeated } = assignKeys(drafts)
  for (const index of repeated) {
    problems.push({
      code: 'duplicate-key',
      line: drafts[index]?.line ?? -1,
      message: `the key "${drafts[index]?.explicit ?? ''}" is taken: this block gets "${keys[index] ?? ''}"`,
    })
  }
  const nodes: RoadmapNode[] = drafts.map((draft, index) => {
    const node: RoadmapNode = {
      key: keys[index] ?? '',
      title: draft.title,
      kind: draft.kind,
      body: trimBlankLines(draft.body),
      links: draft.links,
      resources: draft.resources,
    }
    if (draft.parent !== -1) node.parent = keys[draft.parent] ?? ''
    return node
  })
  const entries: RoadmapEntry[] = []
  drafts.forEach((draft, index) => {
    draft.links.forEach((link, at) => {
      const entry: RoadmapEntry = {
        target: link.target,
        text: link.note ?? '',
        line: draft.linkLines[at] ?? -1,
        node: keys[index] ?? '',
      }
      if (link.heading !== undefined) entry.heading = link.heading
      if (link.alias !== undefined) entry.alias = link.alias
      entries.push(entry)
    })
  })

  const content = range.closed
    ? lines.lines.slice(range.open + 1, range.last)
    : lines.lines.slice(range.open + 1)
  const layout = readDataBlock(content, range.open + 1, nodes, problems)
  if (layout.newer) editable = false
  return {
    roadmap: {
      description: trimBlankLines(description),
      nodes,
      edges: layout.edges,
      extraLines: layout.extraLines,
    },
    format: 'roadmap',
    problems: problems.sort((a, b) => a.line - b.line),
    editable,
    entries: entries.slice(0, MAX_TRACK_ITEMS),
  }
}

/** An old track (no roadmap block): see readRoadmap. */
function readOldTrack(body: string, options: ReadRoadmapOptions): RoadmapReading {
  const items = readTrackItems(body, MAX_ROADMAP_NODES + 1)
  const problems: RoadmapProblem[] = []
  let editable = true
  if (items.length > MAX_ROADMAP_NODES) {
    items.length = MAX_ROADMAP_NODES
    editable = false
    problems.push({
      code: 'too-many-nodes',
      line: -1,
      message: `more than ${String(MAX_ROADMAP_NODES)} items: the rest is left out`,
    })
  }
  const itemLines = new Set(items.map((item) => item.line))
  const text = (body.startsWith('﻿') ? body.slice(1) : body).replace(/\r(?=\n)/gu, '')
  const lines = new Lines(text)
  const coded = new Set<number>()
  for (const [open, last] of fencedLines(scanBody(text), lines)) {
    for (let line = open; line <= last; line++) coded.add(line)
  }
  const description: string[] = []
  lines.lines.forEach((line, index) => {
    if (itemLines.has(index)) return
    if (BLANK.test(line) && BLANK.test(description.at(-1) ?? 'x')) return
    // A level-2 heading here would be read as a block once the roadmap is written.
    description.push(coded.has(index) ? line : line.replace(/^( {0,3})##(?=[ \t]|$)/u, '$1###'))
  })
  const named = items.map((item) => item.alias ?? targetName(item.target))
  // The key comes from the item as written, never from a title the index found: it stays the same
  // however the item resolves, so marks recorded against it keep their block.
  const { keys } = assignKeys(named.map((title) => ({ title })))
  const nodes: RoadmapNode[] = items.map((item, index) => {
    const link: RoadmapLink = { target: item.target }
    if (item.heading !== undefined) link.heading = item.heading
    if (item.alias !== undefined) link.alias = item.alias
    if (item.text !== '') link.note = item.text
    const shown: { target: string; alias?: string } = { target: item.target }
    if (item.alias !== undefined) shown.alias = item.alias
    return {
      key: keys[index] ?? '',
      title: options.titleOf?.(shown) ?? named[index] ?? '',
      kind: 'main',
      body: '',
      links: [link],
      resources: [],
    }
  })
  return {
    roadmap: { description: trimBlankLines(description), nodes, edges: [], extraLines: [] },
    format: 'track',
    problems,
    editable,
    entries: items.map((item, index) => ({ ...item, node: keys[index] ?? '' })),
  }
}

interface DataBlock {
  edges: RoadmapEdge[]
  extraLines: string[]
  newer: boolean
}

const INTEGER = /^-?\d{1,7}$/u

/** The lines of the roadmap block, applied to `nodes`; what cannot be applied is kept as text. */
function readDataBlock(
  content: readonly string[],
  first: number,
  nodes: RoadmapNode[],
  problems: RoadmapProblem[],
): DataBlock {
  const byKey = new Map(nodes.map((node) => [node.key, node]))
  const laidOut = new Set<string>()
  const joined = new Set<string>()
  const block: DataBlock = { edges: [], extraLines: [], newer: false }
  const keep = (line: string, index: number, code: RoadmapProblemCode | null, message = '') => {
    block.extraLines.push(line)
    if (code !== null) problems.push({ code, line: first + index, message })
  }
  content.forEach((raw, index) => {
    const line = raw.replace(/[ \t]+$/u, '')
    const words = line.trim().split(/[ \t]+/u)
    const head = words[0] ?? ''
    if (head === '') return
    if (head.startsWith('#')) keep(line, index, null)
    else if (head === 'version') {
      const version = words.length === 2 && /^\d{1,6}$/u.test(words[1] ?? '') ? Number(words[1]) : 0
      if (version < 1) keep(line, index, 'bad-line', 'not a version')
      else if (version > ROADMAP_VERSION) {
        block.newer = true
        keep(line, index, 'newer-version', `written by a newer version (${String(version)})`)
      }
    } else if (head === 'node') {
      const key = words[1] ?? ''
      const fields = new Map<string, string>()
      let malformed = !isRoadmapKey(key)
      for (const word of words.slice(2)) {
        const at = word.indexOf('=')
        const name = word.slice(0, at)
        if (at <= 0 || fields.has(name) || !['side', 'x', 'y'].includes(name)) malformed = true
        else fields.set(name, word.slice(at + 1))
      }
      const side = fields.get('side')
      const x = fields.get('x')
      const y = fields.get('y')
      if (
        (side !== undefined && side !== 'left' && side !== 'right') ||
        (x === undefined) !== (y === undefined) ||
        (x !== undefined && !INTEGER.test(x)) ||
        (y !== undefined && !INTEGER.test(y))
      ) {
        malformed = true
      }
      const node = byKey.get(key)
      if (malformed) keep(line, index, 'bad-line', 'a node line that cannot be read')
      else if (node === undefined) keep(line, index, 'missing-node', `no block "${key}"`)
      else if (laidOut.has(key)) keep(line, index, 'duplicate-line', `a second line for "${key}"`)
      else {
        laidOut.add(key)
        if (side === 'left' || side === 'right') node.side = side
        if (x !== undefined && y !== undefined) node.position = { x: Number(x), y: Number(y) }
      }
    } else if (head === 'edge') {
      const [from = '', to = '', style = '', ...more] = words
        .slice(1)
        .filter((word) => word !== '->')
      if (
        more.length > 0 ||
        !isRoadmapKey(from) ||
        !isRoadmapKey(to) ||
        from === to ||
        (style !== 'solid' && style !== 'dotted')
      ) {
        keep(line, index, 'bad-line', 'an edge line that cannot be read')
      } else if (!byKey.has(from) || !byKey.has(to)) {
        keep(line, index, 'missing-node', `no block "${byKey.has(from) ? to : from}"`)
      } else if (joined.has(`${from} ${to}`)) {
        keep(line, index, 'duplicate-line', `a second edge from "${from}" to "${to}"`)
      } else if (block.edges.length >= MAX_ROADMAP_EDGES) {
        keep(line, index, 'too-many-edges', `more than ${String(MAX_ROADMAP_EDGES)} edges`)
      } else {
        joined.add(`${from} ${to}`)
        block.edges.push({ from, to, style })
      }
    } else keep(line, index, 'unknown-line', 'a line this version does not know')
  })
  return block
}

// ---- checking ------------------------------------------------------------------------------------

function linkText(link: RoadmapLink): string {
  const heading = link.heading === undefined ? '' : `#${link.heading}`
  const alias = link.alias === undefined ? '' : `|${link.alias}`
  return `[[${link.target}${heading}${alias}]]`
}

/** True when `link` written as a wikilink reads back as itself. */
function writableLink(link: RoadmapLink): boolean {
  if (!isLinkTarget(link.target)) return false
  const raw = linkText(link)
  const read = scanBody(`- ${raw}`).links[0]?.link
  return (
    read?.raw === raw &&
    read.target === link.target &&
    read.heading === link.heading &&
    read.alias === link.alias
  )
}

/**
 * What makes `roadmap` impossible to write as it is, one message each; [] when it can be. Keys
 * valid and unique; main blocks without a parent; each topic under an existing block, down from a
 * main block; links a wikilink can hold; resources with an address on one line; edges between two
 * existing blocks, once each; positions within ±MAX_POSITION; at most MAX_ROADMAP_NODES blocks and
 * MAX_ROADMAP_EDGES edges; extra lines that are lines.
 */
export function checkRoadmap(roadmap: Roadmap): string[] {
  const problems: string[] = []
  if (roadmap.nodes.length > MAX_ROADMAP_NODES) {
    problems.push(`more than ${String(MAX_ROADMAP_NODES)} blocks`)
  }
  if (roadmap.edges.length > MAX_ROADMAP_EDGES) {
    problems.push(`more than ${String(MAX_ROADMAP_EDGES)} edges`)
  }
  const byKey = new Map<string, RoadmapNode>()
  for (const node of roadmap.nodes) {
    if (!isRoadmapKey(node.key)) problems.push(`"${node.key}" is not a key`)
    else if (byKey.has(node.key)) problems.push(`the key "${node.key}" is repeated`)
    else byKey.set(node.key, node)
  }
  for (const node of roadmap.nodes) {
    if (node.kind === 'main' && node.parent !== undefined) {
      problems.push(`the main block "${node.key}" has a parent`)
    }
    if (node.kind === 'topic') {
      const seen = new Set<string>([node.key])
      let at: RoadmapNode = node
      while (at.kind === 'topic') {
        const parent = at.parent === undefined ? undefined : byKey.get(at.parent)
        if (parent === undefined || seen.has(parent.key)) {
          problems.push(`the topic "${node.key}" is not under a main block`)
          break
        }
        seen.add(parent.key)
        at = parent
      }
    }
    for (const link of node.links) {
      if (!writableLink(link)) problems.push(`"${link.target}" cannot be written as a link`)
    }
    for (const resource of node.resources) {
      if (resource.url === '' || /[<>\r\n]/u.test(resource.url)) {
        problems.push(`"${resource.url}" cannot be written as an address`)
      }
    }
    if (node.position !== undefined) {
      const { x, y } = node.position
      if (![x, y].every((value) => Number.isFinite(value) && Math.abs(value) <= MAX_POSITION)) {
        problems.push(`the position of "${node.key}" is out of bounds`)
      }
    }
  }
  const edges = new Set<string>()
  for (const edge of roadmap.edges) {
    if (!byKey.has(edge.from) || !byKey.has(edge.to) || edge.from === edge.to) {
      problems.push(`the edge from "${edge.from}" to "${edge.to}" does not join two blocks`)
    } else if (edges.has(`${edge.from} ${edge.to}`)) {
      problems.push(`the edge from "${edge.from}" to "${edge.to}" is repeated`)
    }
    // Values from outside the type system (a page's state) are checked too.
    const style: string = edge.style
    if (style !== 'solid' && style !== 'dotted') problems.push(`"${style}" is not an edge style`)
    edges.add(`${edge.from} ${edge.to}`)
  }
  for (const line of roadmap.extraLines) {
    if (/[\r\n]/u.test(line) || /^[ \t]*(`{3,}|~{3,})/u.test(line)) {
      problems.push(`"${line}" cannot be a line of the roadmap block`)
    }
  }
  return problems
}

// ---- writing -------------------------------------------------------------------------------------

/** Canonical JSON: the same text for equal values, whatever the order of their keys. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** True when two roadmaps say the same (the order of object keys aside). */
export function sameRoadmap(a: Roadmap, b: Roadmap): boolean {
  return canonical(a) === canonical(b)
}

/** A title as the text of a heading or an item, so that it reads back as itself. */
function titleText(title: string, heading: boolean): string {
  let text = escapeBackslashes(oneLine(title))
  if (/^!?\[/u.test(text)) text = `\\${text}`
  if (KEY_MARK.test(text)) text = text.replace(/\^([A-Za-z0-9-]*)$/u, '\\^$1')
  if (heading && CLOSING_HASHES.test(text)) text = text.replace(/#(#*)$/u, '\\#$1')
  return text
}

/**
 * Lines of a block's text (or of the description, `items` false) that would read as a block or
 * as an item get their marker escaped; a code block left open is closed. `prefix` is what each
 * line is written after.
 */
function textLines(text: string, prefix: string, items: boolean): string[] {
  const lines = new Lines(text)
  const scan = scanBody(text)
  const coded = new Set<number>()
  for (const [open, last] of fencedLines(scan, lines)) {
    for (let line = open; line <= last; line++) coded.add(line)
  }
  const out = lines.lines.map((line, at) => {
    if (coded.has(at)) return line
    if (MAIN_HEADING.test(prefix + line)) return line.replace(/##/u, '\\##')
    const marker = items ? LIST_ITEM.exec(line) : null
    if (marker === null) return line
    const lead = marker[1] ?? ''
    const sign = marker[2] ?? ''
    return `${lead}${sign.slice(0, -1)}\\${sign.slice(-1)}${line.slice(lead.length + sign.length)}`
  })
  const open = scan.fences.find((fence) => !fence.closed)
  if (open !== undefined) {
    const first = text.slice(open.start)
    out.push(/^[ \t>]*([`~]{3,})/u.exec(first)?.[1] ?? '```')
  }
  return out
}

function noteText(note: string | undefined): string {
  const text = oneLine(note ?? '')
  return text === '' ? '' : ` — ${text}`
}

function resourceText(resource: RoadmapResource): string {
  const title = escapeBackslashes(oneLine(resource.title)).replace(/[[\]]/gu, '\\$&')
  const url = BARE_URL.test(resource.url) ? resource.url : `<${resource.url}>`
  return `[${title}](${url})`
}

/**
 * The blocks whose key has to be written out (`^key`): those whose title would give them another
 * key in the written order; again until nothing changes, since a key written out is taken from
 * the blocks that would have had it.
 */
function keysToWrite(order: readonly RoadmapNode[]): Set<string> {
  const marked = new Set<string>()
  for (;;) {
    const { keys } = assignKeys(
      order.map((node) =>
        marked.has(node.key) ? { title: node.title, explicit: node.key } : { title: node.title },
      ),
    )
    const more = order.filter((node, index) => !marked.has(node.key) && keys[index] !== node.key)
    if (more.length === 0) return marked
    for (const node of more) marked.add(node.key)
  }
}

/**
 * The body of a track holding `roadmap` (see the module notes); throws RoadmapInputError when
 * checkRoadmap finds a problem. With `previousBody` (what the file holds, read with the same
 * `options`): when it reads as this very roadmap it is returned as it is, byte for byte, so that
 * saving an unchanged roadmap never rewrites the file, and an old track stays one until edited.
 * Otherwise the text is the same for the same roadmap: description, main blocks in order (each
 * with its text, items, resources, then topics, depth first), the roadmap block last.
 */
export function serializeRoadmap(
  roadmap: Roadmap,
  previousBody?: string,
  options: ReadRoadmapOptions = {},
): string {
  if (previousBody !== undefined) {
    const before = readRoadmap(previousBody, options)
    if (before.editable && sameRoadmap(before.roadmap, roadmap)) return previousBody
  }
  const problems = checkRoadmap(roadmap)
  if (problems.length > 0) throw new RoadmapInputError(problems[0] ?? '')

  const children = new Map<string, RoadmapNode[]>()
  for (const node of roadmap.nodes) {
    if (node.kind !== 'topic' || node.parent === undefined) continue
    const list = children.get(node.parent) ?? []
    list.push(node)
    children.set(node.parent, list)
  }
  const mains = roadmap.nodes.filter((node) => node.kind === 'main')
  const order: RoadmapNode[] = []
  const visit = (node: RoadmapNode) => {
    order.push(node)
    for (const child of children.get(node.key) ?? []) visit(child)
  }
  mains.forEach(visit)
  const marked = keysToWrite(order)
  const label = (node: RoadmapNode, heading: boolean) =>
    [titleText(node.title, heading), marked.has(node.key) ? `^${node.key}` : '']
      .filter((part) => part !== '')
      .join(' ')

  const items = (node: RoadmapNode, depth: number): string[] => {
    const pad = '  '.repeat(depth)
    const out: string[] = []
    for (const link of node.links) out.push(`${pad}- ${linkText(link)}${noteText(link.note)}`)
    for (const resource of node.resources) {
      out.push(`${pad}- ${resourceText(resource)}${noteText(resource.note)}`)
    }
    for (const child of children.get(node.key) ?? []) {
      const text = label(child, false)
      out.push(text === '' ? `${pad}-` : `${pad}- ${text}`)
      if (child.body.trim() !== '') {
        const inner = `${pad}  `
        for (const line of textLines(trimBody(child.body), inner, true)) {
          out.push(BLANK.test(line) ? '' : `${inner}${line}`)
        }
      }
      out.push(...items(child, depth + 1))
    }
    return out
  }

  const parts: string[] = []
  if (roadmap.description.trim() !== '') {
    parts.push(textLines(trimBody(roadmap.description), '', false).join('\n'))
  }
  for (const main of mains) {
    const text = label(main, true)
    const section = [text === '' ? '##' : `## ${text}`]
    if (main.body.trim() !== '') section.push('', ...textLines(trimBody(main.body), '', true))
    const list = items(main, 0)
    if (list.length > 0) section.push('', ...list)
    parts.push(section.join('\n'))
  }
  const data = [`version ${String(ROADMAP_VERSION)}`]
  for (const node of order) {
    const fields: string[] = []
    if (node.side !== undefined) fields.push(`side=${node.side}`)
    if (node.position !== undefined) {
      const { x, y } = node.position
      fields.push(`x=${String(Math.round(x))}`, `y=${String(Math.round(y))}`)
    }
    if (fields.length > 0) data.push(`node ${node.key} ${fields.join(' ')}`)
  }
  for (const edge of roadmap.edges) data.push(`edge ${edge.from} -> ${edge.to} ${edge.style}`)
  data.push(...roadmap.extraLines)
  const fence = '`'.repeat(Math.max(3, ...data.map((line) => longestRun(line) + 1)))
  parts.push([`${fence}${ROADMAP_FENCE}`, ...data, fence].join('\n'))
  return `${parts.join('\n\n')}\n`
}

function trimBody(text: string): string {
  return trimBlankLines(text.replace(/\r\n?/gu, '\n').split('\n'))
}

function longestRun(line: string): number {
  let longest = 0
  for (const run of line.match(/`+/gu) ?? []) longest = Math.max(longest, run.length)
  return longest
}

/** A line to draw: one of the tree's (spine solid, topics dotted) or one of `roadmap.edges`. */
export interface DrawnEdge extends RoadmapEdge {
  /** True for a line of the tree; false for an extra edge. */
  implied: boolean
}

/**
 * The lines of a roadmap to draw: each main block to the next (solid), each block to its topics
 * (dotted), then the extra edges. An extra edge between two blocks the tree already joins (either
 * way) gives that line its style instead of drawing a second one.
 */
export function roadmapEdges(roadmap: Roadmap): DrawnEdge[] {
  const drawn: DrawnEdge[] = []
  const keys = new Set(roadmap.nodes.map((node) => node.key))
  let previous: string | null = null
  for (const node of roadmap.nodes) {
    if (node.kind !== 'main') continue
    if (previous !== null)
      drawn.push({ from: previous, to: node.key, style: 'solid', implied: true })
    previous = node.key
  }
  for (const node of roadmap.nodes) {
    if (node.kind === 'topic' && node.parent !== undefined && keys.has(node.parent)) {
      drawn.push({ from: node.parent, to: node.key, style: 'dotted', implied: true })
    }
  }
  const tree = new Map<string, DrawnEdge>()
  for (const edge of drawn) {
    tree.set(`${edge.from} ${edge.to}`, edge)
    tree.set(`${edge.to} ${edge.from}`, edge)
  }
  for (const edge of roadmap.edges) {
    if (!keys.has(edge.from) || !keys.has(edge.to)) continue
    const same = tree.get(`${edge.from} ${edge.to}`)
    if (same !== undefined) same.style = edge.style
    else drawn.push({ ...edge, implied: false })
  }
  return drawn
}
