import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { useState } from 'react'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import type { FencedBlockProps } from './context'
import {
  TEST_NOTE,
  mountEditor,
  savedText,
  settle,
  testContext,
  unmountEditor,
} from './testing/mount-editor'

// The slot for fenced blocks: a block whose language has a component is drawn by it, with a
// toggle to its source. Drawing it, and anything done inside it, never changes the note.

const FILE = [
  'Antes do bloco.',
  '',
  '```quiz',
  'id: q-1',
  'question: Quanto é 2 + 2?',
  '```',
  '',
  '```py',
  'print(1)',
  '```',
  '',
  'Depois do bloco.',
  '',
].join('\n')

const seen: FencedBlockProps[] = []

/** A stand-in activity: shows what it was given, with a button and a field to play with. */
function Probe(props: FencedBlockProps) {
  seen.push(props)
  const [count, setCount] = useState(0)
  return (
    <div data-testid="probe">
      <p>
        {props.language}:{props.source.split('\n')[0]}
      </p>
      <button
        type="button"
        onClick={() => {
          setCount(count + 1)
        }}
      >
        Responder {count}
      </button>
      <input aria-label="Resposta" />
    </div>
  )
}

afterEach(() => {
  unmountEditor()
  seen.length = 0
})

function mount() {
  return mountEditor(createMemoryVaultFS(), FILE, testContext({ blocks: { quiz: Probe } }))
}

describe('fenced blocks drawn by a registered component', () => {
  it('draws the block with the component and leaves other languages as code', async () => {
    const { editor } = await mount()
    const probe = await vi.waitFor(() => {
      const found = document.querySelector('[data-testid="probe"]')
      if (found === null) throw new Error('not drawn yet')
      return found
    })
    expect(probe.textContent).toContain('quiz:id: q-1')
    expect(seen.at(-1)).toMatchObject({
      language: 'quiz',
      path: TEST_NOTE,
      topLevel: true,
      earlier: [],
    })
    // The code of the drawn block is in the document but hidden; the Python block shows its code.
    const blocks = editor.view.dom.querySelectorAll('.note-code')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.querySelector('pre')?.hasAttribute('data-source-hidden')).toBe(true)
    expect(blocks[1]?.querySelector('pre')?.hasAttribute('data-source-hidden')).toBe(false)
    expect(blocks[1]?.querySelector('[data-testid="probe"]')).toBeNull()
  })

  it('never marks the note dirty: clicking, typing in it and toggling the source write nothing', async () => {
    const { editor, buffer, fs, writes, updates } = await mount()
    const before = await fs.stat(TEST_NOTE)
    const button = await vi.waitFor(() => {
      const found = document.querySelector<HTMLButtonElement>('[data-testid="probe"] button')
      if (found === null) throw new Error('not drawn yet')
      return found
    })
    await userEvent.click(button)
    await userEvent.click(button)
    expect(button.textContent).toBe('Responder 2')
    const field = document.querySelector<HTMLInputElement>('[data-testid="probe"] input')
    if (field === null) throw new Error('no field')
    await userEvent.click(field)
    await userEvent.keyboard('quatro{Enter}{Backspace}')
    expect(field.value).toBe('quatr')

    const toggle = editor.view.dom.querySelector<HTMLButtonElement>('.note-code-source')
    if (toggle === null) throw new Error('no toggle')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    await userEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(
      editor.view.dom.querySelector('.note-code pre')?.hasAttribute('data-source-hidden'),
    ).toBe(false)
    expect(document.querySelector('[data-testid="probe"]')).toBeNull()
    await userEvent.click(toggle)
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="probe"]')).not.toBeNull()
    })
    await settle(buffer)

    expect(updates()).toBe(0)
    expect(writes).toEqual([])
    expect(buffer.getState().unsaved).toBe(false)
    expect(await fs.stat(TEST_NOTE)).toEqual(before)
  })

  it('edits the source like any code block once it is shown', async () => {
    const { editor, buffer, fs } = await mount()
    const toggle = await vi.waitFor(() => {
      const found = editor.view.dom.querySelector<HTMLButtonElement>('.note-code-source')
      if (found === null) throw new Error('no toggle')
      return found
    })
    await userEvent.click(toggle)
    const code = editor.view.dom.querySelector('.note-code pre code')
    if (code === null) throw new Error('no code')
    // The caret at the end of the block's first line, then typing there.
    let end = -1
    editor.state.doc.descendants((node, pos) => {
      if (end === -1 && node.type.name === 'codeBlock') end = pos + 1 + 'id: q-1'.length
      return end === -1
    })
    editor.commands.focus()
    editor.commands.setTextSelection(end)
    await userEvent.keyboard('0')
    await settle(buffer)
    expect(await savedText(fs)).toContain('id: q-10\nquestion')
    expect((await savedText(fs)).replace('q-10', 'q-1')).toBe(FILE)
  })

  it('shows the source while the caret is in the block, so nothing is typed into hidden code', async () => {
    const { editor } = await mount()
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="probe"]')).not.toBeNull()
    })
    let inside = -1
    editor.state.doc.descendants((node, pos) => {
      if (inside === -1 && node.type.name === 'codeBlock') inside = pos + 2
      return inside === -1
    })
    editor.commands.focus()
    editor.commands.setTextSelection(inside)
    await vi.waitFor(() => {
      expect(
        editor.view.dom.querySelector('.note-code pre')?.hasAttribute('data-source-hidden'),
      ).toBe(false)
    })
    editor.commands.setTextSelection(1)
    await vi.waitFor(() => {
      expect(
        editor.view.dom.querySelector('.note-code pre')?.hasAttribute('data-source-hidden'),
      ).toBe(true)
    })
  })
})

describe('running an ordinary code block', () => {
  const CODE = [
    'Um bloco:',
    '',
    '```js',
    "console.log('oi')",
    "console.error('ops')",
    '```',
    '',
    '```text',
    'não roda',
    '```',
    '',
  ].join('\n')

  it('shows the output under the block, and the note stays as it was', async () => {
    const { editor, buffer, fs, writes, updates } = await mountEditor(
      createMemoryVaultFS(),
      CODE,
      testContext({ blocks: { quiz: Probe } }),
    )
    const before = await fs.stat(TEST_NOTE)
    const buttons = editor.view.dom.querySelectorAll<HTMLButtonElement>('.note-code-run')
    // Only the JavaScript block runs; the text block has no button.
    expect(buttons).toHaveLength(1)
    const run = buttons[0]
    if (run === undefined) throw new Error('no run button')
    await userEvent.click(run)
    const output = await vi.waitFor(
      () => {
        const found = editor.view.dom.querySelector('.note-code-output-text')
        if (found === null) throw new Error('no output yet')
        return found
      },
      { timeout: 15_000 },
    )
    expect(output.querySelector('[data-stream="stdout"]')?.textContent).toBe('oi\n')
    expect(output.querySelector('[data-stream="stderr"]')?.textContent).toBe('ops\n')
    const clear = editor.view.dom.querySelector<HTMLButtonElement>('.note-code-clear')
    if (clear === null) throw new Error('no clear')
    await userEvent.click(clear)
    expect(editor.view.dom.querySelector('.note-code-output')).toBeNull()
    await settle(buffer)
    expect(updates()).toBe(0)
    expect(writes).toEqual([])
    expect(buffer.getState().unsaved).toBe(false)
    expect(await fs.stat(TEST_NOTE)).toEqual(before)
  })
})
