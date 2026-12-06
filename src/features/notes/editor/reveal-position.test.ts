import { getSchema } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '@/features/notes/markdown/codec'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import { revealPosition } from './reveal-position'

// Opening a note "at the line" of a finding of the vault's health: the editor's document has no
// lines, so a link is found by its place among the mentions of the same target, and a card block
// by its place among the note's card blocks.

const schema = getSchema(noteSchemaExtensions())

function docOf(body: string): ProseMirrorNode {
  return schema.nodeFromJSON(parseMarkdown(body))
}

/** The node at `position`, or the one that starts right after it. */
function nodeAt(doc: ProseMirrorNode, position: number | null): ProseMirrorNode | null {
  if (position === null) return null
  return doc.nodeAt(position)
}

describe('revealPosition: a link', () => {
  const body = 'Ver [[Grafos]] e [[Nada]].\n\nDe novo [[nada|outro nome]] e ![[mapa.png]].\n'

  it('finds the first mention of a target', () => {
    const doc = docOf(body)
    const node = nodeAt(
      doc,
      revealPosition(doc, body, { kind: 'link', target: 'Nada', occurrence: 0 }),
    )
    expect(node?.type.name).toBe('wikiLink')
    expect(node?.attrs['target']).toBe('Nada')
  })

  it('finds a later mention of the same target, case aside', () => {
    const doc = docOf(body)
    const node = nodeAt(
      doc,
      revealPosition(doc, body, { kind: 'link', target: 'Nada', occurrence: 1 }),
    )
    expect(node?.attrs['target']).toBe('nada')
    expect(node?.attrs['alias']).toBe('outro nome')
  })

  it('finds an embed', () => {
    const doc = docOf(body)
    const node = nodeAt(
      doc,
      revealPosition(doc, body, { kind: 'link', target: 'mapa.png', occurrence: 0 }),
    )
    expect(node?.attrs['embed']).toBe(true)
  })

  it('is null when the note no longer has that mention', () => {
    const doc = docOf(body)
    expect(revealPosition(doc, body, { kind: 'link', target: 'Nada', occurrence: 2 })).toBeNull()
    expect(revealPosition(doc, body, { kind: 'link', target: 'Sumida', occurrence: 0 })).toBeNull()
  })
})

describe('revealPosition: a card block', () => {
  const body = [
    'Texto.',
    '',
    '```card',
    'id: c1',
    'front: F',
    'back: V',
    '```',
    '',
    '```py',
    'print(1)',
    '```',
    '',
    '```card',
    'id: c2',
    'front: só a frente',
    '```',
    '',
  ].join('\n')

  it('finds the card block that starts on a line of the body', () => {
    const doc = docOf(body)
    const first = nodeAt(doc, revealPosition(doc, body, { kind: 'card', line: 2 }))
    expect(first?.type.name).toBe('codeBlock')
    expect(first?.textContent).toContain('id: c1')
    const second = nodeAt(doc, revealPosition(doc, body, { kind: 'card', line: 12 }))
    expect(second?.textContent).toContain('id: c2')
  })

  it('is null for a line where no card block starts', () => {
    const doc = docOf(body)
    expect(revealPosition(doc, body, { kind: 'card', line: 8 })).toBeNull()
    expect(revealPosition(doc, body, { kind: 'card', line: 40 })).toBeNull()
  })
})
