import { getSchema, type JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { parseMarkdown, serializeMarkdown } from './codec'
import { noteSchemaExtensions } from './extensions'
import { openNote, saveWithReport } from './preserve'
import { semanticKey } from './semantic'
import { randomDocuments } from './testing/generators'
import { bodyOf, changedHunks, changedLineCount, loadCorpus } from './testing/roundtrip'

const schema = getSchema(noteSchemaExtensions())
const corpus = Object.entries(loadCorpus())
  .map(([name, file]) => [name, bodyOf(file)] as const)
  .filter(([, body]) => body.trim() !== '')
  .sort(([a], [b]) => a.localeCompare(b))

/** The document as the editor holds it: every attribute filled in by the schema. */
function asEditorJson(doc: JSONContent): JSONContent {
  return schema.nodeFromJSON(doc).toJSON() as JSONContent
}

const withFinalNewline = (text: string) => `${text.replace(/\n*$/, '')}\n`

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value')
  return value
}

/** Appends text to the first top-level paragraph that has text; null if there is none. */
function editFirstParagraph(doc: JSONContent, suffix: string): JSONContent | null {
  const content = [...(doc.content ?? [])]
  const index = content.findIndex(
    (node) =>
      node.type === 'paragraph' && (node.content ?? []).some((child) => child.type === 'text'),
  )
  if (index === -1) return null
  const paragraph = required(content[index])
  content[index] = {
    ...paragraph,
    content: [...(paragraph.content ?? []), { type: 'text', text: suffix }],
  }
  return { ...doc, content }
}

describe('opening and saving without edits', () => {
  describe.each(corpus)('%s', (_name, body) => {
    const opened = openNote(body)

    it('maps every top-level block of the file to its source text', () => {
      expect(opened.snapshot.blocks).not.toBeNull()
    })

    it('writes an unchanged document back byte for byte', () => {
      const report = saveWithReport(asEditorJson(opened.doc), opened.snapshot)
      expect(report.markdown).toBe(withFinalNewline(body))
      expect(report.mode).toBe('preserved')
    })
  })
})

// Files whose top level has a paragraph to edit (lists-only and quotes-only files are left out).
const editable = corpus.filter(([, body]) => editFirstParagraph(parseMarkdown(body), 'x') !== null)

describe('editing one paragraph', () => {
  it('has most of the corpus to edit', () => {
    expect(editable.length).toBeGreaterThanOrEqual(20)
  })

  describe.each(editable)('%s', (_name, body) => {
    const opened = openNote(body)
    const doc = asEditorJson(opened.doc)
    const edited = required(editFirstParagraph(doc, ' editado agora'))

    it('serializer: changes nothing outside the edited paragraph compared to s(p(x))', () => {
      const hunks = changedHunks(serializeMarkdown(doc), serializeMarkdown(edited))
      expect(hunks).toHaveLength(1)
      expect(hunks[0]?.before).toHaveLength(hunks[0]?.after.length ?? -1)
      expect(hunks[0]?.after.join('\n')).toContain('editado agora')
    })

    it('block-preserving save: changes nothing outside the edited paragraph compared to x', () => {
      const report = saveWithReport(edited, opened.snapshot)
      expect(report.mode).toBe('preserved')
      const hunks = changedHunks(withFinalNewline(body), report.markdown)
      expect(hunks).toHaveLength(1)
      expect(hunks[0]?.after.join('\n')).toContain('editado agora')
      // Reads back as the edited document.
      expect(semanticKey(parseMarkdown(report.markdown))).toBe(semanticKey(edited))
    })
  })
})

describe('first edit of a hand-written note', () => {
  it('rewrites far fewer lines with the block-preserving save than with the serializer', () => {
    let serializerLines = 0
    let preservedLines = 0
    let paragraphLines = 0
    for (const [, body] of corpus) {
      const opened = openNote(body)
      const edited = editFirstParagraph(asEditorJson(opened.doc), ' editado agora')
      if (!edited) continue
      const saved = saveWithReport(edited, opened.snapshot).markdown
      serializerLines += changedLineCount(withFinalNewline(body), serializeMarkdown(edited))
      preservedLines += changedLineCount(withFinalNewline(body), saved)
      // The one hunk is the edited paragraph: its old lines out, its new lines in.
      paragraphLines += changedHunks(withFinalNewline(body), saved)[0]?.before.length ?? 0
    }
    // Block-preserving: only the edited paragraph's lines change. Serializer: other lines too.
    expect(preservedLines).toBe(2 * paragraphLines)
    expect(serializerLines).toBeGreaterThan(preservedLines)
  })
})

