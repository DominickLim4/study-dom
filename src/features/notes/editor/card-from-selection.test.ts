import { getSchema, type JSONContent } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import { extractActivities } from '@/vault/lazy'
import { parseMarkdown, serializeMarkdown } from '@/features/notes/markdown/codec'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import { openNote, saveNote } from '@/features/notes/markdown/preserve'
import { cardFromSelection, turnIntoCard } from './card-from-selection'

// "Virar cartão": the selected words of one paragraph or list item become the back of a review
// card inserted right after the block; the front is the block's text, as Markdown, with ____ where
// the words were. The card is the existing `card` block, so the index reads it like any other.

const schema = getSchema(noteSchemaExtensions())
const NOW = new Date('2026-12-06T12:00:00Z')

function stateOf(body: string): EditorState {
  return EditorState.create({ schema, doc: schema.nodeFromJSON(parseMarkdown(body)) })
}

/** Where the `occurrence`th `needle` starts and ends in the document's text. */
function rangeOf(
  doc: ProseMirrorNode,
  needle: string,
  occurrence = 0,
): { from: number; to: number } {
  const found: { from: number; to: number }[] = []
  doc.descendants((node, pos) => {
    if (!node.isText) return true
    const text = node.text ?? ''
    let at = text.indexOf(needle)
    while (at !== -1) {
      found.push({ from: pos + at, to: pos + at + needle.length })
      at = text.indexOf(needle, at + 1)
    }
    return false
  })
  const range = found[occurrence]
  if (range === undefined) throw new Error(`no "${needle}" in the document`)
  return range
}

function select(state: EditorState, from: number, to: number): EditorState {
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)))
}

function selectText(body: string, needle: string, occurrence = 0): EditorState {
  const state = stateOf(body)
  const { from, to } = rangeOf(state.doc, needle, occurrence)
  return select(state, from, to)
}

/** The body after "Virar cartão" on `needle`, as the codec writes it. */
function turned(body: string, needle: string): string {
  const state = selectText(body, needle)
  const tr = turnIntoCard(state, NOW)
  if (tr === null) throw new Error('the selection could not become a card')
  return serializeMarkdown(state.apply(tr).doc.toJSON() as JSONContent)
}

function cardsOf(body: string) {
  return extractActivities(body).map((block) => block.activity)
}

describe('cardFromSelection', () => {
  it('puts ____ where the selected words were and keeps them as the back', () => {
    const result = cardFromSelection(selectText('O TCP usa três passos.\n', 'três'))
    expect(result).toMatchObject({ ok: true, front: 'O TCP usa ____ passos.', back: 'três' })
  })

  it('keeps the Markdown of the rest of the block in the front', () => {
    const body = 'O **TCP** usa *três* passos, veja [[Redes]] e `syn`.\n'
    const result = cardFromSelection(selectText(body, 'três'))
    expect(result).toMatchObject({
      ok: true,
      front: 'O **TCP** usa ____ passos, veja [[Redes]] e `syn`.',
      back: '*três*',
    })
  })

  it('keeps the Markdown of the selected words in the back', () => {
    const result = cardFromSelection(selectText('O **TCP** usa três passos.\n', 'TCP'))
    expect(result).toMatchObject({ ok: true, front: 'O ____ usa três passos.', back: '**TCP**' })
  })

  it('leaves the spaces around the selected words in the front', () => {
    const result = cardFromSelection(selectText('O TCP usa três passos.\n', ' três '))
    expect(result).toMatchObject({ ok: true, front: 'O TCP usa ____ passos.', back: 'três' })
  })

  it('works in a list item', () => {
    const result = cardFromSelection(selectText('- primeiro\n- a pilha é LIFO\n', 'LIFO'))
    expect(result).toMatchObject({ ok: true, front: 'a pilha é ____', back: 'LIFO' })
  })

  it('refuses an empty selection', () => {
    const state = stateOf('O TCP usa três passos.\n')
    const at = rangeOf(state.doc, 'três').from
    expect(cardFromSelection(select(state, at, at))).toEqual({ ok: false, reason: 'empty' })
  })

  it('refuses a selection of only spaces', () => {
    expect(cardFromSelection(selectText('O TCP  usa\n', '  '))).toEqual({
      ok: false,
      reason: 'empty',
    })
  })

  it('refuses a selection over two blocks', () => {
    const state = stateOf('Primeiro parágrafo.\n\nSegundo parágrafo.\n')
    const from = rangeOf(state.doc, 'parágrafo', 0).from
    const to = rangeOf(state.doc, 'Segundo').to
    expect(cardFromSelection(select(state, from, to))).toEqual({ ok: false, reason: 'blocks' })
  })

  it('refuses a heading', () => {
    expect(cardFromSelection(selectText('# Redes TCP\n', 'TCP'))).toEqual({
      ok: false,
      reason: 'kind',
    })
  })

  it('refuses the whole text of the block: the front would say nothing', () => {
    expect(cardFromSelection(selectText('Pilha\n', 'Pilha'))).toEqual({
      ok: false,
      reason: 'whole',
    })
  })

  it('refuses a block too long for a card side', () => {
    const long = `${'palavra '.repeat(600)}fim\n`
    expect(cardFromSelection(selectText(long, 'fim'))).toEqual({ ok: false, reason: 'long' })
  })
})

