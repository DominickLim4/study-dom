import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { extractActivities } from '@/vault/lazy'

/**
 * A place in a note to open it at, as the index knows it: a link by its target and which mention
 * of that target it is (0 for the first, case aside), or a card block by the body line it starts on.
 */
export type RevealTarget =
  { kind: 'link'; target: string; occurrence: number } | { kind: 'card'; line: number }

const keyOf = (target: string) => target.normalize('NFC').toLowerCase()

/**
 * Where the editor shows `target` in `doc` (the document of `body`): the position of the link
 * node, or of the card's code block. The document has no lines, so a link is found by its place
 * among the mentions of the same target and a card by its place among the note's card blocks.
 * Null when the note no longer has it (it changed since the index read it).
 */
export function revealPosition(
  doc: ProseMirrorNode,
  body: string,
  target: RevealTarget,
): number | null {
  let ordinal: number
  let matches: (node: ProseMirrorNode) => boolean
  if (target.kind === 'link') {
    ordinal = target.occurrence
    const key = keyOf(target.target)
    matches = (node) =>
      node.type.name === 'wikiLink' && keyOf(String(node.attrs['target'] ?? '')) === key
  } else {
    const cards = extractActivities(body).filter((block) => block.kind === 'card')
    ordinal = cards.findIndex((block) => block.line === target.line)
    if (ordinal === -1) return null
    matches = (node) => node.type.name === 'codeBlock' && node.attrs['language'] === 'card'
  }
  let count = 0
  let at: number | null = null
  doc.descendants((node, pos) => {
    if (at !== null) return false
    if (!matches(node)) return true
    if (count++ === ordinal) at = pos
    return false
  })
  return at
}
