import type { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { setLinkAddress } from './FormattingBar'
import { mountEditor, savedText, settle, unmountEditor } from './testing/mount-editor'

// Editing rules the codec's JSON tests could not see: what the real editor does with typed and
// pasted text, links, tables and tasks, checked by what lands in the file.

afterEach(() => {
  unmountEditor()
})

/** Puts the cursor at the end of the paragraph whose text contains `text`. */
function caretAfter(editor: Editor, text: string): void {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && node.type.name === 'paragraph' && node.textContent.includes(text)) {
      at = pos + node.nodeSize - 1
    }
    return at === -1
  })
  if (at === -1) throw new Error(`no paragraph with ${text}`)
  editor.view.focus()
  editor.commands.setTextSelection(at)
}

/** Puts the cursor at the start of the paragraph whose text starts with `text`. */
function caretBefore(editor: Editor, text: string): void {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && node.type.name === 'paragraph' && node.textContent.startsWith(text)) {
      at = pos + 1
    }
    return at === -1
  })
  if (at === -1) throw new Error(`no paragraph starting with ${text}`)
  editor.view.focus()
  editor.commands.setTextSelection(at)
}

/** Names of the block nodes of the document, outermost first, as a compact outline. */
function outline(editor: Editor): string[] {
  const names: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.isTextblock) return false
    names.push(
      node.type.name === 'taskItem' ? `taskItem(${String(node.attrs['checked'])})` : node.type.name,
    )
    return true
  })
  return names
}

/** Selects `text` inside the document. */
function select(editor: Editor, text: string): void {
  let from = -1
  editor.state.doc.descendants((node, pos) => {
    if (from === -1 && node.isText && node.text?.includes(text) === true) {
      from = pos + node.text.indexOf(text)
    }
    return from === -1
  })
  if (from === -1) throw new Error(`no text ${text}`)
  editor.view.focus()
  editor.commands.setTextSelection({ from, to: from + text.length })
}

describe('links between notes', () => {
  it('turns a typed [[x]] into a link, saved as written', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), 'Ver também:\n')
    caretAfter(editor, 'Ver também:')

    await userEvent.keyboard(' [[[[Grafos#Representação|grafos]]')
    await settle(buffer)

    const first = editor.state.doc.firstChild
    expect(first?.childCount).toBe(2)
    expect(first?.lastChild?.type.name).toBe('wikiLink')
    expect(await savedText(fs)).toBe('Ver também: [[Grafos#Representação|grafos]]\n')
  })

  it('turns pasted [[x]] and ![[y]] into links instead of escaped text', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), 'Colado:\n')
    caretAfter(editor, 'Colado:')

    // A paste as the browser delivers it (ProseMirror's pasteText is "paste as plain text").
    const data = new DataTransfer()
    data.setData('text/plain', ' ver [[Grafos]] e ![[camadas.png]]')
    editor.view.dom.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
    await settle(buffer)

    expect(await savedText(fs)).toBe('Colado: ver [[Grafos]] e ![[camadas.png]]\n')
  })

  it('leaves [[x]] typed inside code as code', async () => {
    const { editor, buffer, fs } = await mountEditor(
      createMemoryVaultFS(),
      'Texto com `codigo` aqui.\n',
    )
    let inside = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'codigo') inside = pos + 3
      return inside === -1
    })
    editor.view.focus()
    editor.commands.setTextSelection(inside)

    await userEvent.keyboard('[[[[x]]')
    await settle(buffer)

    expect(await savedText(fs)).toBe('Texto com `cod[[x]]igo` aqui.\n')
  })

  it('writes an edited address as an ordinary link, forgetting the reference', async () => {
    const { editor, buffer, fs } = await mountEditor(
      createMemoryVaultFS(),
      'Leia [o artigo][avl] e <https://exemplo.invalid/a>.\n\n[avl]: https://exemplo.invalid/avl\n',
    )

    select(editor, 'o artigo')
    setLinkAddress(editor, 'https://exemplo.invalid/novo')
    select(editor, 'https://exemplo.invalid/a')
    setLinkAddress(editor, 'https://exemplo.invalid/b')
    await settle(buffer)

    expect(await savedText(fs)).toBe(
      'Leia [o artigo](https://exemplo.invalid/novo) e [https://exemplo.invalid/a](https://exemplo.invalid/b).\n\n[avl]: https://exemplo.invalid/avl\n',
    )
  })
})

