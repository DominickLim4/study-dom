import type { JSONContent } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { parseMarkdown } from '@/features/notes/markdown/codec'
import { openNoteBuffer, type NoteBuffer } from './note-buffer'

// Every reading of a note body goes through the codec's parseMarkdown; counting its calls tells
// how much of the note a save reads.
vi.mock('@/features/notes/markdown/codec', async (importOriginal) => {
  const codec = await importOriginal<typeof import('@/features/notes/markdown/codec')>()
  return { ...codec, parseMarkdown: vi.fn(codec.parseMarkdown) }
})

const parse = vi.mocked(parseMarkdown)
const NOTE = 'notes/Longa.md'
const PARAGRAPHS = 40
const BODY = Array.from({ length: PARAGRAPHS }, (_, index) => `Parágrafo ${String(index)}.\n`).join(
  '\n',
)

/** `doc` with the text of top-level paragraph `index` replaced. */
function withText(doc: JSONContent, index: number, text: string): JSONContent {
  const content = [...(doc.content ?? [])]
  const block = content[index]
  if (!block) throw new Error(`no block ${String(index)}`)
  content[index] = { ...block, content: [{ type: 'text', text }] }
  return { ...doc, content }
}

/** Calls of parseMarkdown since the last count: on the whole note, and on anything smaller. */
function readings(): { whole: number; parts: number } {
  const lengths = parse.mock.calls.map(([body]) => body.length)
  parse.mockClear()
  const whole = lengths.filter((length) => length >= BODY.length / 2).length
  return { whole, parts: lengths.length - whole }
}

let buffer: NoteBuffer | null = null

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  buffer?.dispose()
  buffer = null
  vi.useRealTimers()
})

describe('how much of a note a save reads', () => {
  it('reads it whole once when opening it', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(NOTE, BODY)
    parse.mockClear()
    buffer = await openNoteBuffer(fs, NOTE, { drafts: null })
    // The document, then each block on its own for the snapshot saves start from.
    expect(readings()).toEqual({ whole: 1, parts: PARAGRAPHS })
  })

  it('then reads back only what each save writes, and the block it changed', async () => {
    const fs = createMemoryVaultFS()
    await fs.write(NOTE, BODY)
    buffer = await openNoteBuffer(fs, NOTE, { drafts: null })
    readings()

    for (const [index, text] of [
      [3, 'Primeira edição.'],
      [30, 'Segunda edição.'],
      [3, 'Terceira edição.'],
    ] as const) {
      buffer.edit(withText(buffer.getState().doc, index, text))
      expect(await buffer.flush()).toBe(true)
      expect(readings()).toEqual({ whole: 1, parts: 1 })
    }
    expect((await fs.readText(NOTE)).text).toBe(
      BODY.replace('Parágrafo 3.', 'Terceira edição.').replace('Parágrafo 30.', 'Segunda edição.'),
    )
  })
})
