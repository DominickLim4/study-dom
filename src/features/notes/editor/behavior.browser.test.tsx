import type { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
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

    editor.view.pasteText(' ver [[Grafos]] e ![[camadas.png]]')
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