describe('turnIntoCard', () => {
  it('inserts a card block with a new id right after the paragraph, in one step', () => {
    const body = 'Antes.\n\nO TCP usa três passos.\n\nDepois.\n'
    const state = selectText(body, 'três')
    const tr = turnIntoCard(state, NOW)
    expect(tr).not.toBeNull()
    if (tr === null) return
    expect(tr.steps).toHaveLength(1)
    const saved = serializeMarkdown(state.apply(tr).doc.toJSON() as JSONContent)
    expect(saved).toMatch(
      /^Antes\.\n\nO TCP usa três passos\.\n\n```card\nid: c-[0-9A-Z]{26}\nfront: O TCP usa ____ passos\.\nback: três\n```\n\nDepois\.\n$/u,
    )
  })

  it('writes a card the vault reads back with the front and back', () => {
    const saved = turned('O **TCP** usa *três* passos.\n', 'três')
    const cards = cardsOf(saved)
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({
      kind: 'card',
      front: 'O **TCP** usa ____ passos.',
      back: '*três*',
    })
    expect(cards[0]?.id).toMatch(/^c-[0-9A-Z]{26}$/u)
  })

  it('inserts the card after the whole list, where a card block may be', () => {
    const saved = turned('- primeiro\n- a pilha é LIFO\n- terceiro\n\nFim.\n', 'LIFO')
    expect(saved.startsWith('- primeiro\n- a pilha é LIFO\n- terceiro\n\n```card\n')).toBe(true)
    expect(cardsOf(saved)).toMatchObject([{ front: 'a pilha é ____', back: 'LIFO' }])
    expect(extractActivities(saved)[0]?.problems).toEqual([])
  })

  it('inserts the card after a quote holding the paragraph', () => {
    const saved = turned('> Uma fila é FIFO.\n\nFim.\n', 'FIFO')
    expect(saved.startsWith('> Uma fila é FIFO.\n\n```card\n')).toBe(true)
    expect(cardsOf(saved)).toMatchObject([{ front: 'Uma fila é ____.', back: 'FIFO' }])
  })

  it('gives each card its own id', () => {
    const state = selectText('A B C\n', 'B')
    const first = turnIntoCard(state, NOW)
    const second = turnIntoCard(state, new Date(NOW.getTime() + 1))
    if (first === null || second === null) throw new Error('no card')
    const idOf = (tr: typeof first) =>
      cardsOf(serializeMarkdown(state.apply(tr).doc.toJSON() as JSONContent))[0]?.id
    expect(idOf(first)).not.toBe(idOf(second))
  })

  it('does nothing for a selection that cannot become a card', () => {
    expect(turnIntoCard(selectText('# Título\n', 'Título'), NOW)).toBeNull()
  })

  it('survives the codec: Markdown, editor, Markdown, editor gives the same card', () => {
    const saved = turned('Uma *árvore* tem `n - 1` arestas.\n', 'arestas')
    const again = serializeMarkdown(parseMarkdown(saved))
    expect(again).toBe(saved)
    expect(cardsOf(again)).toEqual(cardsOf(saved))
  })

  it('changes only the inserted block when the note is saved over its snapshot', () => {
    // The other blocks are written back as they were in the file, spacing included.
    const body = '# Redes\n\nO TCP usa três passos.\n\n*  item com  espaços\n'
    const opened = openNote(body)
    let state = EditorState.create({ schema, doc: schema.nodeFromJSON(opened.doc) })
    const { from, to } = rangeOf(state.doc, 'três')
    state = select(state, from, to)
    const tr = turnIntoCard(state, NOW)
    if (tr === null) throw new Error('no card')
    const saved = saveNote(state.apply(tr).doc.toJSON() as JSONContent, opened.snapshot)
    expect(saved.startsWith('# Redes\n\nO TCP usa três passos.\n\n```card\n')).toBe(true)
    expect(saved.endsWith('```\n\n*  item com  espaços\n')).toBe(true)
  })
})
