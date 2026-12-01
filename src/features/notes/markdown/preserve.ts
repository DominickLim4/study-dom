import type { JSONContent } from '@tiptap/core'
import {
  lexTopLevel,
  parseMarkdown,
  prepareSiblings,
  serializeBlocks,
  serializeMarkdown,
  withoutFrontmatterLookalike,
} from './codec'
import { isEmptyParagraph, separator } from './render'
import { noteSchema, semanticKey, withoutEmptyParagraphs } from './semantic'

/**
 * Saving a note without rewriting what the user did not touch.
 *
 * `serializeMarkdown` writes the whole document in the codec's own style, so the first edit of a
 * hand-written note would also restyle every other block (list markers, emphasis, tables...).
 * Instead, the text of each top-level block is remembered when the note is opened; on save,
 * blocks whose content is unchanged are written back from that text, with their original
 * spacing, and only changed or new blocks are serialized. The result is accepted only if it reads
 * back as the same document as the fully serialized form; otherwise the fully serialized form is
 * written, which is always correct.
 */

interface SourceBlock {
  /** The block's source text, without its trailing line breaks. */
  readonly text: string
  /** Source text between this block and the next (blank lines, link definitions' spacing...). */
  readonly after: string
  /** Comparison keys of the top-level nodes this block produced (one, or several for a list). */
  readonly keys: readonly string[]
}

export interface NoteSnapshot {
  readonly body: string
  /** Text before the first block (leading blank lines). */
  readonly leading: string
  /** Null when the body could not be mapped block by block; saving then serializes it all. */
  readonly blocks: readonly SourceBlock[] | null
}

export interface OpenedNote {
  doc: JSONContent
  snapshot: NoteSnapshot
}

/** Parses a body for the editor and remembers its block texts for later saves. */
export function openNote(body: string): OpenedNote {
  const doc = parseMarkdown(body)
  return { doc, snapshot: snapshotOf(body, doc) }
}

/**
 * Writes an edited document back to Markdown, keeping the original text of every block that is
 * unchanged since `openNote`.
 */
export function saveNote(doc: JSONContent, snapshot: NoteSnapshot): string {
  return saveWithReport(doc, snapshot).markdown
}

export interface SaveReport {
  markdown: string
  /** 'preserved' when untouched blocks kept their text; 'serialized' when everything was written. */
  mode: 'preserved' | 'serialized'
  /** Number of top-level blocks written from their original text. */
  keptBlocks: number
}

export function saveWithReport(doc: JSONContent, snapshot: NoteSnapshot): SaveReport {
  // Serializing the whole document is only needed when the blocks cannot be kept.
  const fallback = (): SaveReport => ({
    markdown: serializeMarkdown(doc),
    mode: 'serialized',
    keptBlocks: 0,
  })
  const blocks = snapshot.blocks
  if (!blocks) return fallback()
  let nodes: JSONContent[]
  let keys: string[]
  try {
    nodes = prepareSiblings(topLevel(withoutEmptyParagraphs(doc)))
    keys = nodes.map(nodeKey)
  } catch {
    return fallback()
  }

  const owner = intactBlocks(blocks, keys)
  let out = ''
  let keptBlocks = 0
  let previous: { node: JSONContent; block: number | null } | null = null
  for (let index = 0; index < nodes.length;) {
    const node = nodes[index]
    if (!node) break
    const block = owner[index] ?? null
    const source = block === null ? null : (blocks[block] ?? null)
    let text: string
    let last: JSONContent
    let width: number
    if (block !== null && source) {
      text = source.text
      width = source.keys.length
      last = nodes[index + width - 1] ?? node
      keptBlocks++
    } else {
      text = withoutFrontmatterLookalike(serializeBlocks([node], doc)).replace(/\n+$/, '')
      width = 1
      last = node
    }
    if (previous === null) {
      out += block === 0 ? snapshot.leading : ''
    } else if (previous.block !== null && block === previous.block + 1) {
      out += blocks[previous.block]?.after ?? '\n\n'
    } else {
      out += gapBetween(previous, node, block, blocks)
    }
    out += text
    previous = { node: last, block }
    index += width
  }
  const joined = out.replace(/\n*$/, '')
  const markdown = withoutFrontmatterLookalike(joined === '' ? '' : `${joined}\n`)

  // Accept the result only if it reads back as the edited document.
  if (semanticKey(parseMarkdown(markdown)) !== semanticKey(doc)) return fallback()
  return { markdown, mode: 'preserved', keptBlocks }
}

/**
 * Spacing between two blocks that were not neighbours in the file: the blank lines that followed
 * the previous kept block, or preceded the next kept block, so the user's spacing survives an
 * insertion or a deletion. Anything that is not plain blank lines gets the standard separator.
 */
function gapBetween(
  previous: { node: JSONContent; block: number | null },
  node: JSONContent,
  block: number | null,
  blocks: readonly SourceBlock[],
): string {
  const standard = separator(previous.node, node, false)
  if (standard !== '\n\n') return standard
  const candidate =
    previous.block !== null
      ? blocks[previous.block]?.after
      : block !== null && block > 0
        ? blocks[block - 1]?.after
        : undefined
  return candidate !== undefined && /^\n(?:[ \t]*\n)+$/.test(candidate) ? candidate : standard
}

