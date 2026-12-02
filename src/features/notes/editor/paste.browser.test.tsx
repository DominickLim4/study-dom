import type { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { parseMarkdown, serializeMarkdown } from '@/features/notes/markdown/codec'
import { loadCorpus } from '@/features/notes/markdown/testing/roundtrip'
import { hasMarkdownStructure } from './markdown-paste'
import { mountEditor, savedText, settle, unmountEditor } from './testing/mount-editor'

// Pasting text: Markdown enters as the blocks the codec reads and is saved as pasted; text the
// person wanted literal stays literal.

afterEach(() => {
  unmountEditor()
})

const corpus = Object.entries(loadCorpus()).sort(([a], [b]) => a.localeCompare(b))

/** A paste as the browser delivers it: a clipboard event with plain text and, maybe, HTML. */
function paste(editor: Editor, text: string, html?: string): void {
  const data = new DataTransfer()
  data.setData('text/plain', text)
  if (html !== undefined) data.setData('text/html', html)
  editor.view.focus()
  editor.view.dom.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
  )
}

/** Block nodes of the document, outermost first. */
function outline(editor: Editor): string[] {
  const names: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.isTextblock) {
      names.push(node.type.name)
      return false
    }
    names.push(node.type.name)
    return true
  })
  return names
}

function caretAtEnd(editor: Editor, text: string): void {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && node.isTextblock && node.textContent.includes(text)) {
      at = pos + node.nodeSize - 1
    }
    return at === -1
  })
  if (at === -1) throw new Error(`no block with ${text}`)
  editor.view.focus()
  editor.commands.setTextSelection(at)
}

describe('the rule for "this text has structure"', () => {
  it('takes more than one line, a block, an inline node or a mark; not a plain line', () => {
    expect(hasMarkdownStructure('# Título')).toBe(true)
    expect(hasMarkdownStructure('- [ ] tarefa')).toBe(true)
    expect(hasMarkdownStructure('ver [[Nota]]')).toBe(true)
    expect(hasMarkdownStructure('um **forte**')).toBe(true)
    expect(hasMarkdownStructure('linha um\nlinha dois')).toBe(true)
    expect(hasMarkdownStructure('2 * 3 * 4 e snake_case_name')).toBe(false)
    expect(hasMarkdownStructure('a \\* b &amp; c')).toBe(false)
    expect(hasMarkdownStructure('só uma frase.\n')).toBe(false)
  })
})

describe('pasting Markdown text', () => {
  it.each(corpus)('saves %s pasted into an empty note as the codec writes it', async (_, text) => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), '')

    paste(editor, text)
    await settle(buffer)

    expect(await savedText(fs)).toBe(serializeMarkdown(parseMarkdown(text)))
  })

  it('turns headings, lists, tasks, fences, tables and links into blocks', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), 'Antes.\n')
    caretAtEnd(editor, 'Antes.')
    const pasted = [
      '# Título',
      '',
      '- item',
      '- [ ] tarefa',
      '',
      '```js',
      'let x = 1',
      '```',
      '',
      '| a | b |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      'Ver [[Nota]].',
    ].join('\n')

    paste(editor, `\n${pasted}`)
    await settle(buffer)

    expect(outline(editor)).toEqual([
      'paragraph',
      'heading',
      'bulletList',
      'listItem',
      'paragraph',
      'taskList',
      'taskItem',
      'paragraph',
      'codeBlock',
      'table',
      'tableRow',
      'tableHeader',
      'paragraph',
      'tableHeader',
      'paragraph',
      'tableRow',
      'tableCell',
      'paragraph',
      'tableCell',
      'paragraph',
      'paragraph',
    ])
    expect(editor.state.doc.lastChild?.child(1).type.name).toBe('wikiLink')
    expect(await savedText(fs)).toContain('- [ ] tarefa')
    expect(await savedText(fs)).toContain('```js\nlet x = 1\n```')
    expect(await savedText(fs)).toContain('Ver [[Nota]].')
  })

  it('joins an inline paste to the paragraph it lands in', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), 'Antes\n')
    caretAtEnd(editor, 'Antes')

    paste(editor, ' com **forte** e `código`')
    await settle(buffer)

    expect(await savedText(fs)).toBe('Antes com **forte** e `código`\n')
  })

  it('leaves a single plain line as text, asterisks and escapes included', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), 'Antes\n')
    caretAtEnd(editor, 'Antes')

    paste(editor, ' 2 * 3 e a \\* b')
    await settle(buffer)

    expect(editor.state.doc.firstChild?.textContent).toBe('Antes 2 * 3 e a \\* b')
    // Written so it reads back as typed.
    expect(await savedText(fs)).toBe('Antes 2 * 3 e a \\\\* b\n')
  })

  it('stays literal inside a code block', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), '```\nx\n```\n')
    caretAtEnd(editor, 'x')

    paste(editor, '\n# não é título\n- nem lista')
    await settle(buffer)

    expect(await savedText(fs)).toBe('```\nx\n# não é título\n- nem lista\n```\n')
  })

  it('stays literal when pasted as plain text (Shift held)', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), 'Antes\n')
    caretAtEnd(editor, 'Antes')

    await userEvent.keyboard('{Shift>}')
    paste(editor, ' **não forte**')
    await userEvent.keyboard('{/Shift}')
    await settle(buffer)

    expect(editor.state.doc.firstChild?.textContent).toBe('Antes **não forte**')
    // Written so it reads back as the literal asterisks typed.
    expect(await savedText(fs)).toBe('Antes **não forte\\*\\*\n')
  })

  it('keeps the HTML path for content copied from a page', async () => {
    const { editor, buffer } = await mountEditor(createMemoryVaultFS(), 'Antes\n')
    caretAtEnd(editor, 'Antes')

    paste(editor, '# x', '<p># x</p>')
    await settle(buffer)

    expect(outline(editor)).toEqual(['paragraph'])
    expect(editor.state.doc.textContent).toBe('Antes# x')
  })

  it('joins a paste into a table cell to one line', async () => {
    const table = '| a | b |\n| --- | --- |\n| 1 | 2 |\n'
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), table)
    caretAtEnd(editor, '2')

    paste(editor, '\n# um\n- dois')
    await settle(buffer)

    const saved = await savedText(fs)
    expect(saved.split('\n')).toHaveLength(4)
    expect(saved).toMatch(/\| 1 +\| 2 ?# um - dois +\|\n$/)
  })

  it('undoes the paste in one step', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), 'Antes.\n')
    caretAtEnd(editor, 'Antes.')

    paste(editor, '\n# Título\n\n- a\n- b')
    await settle(buffer)
    expect(await savedText(fs)).toBe('Antes.\n\n# Título\n\n- a\n- b\n')

    editor.commands.undo()
    await settle(buffer)
    expect(await savedText(fs)).toBe('Antes.\n')
  })
})
