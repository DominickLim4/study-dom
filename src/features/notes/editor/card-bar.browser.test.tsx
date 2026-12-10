import type { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { extractActivities } from '@/vault/lazy'
import { mountEditor, savedText, settle, testContext, unmountEditor } from './testing/mount-editor'

// "Virar cartão" in the bar over a selection, in the real editor: the card lands after the
// paragraph and is saved, one undo takes it back, and a selection that cannot become a card
// leaves the button reachable but refused, with the reason.

afterEach(() => {
  unmountEditor()
})

/** Selects the first `needle` of the text, with the keyboard focus in the editor. */
async function selectText(editor: Editor, needle: string): Promise<void> {
  const ranges: { from: number; to: number }[] = []
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return true
    const at = (node.text ?? '').indexOf(needle)
    if (at !== -1) ranges.push({ from: pos + at, to: pos + at + needle.length })
    return false
  })
  const range = ranges[0]
  if (range === undefined) throw new Error(`no ${needle}`)
  editor.chain().focus().setTextSelection(range).run()
  await vi.waitFor(() => {
    expect(document.activeElement).toBe(editor.view.dom)
  })
}

async function cardButton(): Promise<HTMLButtonElement> {
  return vi.waitFor(() => {
    const button = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.note-bar button'),
    ).find((candidate) => candidate.getAttribute('aria-label') === 'Virar cartão')
    if (button === undefined) throw new Error('no "Virar cartão" in the bar')
    return button
  })
}

describe('"Virar cartão" in the selection bar', () => {
  it('inserts the card after the paragraph, saves it, and one undo takes it back', async () => {
    const announced: string[] = []
    const { editor, buffer, fs } = await mountEditor(
      createMemoryVaultFS(),
      'O TCP usa três passos.\n\nDepois.\n',
      testContext({
        announce: (message) => {
          announced.push(message)
        },
      }),
    )
    await selectText(editor, 'três')
    const button = await cardButton()
    expect(button.getAttribute('aria-disabled')).not.toBe('true')
    button.click()

    await settle(buffer)
    const saved = await savedText(fs)
    expect(saved).toMatch(/^O TCP usa três passos\.\n\n```card\nid: c-[0-9A-Z]{26}\n/u)
    expect(saved.endsWith('```\n\nDepois.\n')).toBe(true)
    expect(extractActivities(saved).map((block) => block.activity)).toMatchObject([
      { kind: 'card', front: 'O TCP usa ____ passos.', back: 'três' },
    ])
    expect(announced).toEqual(['Cartão criado logo abaixo do parágrafo.'])
    // The keys stay in the text, past the words that went to the back.
    expect(document.activeElement).toBe(editor.view.dom)
    expect(editor.state.selection.empty).toBe(true)

    // The editor's Mod+Z: ⌘Z on macOS. The browser here is not emulated, so its platform is the
    // machine's, which is what ControlOrMeta follows.
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}')
    await settle(buffer)
    expect(await savedText(fs)).toBe('O TCP usa três passos.\n\nDepois.\n')
  })

  it('is refused, with the reason, for a selection over two paragraphs', async () => {
    const announced: string[] = []
    const { editor, buffer } = await mountEditor(
      createMemoryVaultFS(),
      'Primeiro parágrafo.\n\nSegundo parágrafo.\n',
      testContext({
        announce: (message) => {
          announced.push(message)
        },
      }),
    )
    editor.chain().focus().setTextSelection({ from: 3, to: 25 }).run()
    const button = await cardButton()
    expect(button.getAttribute('aria-disabled')).toBe('true')
    const reason = 'Selecione palavras de um parágrafo só.'
    const describedBy = button.getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(describedBy)?.textContent).toBe(reason)
    button.click()
    await settle(buffer)
    expect(buffer.getState().unsaved).toBe(false)
    expect(editor.getJSON().content).toHaveLength(2)
    expect(announced).toEqual([reason])
  })

  it('stays in the bar for the keyboard: reachable by the arrows even when refused', async () => {
    const { editor } = await mountEditor(createMemoryVaultFS(), '# Título longo\n')
    await selectText(editor, 'longo')
    const button = await cardButton()
    expect(button.getAttribute('aria-disabled')).toBe('true')
    await userEvent.keyboard('{Alt>}{F10}{/Alt}')
    await vi.waitFor(() => {
      expect(document.activeElement?.closest('.note-bar')).not.toBeNull()
    })
    await userEvent.keyboard('{End}')
    expect(document.activeElement).toBe(button)
  })
})
