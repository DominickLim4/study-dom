import type { JSONContent } from '@tiptap/core'
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ACTIVITY_LIMITS, activityYaml } from '@/vault'
import { serializeMarkdown } from '@/features/notes/markdown/codec'

// "Virar cartão" (turn into a card): the words selected in one paragraph (a list item's, a quote's)
// become the back of a review card, and the paragraph's text with ____ in their place its front.
// The card is the `card` block every note can hold, inserted after the top-level block holding the
// paragraph: an activity block inside a list or a quote is not read as one (activities.ts).

/** What stands in the front for the words that went to the back. */
export const CARD_BLANK = '____'

/**
 * Why the selection cannot become a card: `empty`, nothing (or only spaces) selected; `blocks`, it
 * spans more than one block; `kind`, it is not in a paragraph (a title, code); `whole`, it holds
 * all the paragraph's text, so the front would say nothing; `long`, a side would pass the length
 * a card side may have.
 */
export type CardRefusal = 'empty' | 'blocks' | 'kind' | 'whole' | 'long'

export type CardFromSelection =
  | {
      ok: true
      front: string
      back: string
      /** Where the card goes: right after the top-level block holding the paragraph. */
      at: number
      /** The selected words, without the spaces around them. */
      from: number
      to: number
    }
  | { ok: false; reason: CardRefusal }

// Stands in for the blank while the paragraph is written as Markdown: a private-use character
// the codec writes as itself, swapped for the blank afterwards so the front holds ____ literally.
const MARKER = '\uE000'

function refuse(reason: CardRefusal): CardFromSelection {
  return { ok: false, reason }
}

/** The inline content of `paragraph` as one line of Markdown, as the codec writes it. */
function inlineMarkdown(paragraph: ProseMirrorNode): string {
  const json = paragraph.toJSON() as JSONContent
  return serializeMarkdown({ type: 'doc', content: [json] }).replace(/\n+$/u, '')
}

function isBlank(text: string): boolean {
  return text.trim() === ''
}

/** Whether `state`'s selection can become a card, and the card it would be. */
export function cardFromSelection(state: EditorState): CardFromSelection {
  const { selection, doc } = state
  if (selection.empty) return refuse('empty')
  const { $from, $to } = selection
  if (!$from.sameParent($to)) return refuse('blocks')
  const block = $from.parent
  if (block.type.name !== 'paragraph') return refuse('kind')

  // The spaces at the edges of the selection stay in the front.
  const charAt = (pos: number) => doc.textBetween(pos, pos + 1, '\n', MARKER)
  let from = $from.pos
  let to = $to.pos
  while (from < to && isBlank(charAt(from))) from++
  while (to > from && isBlank(charAt(to - 1))) to--
  if (from === to) return refuse('empty')

  const start = $from.start()
  const before = block.content.cut(0, from - start)
  const after = block.content.cut(to - start)
  const textOf = (content: Fragment) =>
    block.type.create(block.attrs, content).textBetween(0, content.size, '\n', MARKER)
  if (isBlank(textOf(before)) && isBlank(textOf(after))) return refuse('whole')

  const blank = state.schema.text(MARKER)
  const front = inlineMarkdown(
    block.type.create(block.attrs, before.append(Fragment.from(blank)).append(after)),
  ).replace(MARKER, CARD_BLANK)
  const back = inlineMarkdown(
    block.type.create(block.attrs, block.content.cut(from - start, to - start)),
  )
  const max = ACTIVITY_LIMITS.maxTextLength
  if (front.length > max || back.length > max) return refuse('long')
  return { ok: true, front, back, at: $from.after(1), from, to }
}

/**
 * The transaction that turns the selection into a card: one step inserting the card block (a new
 * id) after the block, with the cursor left at the end of the selected words, so one undo takes
 * it all back. Null when the selection cannot become a card.
 */
export function turnIntoCard(state: EditorState, now: Date = new Date()): Transaction | null {
  const card = cardFromSelection(state)
  if (!card.ok) return null
  const codeBlock = state.schema.nodes['codeBlock']
  if (codeBlock === undefined) return null
  let source: string
  try {
    source = activityYaml({ kind: 'card', front: card.front, back: card.back }, { now })
  } catch {
    return null
  }
  const node = codeBlock.create({ language: 'card' }, state.schema.text(source.replace(/\n$/u, '')))
  const tr = state.tr.insert(card.at, node)
  tr.setSelection(TextSelection.create(tr.doc, card.to))
  return tr
}