describe('tables', () => {
  const table = '| Algoritmo | Estrutura |\n| --- | --- |\n| BFS | fila |\n'

  it('keeps one line per cell: Enter goes to the cell below, adding a row at the end', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), table)
    caretAfter(editor, 'fila')

    await userEvent.keyboard('{Shift>}{Enter}{/Shift}')
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('pilha')
    await settle(buffer)

    expect(await savedText(fs)).toBe(
      '| Algoritmo | Estrutura |\n| --------- | --------- |\n| BFS       | fila      |\n|           | pilha     |\n',
    )
  })

  it('joins pasted paragraphs into the cell line', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), table)
    caretAfter(editor, 'fila')

    editor.view.pasteHTML('<p>primeira</p><p>segunda</p>')
    await settle(buffer)

    const saved = await savedText(fs)
    expect(saved).toMatch(/\| BFS +\| fila ?primeira segunda +\|\n$/)
    expect(saved.split('\n')).toHaveLength(4)
  })
})

describe('task lists', () => {
  it('checks a task with Mod+Enter and with its box, changing only that line', async () => {
    const { editor, buffer, fs } = await mountEditor(
      createMemoryVaultFS(),
      '- [ ] estudar heaps @due(2026-12-05)\n- [ ] refazer o labirinto\n',
    )
    caretAfter(editor, 'estudar heaps')

    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    await settle(buffer)
    const afterKey = await savedText(fs)
    if (afterKey.startsWith('- [ ] estudar')) {
      // On Apple platforms Mod is the Command key.
      await userEvent.keyboard('{Meta>}{Enter}{/Meta}')
      await settle(buffer)
    }
    expect(await savedText(fs)).toBe(
      '- [x] estudar heaps @due(2026-12-05)\n- [ ] refazer o labirinto\n',
    )

    const boxes = editor.view.dom.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    expect(boxes[1]?.getAttribute('aria-label')).toBe('A fazer: refazer o labirinto')
    boxes[1]?.click()
    await settle(buffer)

    expect(await savedText(fs)).toBe(
      '- [x] estudar heaps @due(2026-12-05)\n- [x] refazer o labirinto\n',
    )
  })

  // userEvent.keyboard reads `[[` as a literal `[`.
  it('turns a typed - [ ] into a task item', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), '')
    editor.view.focus()

    await userEvent.keyboard('- [[ ] comprar')
    await settle(buffer)

    expect(outline(editor)).toEqual(['taskList', 'taskItem(false)'])
    expect(editor.state.doc.textContent).toBe('comprar')
    expect(await savedText(fs)).toBe('- [ ] comprar\n')
  })

  it('turns a typed - [x] or - [X] into a checked task item', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), '')
    editor.view.focus()

    // Enter twice leaves the task list; the next bullet, made a task, joins it again.
    await userEvent.keyboard('- [[x] feito{Enter}{Enter}- [[X] também')
    await settle(buffer)

    expect(outline(editor)).toEqual(['taskList', 'taskItem(true)', 'taskItem(true)'])
    expect(await savedText(fs)).toBe('- [x] feito\n- [x] também\n')
  })

  it('converts an existing bullet item in the middle of a list, keeping the cursor', async () => {
    const { editor, buffer, fs } = await mountEditor(
      createMemoryVaultFS(),
      '* um\n* dois\n* três\n',
    )
    caretBefore(editor, 'dois')

    await userEvent.keyboard('[[ ] ')
    await userEvent.keyboard('mais ')
    await settle(buffer)

    expect(outline(editor)).toEqual([
      'bulletList',
      'listItem',
      'taskList',
      'taskItem(false)',
      'bulletList',
      'listItem',
    ])
    expect(await savedText(fs)).toBe('* um\n* [ ] mais dois\n* três\n')
  })

  it('joins the new task item to the task list right before it', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), '- [ ] a\n- b\n')
    caretBefore(editor, 'b')

    await userEvent.keyboard('[[x] ')
    await settle(buffer)

    expect(outline(editor)).toEqual(['taskList', 'taskItem(false)', 'taskItem(true)'])
    expect(await savedText(fs)).toBe('- [ ] a\n- [x] b\n')
  })

  it('converts a bullet item of a nested list', async () => {
    const { editor, buffer, fs } = await mountEditor(createMemoryVaultFS(), '- pai\n  - filho\n')
    caretBefore(editor, 'filho')

    await userEvent.keyboard('[[ ] ')
    await settle(buffer)

    expect(outline(editor)).toEqual(['bulletList', 'listItem', 'taskList', 'taskItem(false)'])
    expect(await savedText(fs)).toBe('- pai\n  - [ ] filho\n')
  })

  it('leaves a box typed in an ordered item as text', async () => {
    const { editor, buffer } = await mountEditor(createMemoryVaultFS(), '1. um\n')
    caretBefore(editor, 'um')

    await userEvent.keyboard('[[ ] ')
    await settle(buffer)

    expect(outline(editor)).toEqual(['orderedList', 'listItem'])
    expect(editor.state.doc.textContent).toBe('[ ] um')
  })

  it('undoes the conversion with Mod+Z, back to the typed text', async () => {
    const { editor, buffer } = await mountEditor(createMemoryVaultFS(), '')
    editor.view.focus()

    await userEvent.keyboard('- [[ ] ')
    expect(outline(editor)).toEqual(['taskList', 'taskItem(false)'])
    await userEvent.keyboard('{Control>}z{/Control}')
    if (outline(editor)[0] === 'taskList') {
      // On Apple platforms Mod is the Command key.
      await userEvent.keyboard('{Meta>}z{/Meta}')
    }
    await settle(buffer)

    expect(outline(editor)).toEqual(['bulletList', 'listItem'])
    expect(editor.state.doc.textContent).toBe('[ ] ')
  })
})