// ---------------------------------------------------------------------------------------------

function snapshotOf(body: string, doc: JSONContent): NoteSnapshot {
  const unmapped: NoteSnapshot = { body, leading: '', blocks: null }
  if (body.includes('\r')) return unmapped // saved as LF anyway; the whole file changes
  const tokens = lexTopLevel(body)
  if (tokens.map((token) => token.raw).join('') !== body) return unmapped

  const nodes = topLevel(doc)
  const definitions = tokens
    .filter((token) => token.kind === 'definition')
    .map((token) => token.raw)
  const blocks: SourceBlock[] = []
  let leading = ''
  let pendingAfter = ''
  let cursor = 0
  for (const token of tokens) {
    if (token.type === 'space') {
      if (blocks.length === 0) leading += token.raw
      else pendingAfter += token.raw
      continue
    }
    const produced = isolatedNodes(token.raw, definitions)
    const mapped = nodes.slice(cursor, cursor + produced.length)
    if (mapped.length !== produced.length) return unmapped
    const mappedKeys = mapped.map(nodeKey)
    if (produced.map(nodeKey).some((key, i) => key !== mappedKeys[i])) return unmapped
    appendToLast(blocks, pendingAfter)
    pendingAfter = ''
    const text = token.raw.replace(/\n+$/, '')
    blocks.push({ text, after: token.raw.slice(text.length), keys: mappedKeys })
    cursor += produced.length
  }
  if (cursor !== nodes.length) return unmapped
  appendToLast(blocks, pendingAfter)
  return { body, leading, blocks }
}

function appendToLast(blocks: SourceBlock[], after: string): void {
  const last = blocks[blocks.length - 1]
  if (last) blocks[blocks.length - 1] = { ...last, after: last.after + after }
}

/** The nodes one block produces on its own; link definitions are supplied for references. */
function isolatedNodes(raw: string, definitions: string[]): JSONContent[] {
  const needsDefinitions = definitions.length > 0 && raw.includes('[') && !definitions.includes(raw)
  const source = needsDefinitions ? `${raw.replace(/\n*$/, '')}\n\n${definitions.join('')}` : raw
  const nodes = topLevel(parseMarkdown(source))
  return needsDefinitions ? nodes.slice(0, nodes.length - definitions.length) : nodes
}

function topLevel(doc: JSONContent): JSONContent[] {
  const content = doc.content ?? []
  const [only] = content
  return content.length === 1 && only && isEmptyParagraph(only) ? [] : content
}

/**
 * For each node of the edited document, the index of the original block it reproduces unchanged,
 * or null. A block counts only when all its nodes are found, consecutively and in order.
 */
function intactBlocks(blocks: readonly SourceBlock[], keys: string[]): (number | null)[] {
  const original = blocks.flatMap((block, index) =>
    block.keys.map((key) => ({ key, block: index })),
  )
  const pairs = longestCommonSubsequence(
    original.map((entry) => entry.key),
    keys,
  )
  const matchedAt = new Map<number, number>() // original position -> new position
  for (const [from, to] of pairs) matchedAt.set(from, to)
  const owner: (number | null)[] = new Array<number | null>(keys.length).fill(null)
  let position = 0
  blocks.forEach((block, blockIndex) => {
    const start = matchedAt.get(position)
    const width = block.keys.length
    let intact = start !== undefined
    for (let i = 0; intact && i < width; i++) {
      if (matchedAt.get(position + i) !== (start ?? 0) + i) intact = false
    }
    if (intact && start !== undefined) {
      for (let i = 0; i < width; i++) owner[start + i] = blockIndex
    }
    position += width
  })
  return owner
}

function longestCommonSubsequence(a: string[], b: string[]): [number, number][] {
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  )
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = table[i]
      if (!row) continue
      row[j] =
        a[i] === b[j]
          ? (table[i + 1]?.[j + 1] ?? 0) + 1
          : Math.max(table[i + 1]?.[j] ?? 0, row[j + 1] ?? 0)
    }
  }
  const pairs: [number, number][] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pairs.push([i, j])
      i++
      j++
    } else if ((table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)) {
      i++
    } else {
      j++
    }
  }
  return pairs
}

/**
 * Comparison key of a top-level node, as the editor schema normalizes it (default attributes
 * filled in), without the per-document link serial numbers and without the spacing a comment
 * block had next to its neighbours (a block parsed alone has no neighbours).
 */
function nodeKey(node: JSONContent): string {
  return JSON.stringify(withoutSerials(noteSchema().nodeFromJSON(node).toJSON() as JSONContent))
}

function withoutSerials(node: JSONContent): JSONContent {
  const attrs = node.attrs && 'joinedBefore' in node.attrs ? { ...node.attrs } : node.attrs
  if (attrs && attrs !== node.attrs) {
    delete attrs['joinedBefore']
    delete attrs['joinedAfter']
  }
  const marks = node.marks?.map((mark) => {
    if (!mark.attrs || !('serial' in mark.attrs)) return mark
    const attrs = { ...mark.attrs }
    delete attrs['serial']
    return { ...mark, attrs }
  })
  return {
    ...node,
    ...(attrs ? { attrs } : {}),
    ...(marks ? { marks } : {}),
    ...(node.content ? { content: node.content.map(withoutSerials) } : {}),
  }
}
