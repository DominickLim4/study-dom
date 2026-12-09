import { getSchema } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '@/features/notes/markdown/codec'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import { offsetOf, positionOf, rangesOf, textMap } from './annotations'

// The text as read: what a lesson's marks count their offsets in. Blocks go one per line; an
// activity's source (drawn as its component) is not part of it.

const schema = getSchema(noteSchemaExtensions())

function docOf(body: string): ProseMirrorNode {
  return schema.nodeFromJSON(parseMarkdown(body))
}

const activities = (node: ProseMirrorNode) =>
  node.type.name === 'codeBlock' && node.attrs['language'] === 'quiz'

describe('textMap', () => {
  it('reads blocks one per line, through bold, links and code', () => {
    const doc = docOf('# Title\n\nSome **bold** and `code` and [a link](x.md).\n\n- one\n- two\n')
    const { text } = textMap(doc, () => false)
    expect(text).toBe('Title\nSome bold and code and a link.\none\ntwo')
  })

  it('leaves an activity out but keeps ordinary code', () => {
    const doc = docOf('Before.\n\n```quiz\nq: x\n```\n\n```js\nlet a = 1\n```\n\nAfter.\n')
    const { text } = textMap(doc, activities)
    expect(text).toBe('Before.\nlet a = 1\nAfter.')
  })

  it('turns a hard break into a line break', () => {
    const doc = docOf('one  \ntwo\n')
    expect(textMap(doc, () => false).text).toBe('one\ntwo')
  })
})

describe('positions and offsets', () => {
  const doc = docOf('Alpha beta.\n\nGamma **delta**.\n')
  const map = textMap(doc, () => false)

  it('goes from an offset to the editor and back', () => {
    const start = map.text.indexOf('beta')
    const end = map.text.indexOf('delta') + 'delta'.length
    const from = positionOf(map, start, 'start')
    const to = positionOf(map, end, 'end')
    expect(from).not.toBeNull()
    expect(to).not.toBeNull()
    expect(doc.textBetween(from ?? 0, to ?? 0, '\n')).toBe('beta.\nGamma delta')
    expect(offsetOf(map, from ?? 0, 'start')).toBe(start)
    expect(offsetOf(map, to ?? 0, 'end')).toBe(end)
  })

  it('draws a stretch across blocks as one range per piece of text', () => {
    const start = map.text.indexOf('beta')
    const end = map.text.indexOf('delta') + 2
    const ranges = rangesOf(map, start, end)
    const drawn = ranges.map(({ from, to }) => doc.textBetween(from, to))
    expect(drawn).toEqual(['beta.', 'Gamma ', 'de'])
  })

  it('puts a position between blocks on the nearest text', () => {
    const end = map.text.indexOf('\n')
    const pos = positionOf(map, end, 'end')
    expect(pos).not.toBeNull()
    // Between the two paragraphs: as a start it is the next block's text, as an end the last one's.
    const between = (pos ?? 0) + 1
    expect(offsetOf(map, between, 'start')).toBe(end + 1)
    expect(offsetOf(map, between, 'end')).toBe(end)
  })

  it('has no position outside the text', () => {
    expect(positionOf(map, map.text.length + 5, 'start')).toBeNull()
    expect(positionOf(map, 0, 'end')).toBeNull()
  })
})