describe('code blocks', () => {
  it('changes the language from its picker and keeps the colours out of the text', async () => {
    const { editor, buffer, fs, updates } = await mountEditor(
      createMemoryVaultFS(),
      '```python\ndef bfs(grafo):\n    return grafo\n```\n',
    )
    expect(editor.view.dom.querySelector('.hljs-keyword')?.textContent).toBe('def')
    expect(updates()).toBe(0)

    const picker = editor.view.dom.querySelector<HTMLSelectElement>('select')
    if (picker === null) throw new Error('no language picker')
    picker.value = 'javascript'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
    await settle(buffer)

    expect(await savedText(fs)).toBe('```javascript\ndef bfs(grafo):\n    return grafo\n```\n')
  })
})

describe('a new version of the file arriving while the note has the focus', () => {
  /** The note's text, whatever element shows it now. */
  function prose(): HTMLElement | null {
    return document.querySelector<HTMLElement>('.note-prose')
  }

  it('keeps the focus and the cursor in the new document, so typing goes on', async () => {
    const base = createMemoryVaultFS()
    const { editor, buffer, fs } = await mountEditor(base, 'Primeira linha.\n')
    caretAfter(editor, 'Primeira linha.')
    await userEvent.keyboard(' a')
    await settle(buffer)

    await base.write('notes/teste.md', 'Primeira linha. a\n\nOutra aba.\n')
    await buffer.checkDisk()
    await expect.poll(() => prose()?.textContent).toContain('Outra aba.')
    await expect.poll(() => prose()?.contains(document.activeElement)).toBe(true)
    await userEvent.keyboard('b')
    await settle(buffer)

    expect(await savedText(fs)).toBe('Primeira linha. ab\n\nOutra aba.\n')
  })

  it('a version it cannot load is shown read-only, with the focus, until a later one loads', async () => {
    const base = createMemoryVaultFS()
    const { editor, buffer } = await mountEditor(base, 'Antes.\n')
    caretAfter(editor, 'Antes.')
    // The second version of the file gives a document outside the editor's schema.
    const getState = buffer.getState.bind(buffer)
    buffer.getState = () => {
      const state = getState()
      return state.revision === 1
        ? { ...state, doc: { type: 'doc', content: [{ type: 'nao-existe' }] } }
        : state
    }

    await base.write('notes/teste.md', 'Ilegível.\n')
    await buffer.checkDisk()
    const source = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('.note-readonly-source')
      if (found === null) throw new Error('not read-only yet')
      return found
    })
    expect(document.activeElement).toBe(source)

    await base.write('notes/teste.md', 'Depois.\n')
    await buffer.checkDisk()
    await expect.poll(() => prose()?.textContent).toBe('Depois.')
    expect(prose()?.getAttribute('contenteditable')).toBe('true')
    await expect.poll(() => prose()?.contains(document.activeElement)).toBe(true)
  })
})
