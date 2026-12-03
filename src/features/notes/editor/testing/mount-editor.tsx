import type { Editor } from '@tiptap/core'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import type { Stat, VaultFS, VaultPath, WriteOptions } from '@/platform/types'
import { openNoteBuffer, type NoteBuffer } from '@/features/notes/buffer/note-buffer'
import type { NoteEditorContext } from '@/features/notes/editor/context'
import { NoteEditor } from '@/features/notes/editor/NoteEditor'

// Mounts the real note editor, as the app does, on a vault the test supplies (the in-memory one).
// For browser tests.

export const TEST_NOTE: VaultPath = 'notes/teste.md'

export function testContext(overrides: Partial<NoteEditorContext> = {}): NoteEditorContext {
  return {
    path: () => TEST_NOTE,
    links: {
      resolve: (target) =>
        target === 'Grafos' ? { path: 'notes/Grafos.md', ambiguous: false } : null,
      suggest: () => [],
      subscribe: () => () => undefined,
      whenLoaded: () => Promise.resolve(),
    },
    openNote: () => undefined,
    createLinkedNote: () => undefined,
    images: {
      acquire: () => Promise.reject(new Error('no images in this test')),
      release: () => undefined,
    },
    addAttachment: () => Promise.reject(new Error('no attachments in this test')),
    linkTextFor: (path) => path,
    announce: () => undefined,
    apple: false,
    ...overrides,
  }
}

export interface MountedEditor {
  editor: Editor
  buffer: NoteBuffer
  fs: VaultFS
  writes: string[]
  /** Calls of buffer.edit: real document changes handed over by the editor. */
  updates: () => number
  /** Renders the same editor again under another title, as a typed note's title arriving does. */
  retitle: (title: string) => void
  unmount: () => void
}

let root: Root | undefined

export function unmountEditor(): void {
  root?.unmount()
  root = undefined
  document.body.replaceChildren()
}

export async function mountEditor(
  base: VaultFS,
  file: string,
  context: NoteEditorContext = testContext(),
): Promise<MountedEditor> {
  await base.write(TEST_NOTE, file)
  const writes: string[] = []
  const fs: VaultFS = {
    list: (...args) => base.list(...args),
    stat: (...args) => base.stat(...args),
    readText: (...args) => base.readText(...args),
    readBytes: (...args) => base.readBytes(...args),
    rename: (...args) => base.rename(...args),
    remove: (...args) => base.remove(...args),
    watch: (...args) => base.watch(...args),
    write(path: string, data: string | Uint8Array, opts?: WriteOptions): Promise<Stat> {
      writes.push(typeof data === 'string' ? data : '<bytes>')
      return base.write(path, data, opts)
    },
  }
  const buffer = await openNoteBuffer(fs, TEST_NOTE, { drafts: null, saveDelayMs: 30 })
  let updates = 0
  const edit = buffer.edit.bind(buffer)
  buffer.edit = (doc) => {
    updates++
    edit(doc)
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  let editor: Editor | null = null
  const onEditor = (created: Editor | null) => {
    editor = created
  }
  const mounted = root
  const show = (title: string) => {
    mounted.render(
      <NoteEditor buffer={buffer} context={context} title={title} onEditor={onEditor} />,
    )
  }
  show('teste')
  const ready = await vi.waitFor(() => {
    if (editor === null) throw new Error('no editor yet')
    return editor
  })
  return {
    editor: ready,
    buffer,
    fs,
    writes,
    updates: () => updates,
    retitle: show,
    unmount: unmountEditor,
  }
}

/** Lets the debounce run out, then saves what is left. */
export async function settle(buffer: NoteBuffer): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 80))
  await buffer.flush()
}

export async function savedText(fs: VaultFS): Promise<string> {
  return (await fs.readText(TEST_NOTE)).text
}