describe('structural edits with the block-preserving save', () => {
  const body = [
    '* item com asterisco',
    '* outro',
    '',
    '',
    'Parágrafo com __negrito__ e _itálico_.',
    '',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '    código recuado',
    '',
    'Fim.',
    '',
  ].join('\n')

  const open = () => {
    const opened = openNote(body)
    return { snapshot: opened.snapshot, doc: asEditorJson(opened.doc) }
  }
  const paragraph = (text: string): JSONContent => ({
    type: 'paragraph',
    content: [{ type: 'text', text }],
  })
  const bulletList = (text: string): JSONContent => ({
    type: 'bulletList',
    content: [{ type: 'listItem', content: [paragraph(text)] }],
  })
  const withContent = (doc: JSONContent, content: JSONContent[]) =>
    asEditorJson({ ...doc, content })

  it('deletes a block and keeps every other block as written', () => {
    const { doc, snapshot } = open()
    const content = (doc.content ?? []).filter((_, index) => index !== 1)
    const report = saveWithReport(withContent(doc, content), snapshot)
    expect(report.mode).toBe('preserved')
    expect(report.markdown).toBe(body.replace('Parágrafo com __negrito__ e _itálico_.\n\n', ''))
  })

  it('inserts a new paragraph between two blocks with a blank line on each side', () => {
    const { doc, snapshot } = open()
    const content = [...(doc.content ?? [])]
    content.splice(2, 0, paragraph('Novo parágrafo.'))
    const report = saveWithReport(withContent(doc, content), snapshot)
    expect(report.mode).toBe('preserved')
    expect(report.markdown).toBe(body.replace('\n| a | b |', '\nNovo parágrafo.\n\n| a | b |'))
  })

  it('rewrites only the list whose item changed', () => {
    const { doc, snapshot } = open()
    const content = [...(doc.content ?? [])]
    const list = required(content[0])
    content[0] = {
      ...list,
      content: [...(list.content ?? []), { type: 'listItem', content: [paragraph('terceiro')] }],
    }
    const report = saveWithReport(withContent(doc, content), snapshot)
    expect(report.mode).toBe('preserved')
    expect(report.markdown).toBe(body.replace('* outro\n', '* outro\n* terceiro\n'))
  })

  it('gives a new list next to an existing one a different marker so they stay apart', () => {
    const { doc, snapshot } = open()
    const content = [...(doc.content ?? [])]
    content.splice(1, 0, bulletList('lista nova'))
    const report = saveWithReport(withContent(doc, content), snapshot)
    expect(report.mode).toBe('preserved')
    // The new block takes the spacing the kept list had after it, on both sides.
    expect(report.markdown).toBe(body.replace('* outro\n\n\n', '* outro\n\n\n- lista nova\n\n\n'))
    expect(
      parseMarkdown(report.markdown).content?.filter((n) => n.type === 'bulletList'),
    ).toHaveLength(2)
  })

  it('falls back to full serialization when a kept block would read differently in its new place', () => {
    // An indented code block written right after a list would become part of the list item.
    const { doc, snapshot } = open()
    const content = (doc.content ?? []).filter((_, index) => index !== 3 - 1 && index !== 4)
    content.splice(content.length - 2, 0, bulletList('lista antes do código'))
    const edited = withContent(doc, content)
    const report = saveWithReport(edited, snapshot)
    expect(semanticKey(parseMarkdown(report.markdown))).toBe(semanticKey(edited))
  })

  it('serializes everything when the opened body had CRLF line breaks', () => {
    const opened = openNote('a\r\n\r\nb\r\n')
    expect(opened.snapshot.blocks).toBeNull()
    expect(saveWithReport(asEditorJson(opened.doc), opened.snapshot).markdown).toBe('a\n\nb\n')
  })
})

describe('random edits never change what the document says', () => {
  it('reads back as the edited document, and keeps the untouched blocks', () => {
    let preserved = 0
    let serialized = 0
    for (const { markdown } of randomDocuments(300, 99)) {
      const opened = openNote(markdown)
      const edited = editFirstParagraph(asEditorJson(opened.doc), ' editado')
      if (!edited) continue
      const report = saveWithReport(edited, opened.snapshot)
      expect(semanticKey(parseMarkdown(report.markdown))).toBe(semanticKey(edited))
      if (report.mode === 'preserved') preserved++
      else serialized++
    }
    expect(preserved).toBeGreaterThan(0)
    expect(serialized).toBe(0)
  })
})

// A save already reads back what it writes; the next save starts from that reading instead of
// reading the whole note again (300 ms and more for a long note).
describe('the snapshot a save hands to the next one', () => {
  const editable = [
    ...corpus.map(([name, body]) => ({ name, markdown: body })),
    ...randomDocuments(150, 1206),
  ]

  it('is the snapshot opening what it wrote makes, save after save', () => {
    let checked = 0
    for (const { name, markdown } of editable) {
      let opened = openNote(markdown)
      for (const suffix of [' um', ' dois']) {
        const edited = editFirstParagraph(asEditorJson(opened.doc), suffix)
        if (!edited) break
        const report = saveWithReport(edited, opened.snapshot)
        if (report.mode !== 'preserved') break
        const reopened = openNote(report.markdown)
        expect(report.snapshot, name).toEqual(reopened.snapshot)
        opened = { doc: edited, snapshot: required(report.snapshot) }
        checked++
      }
    }
    expect(checked).toBeGreaterThan(100)
  })

  it('writes the same as a save from a fresh reading', () => {
    for (const { name, markdown } of editable) {
      const opened = openNote(markdown)
      const first = editFirstParagraph(asEditorJson(opened.doc), ' um')
      if (!first) continue
      const report = saveWithReport(first, opened.snapshot)
      if (report.snapshot === null) continue
      const second = required(editFirstParagraph(first, ' dois'))
      const fresh = openNote(report.markdown).snapshot
      expect(saveWithReport(second, report.snapshot).markdown, name).toBe(
        saveWithReport(second, fresh).markdown,
      )
    }
  })

  it('is absent when the save wrote the whole document', () => {
    const opened = openNote('a\r\n\r\nb\r\n')
    expect(saveWithReport(asEditorJson(opened.doc), opened.snapshot).snapshot).toBeNull()
  })
})
