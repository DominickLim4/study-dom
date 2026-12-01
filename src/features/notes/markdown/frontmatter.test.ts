import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { joinFrontmatter, splitFrontmatter } from '@/vault/notes'
import { parseMarkdown, serializeMarkdown, withoutFrontmatterLookalike } from './codec'
import { openNote, saveWithReport } from './preserve'
import { noteSchema, semanticKey } from './semantic'

// A note without frontmatter whose body starts with a '---' line and has a later '---' line would
// be read back with the text between them as frontmatter. The codec never writes such a body.

const rule: JSONContent = { type: 'horizontalRule' }
const paragraph = (text: string): JSONContent => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
})
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })
const asEditorJson = (node: JSONContent) => noteSchema().nodeFromJSON(node).toJSON() as JSONContent

/** Reads back through the vault as a body with no frontmatter, saying what `expected` says. */
function expectReadAsBody(markdown: string, expected: JSONContent): void {
  expect(splitFrontmatter(markdown)).toEqual({ frontmatterRaw: null, body: markdown })
  expect(semanticKey(parseMarkdown(markdown))).toBe(semanticKey(expected))
}

describe('a body never reads as frontmatter', () => {
  it('is a real hazard: such a body is split as frontmatter', () => {
    expect(splitFrontmatter('---\n\nTexto.\n\n---\n\nMais.\n').frontmatterRaw).not.toBeNull()
  })

  it('writes a first rule as *** when a later rule follows', () => {
    const edited = doc(rule, paragraph('Texto.'), rule, paragraph('Mais.'))
    const markdown = serializeMarkdown(edited)
    expect(markdown).toBe('***\n\nTexto.\n\n---\n\nMais.\n')
    expectReadAsBody(markdown, edited)
  })

  it('does the same when the later --- line is a setext underline', () => {
    const heading: JSONContent = {
      type: 'heading',
      attrs: { level: 2, setext: '---' },
      content: [{ type: 'text', text: 'Título' }],
    }
    const edited = doc(rule, heading)
    const markdown = serializeMarkdown(edited)
    expect(markdown).toBe('***\n\nTítulo\n---\n')
    expectReadAsBody(markdown, edited)
  })

  it('does the same when the later --- line is inside a code block', () => {
    const code: JSONContent = {
      type: 'codeBlock',
      attrs: { language: 'yaml', fence: '```' },
      content: [{ type: 'text', text: 'a: 1\n---\nb: 2' }],
    }
    const edited = doc(rule, code)
    const markdown = serializeMarkdown(edited)
    expect(markdown.startsWith('***\n')).toBe(true)
    expectReadAsBody(markdown, edited)
  })

  it('rewrites a kept first line when an edit adds a later rule', () => {
    // A file with no frontmatter whose only '---' line is its first: the whole file is body.
    const body = '---\n\nTexto inicial.\n'
    expect(splitFrontmatter(body).frontmatterRaw).toBeNull()
    const opened = openNote(body)
    const original = asEditorJson(opened.doc)
    const edited = { ...original, content: [...(original.content ?? []), paragraph('Mais.'), rule] }
    const report = saveWithReport(edited, opened.snapshot)
    expect(report.mode).toBe('preserved')
    expect(report.markdown).toBe('***\n\nTexto inicial.\n\nMais.\n\n---\n')
    expectReadAsBody(report.markdown, edited)
  })

  it('escapes the first line instead when it is text after a byte order mark', () => {
    // marked reads '\uFEFF---' as paragraph text, not as a rule; the vault skips the mark.
    const body = '\uFEFF---\n\nTexto.\n'
    const opened = openNote(body)
    const original = asEditorJson(opened.doc)
    const edited = { ...original, content: [...(original.content ?? []), rule] }
    const report = saveWithReport(edited, opened.snapshot)
    expect(report.markdown).toBe('\uFEFF\\---\n\nTexto.\n\n---\n')
    expectReadAsBody(report.markdown, edited)
  })

  it.each([
    ['a rule that is not the first line', 'Texto.\n\n---\n\nMais.\n\n---\n'],
    ['a first rule with no later --- line', '---\n\nSó uma régua.\n'],
    ['a first rule written ***', '***\n\nTexto.\n\n---\n'],
    ['an escaped first line', '\\---\n\nTexto.\n\n---\n'],
  ])('leaves %s unchanged', (_name, body) => {
    expect(withoutFrontmatterLookalike(body)).toBe(body)
    expect(serializeMarkdown(parseMarkdown(body))).toBe(body)
  })

  it('changes nothing for a note that has frontmatter', () => {
    const frontmatter = '---\nid: 01JF000000000000000000000\n---\n'
    const body = serializeMarkdown(doc(rule, paragraph('Texto.'), rule))
    expect(splitFrontmatter(joinFrontmatter(frontmatter, body))).toEqual({
      frontmatterRaw: frontmatter,
      body,
    })
  })
})
