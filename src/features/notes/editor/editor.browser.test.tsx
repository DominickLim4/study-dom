import { getSchema } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createMemoryVaultFS } from '@/platform/memory/memory'
import { splitFrontmatter } from '@/vault'
import { noteSchemaExtensions } from '@/features/notes/markdown/extensions'
import { openNote } from '@/features/notes/markdown/preserve'
import { loadCorpus } from '@/features/notes/markdown/testing/roundtrip'
import { noteEditorExtensions } from './extensions'
import { TEST_NOTE, mountEditor, settle, testContext, unmountEditor } from './testing/mount-editor'

// The codec met the real editor here for the first time: every corpus file is mounted in the
// editor the app uses, with its React views, plugins, keymaps and rules, to prove that opening
// and moving around a note never writes it, and that typing changes only the block typed in.

const PATH = TEST_NOTE
const corpus = Object.entries(loadCorpus()).sort(([a], [b]) => a.localeCompare(b))

afterEach(() => {
  unmountEditor()
})

const mount = (file: string) => mountEditor(createMemoryVaultFS(), file)
const context = () => testContext()

describe('the editor schema', () => {
  it('is the codec schema: same nodes, marks, content and attributes', () => {
    const codec = getSchema(noteSchemaExtensions())
    const editor = getSchema(noteEditorExtensions(context()))
    const describeSchema = (schema: typeof codec) => ({
      nodes: Object.fromEntries(
        Object.entries(schema.nodes).map(([name, type]) => [
          name,
          {
            content: type.spec.content ?? '',
            group: type.spec.group ?? '',
            marks: type.spec.marks ?? null,
            attrs: Object.keys(type.spec.attrs ?? {}).sort(),
            inline: type.isInline,
            atom: type.isAtom,
          },
        ]),
      ),
      marks: Object.fromEntries(
        Object.entries(schema.marks).map(([name, type]) => [
          name,
          {
            attrs: Object.keys(type.spec.attrs ?? {}).sort(),
            excludes: type.spec.excludes ?? null,
          },
        ]),
      ),
    })
    expect(describeSchema(editor)).toEqual(describeSchema(codec))
  })
})

describe('opening a note in the real editor writes nothing (restriction 11)', () => {
  it.each(corpus)('%s', async (_name, file) => {
    const { editor, buffer, fs, writes, updates } = await mount(file)
    const before = await fs.stat(PATH)

    // Focus, move, select and leave, as reading a note does; no key that edits.
    editor.view.focus()
    editor.commands.setTextSelection(1)
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(editor.view.dom)
    })
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowRight}{ArrowRight}{End}{Home}')
    await userEvent.keyboard('{Shift>}{ArrowDown}{ArrowDown}{/Shift}')
    editor.commands.selectAll()
    editor.commands.setTextSelection(1)
    editor.commands.focus('end')
    editor.view.dom.blur()
    await settle(buffer)

    expect(updates()).toBe(0)
    expect(writes).toEqual([])
    expect(buffer.getState().unsaved).toBe(false)
    expect(await fs.stat(PATH)).toEqual(before)
    expect((await fs.readText(PATH)).text).toBe(file)
  })
})

/** Where the block holding top-level node `index` sits in the body, in lines. */
function blockLines(body: string, index: number): { first: number; last: number } | null {
  const { snapshot } = openNote(body)
  if (snapshot.blocks === null) return null
  let offset = snapshot.leading.length
  let nodes = 0
  for (const block of snapshot.blocks) {
    if (index < nodes + block.keys.length) {
      const first = body.slice(0, offset).split('\n').length - 1
      return { first, last: first + block.text.split('\n').length - 1 }
    }
    nodes += block.keys.length
    offset += block.text.length + block.after.length
  }
  return null
}

const editable = corpus.filter(([, file]) => {
  const { body } = splitFrontmatter(file)
  return (openNote(body).doc.content ?? []).some(
    (node) =>
      node.type === 'paragraph' && (node.content ?? []).some((child) => child.type === 'text'),
  )
})

describe('typing one character changes only the lines of that block', () => {
  it('has most of the corpus to type in', () => {
    expect(editable.length).toBeGreaterThanOrEqual(20)
  })

  it.each(editable)('%s', async (_name, file) => {
    const { editor, buffer, fs } = await mount(file)
    const { frontmatterRaw, body } = splitFrontmatter(file)
    let target = -1
    let end = 0
    editor.state.doc.forEach((node, offset, index) => {
      if (target !== -1 || node.type.name !== 'paragraph') return
      const children = Array.from({ length: node.childCount }, (_, i) => node.child(i))
      if (!children.some((child) => child.isText)) return
      target = index
      end = offset + node.nodeSize - 1
    })
    expect(target).not.toBe(-1)

    editor.view.focus()
    editor.commands.setTextSelection(end)
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(editor.view.dom)
    })
    await userEvent.keyboard('Z')
    await settle(buffer)

    const saved = (await fs.readText(PATH)).text
    expect(saved.startsWith(frontmatterRaw ?? '')).toBe(true)
    const before = body.replace(/\n*$/, '\n').split('\n')
    const after = saved.slice((frontmatterRaw ?? '').length).split('\n')
    let top = 0
    while (top < before.length && before[top] === after[top]) top++
    let fromEnd = 0
    while (
      fromEnd < before.length - top &&
      before[before.length - 1 - fromEnd] === after[after.length - 1 - fromEnd]
    ) {
      fromEnd++
    }
    const lines = blockLines(body, target)
    expect(lines).not.toBeNull()
    expect(top).toBeGreaterThanOrEqual(lines?.first ?? 0)
    expect(before.length - 1 - fromEnd).toBeLessThanOrEqual(lines?.last ?? 0)
    expect(after.slice(top, after.length - fromEnd).join('\n')).toContain('Z')
  })
})
