import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { EditorContent, useEditor } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { notesStrings } from '@/features/notes/strings'
import type { NoteBuffer } from '@/features/notes/buffer/note-buffer'
import type { NoteEditorContext } from './context'
import { noteEditorExtensions } from './extensions'
import { FormattingBar } from './FormattingBar'
import { TableBar } from './TableBar'
import { focusToolbar } from './Toolbar'

const text = notesStrings

export interface NoteEditorProps {
  buffer: NoteBuffer
  context: NoteEditorContext
  title: string
  /** False while a conflict or a missing file waits for a decision. */
  editable: boolean
  autoFocus?: boolean
  /** The editor instance, whenever a new one is made (for tests and focus). */
  onEditor?: (editor: Editor | null) => void
}

function tableElement(editor: Editor): HTMLElement | null {
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name !== 'table') continue
    const dom = editor.view.nodeDOM($from.before(depth))
    return dom instanceof HTMLElement ? dom : null
  }
  return null
}

/**
 * The editor of one open note. It shows the buffer's document and hands every real change of it
 * to the buffer; selection, focus and decorations are not changes. When the buffer replaces its
 * document from the file (a reload, "take theirs"), a new editor is made, keeping the cursor
 * where it was when it still fits.
 */
export function NoteEditor({
  buffer,
  context,
  title,
  editable,
  autoFocus = false,
  onEditor,
}: NoteEditorProps) {
  const view = useSyncExternalStore(buffer.subscribe, buffer.getView)
  const [contentError, setContentError] = useState<Error | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const selection = useRef<{ from: number; to: number } | null>(null)
  const extensions = useMemo(() => noteEditorExtensions(context), [context])
  // Edits are handed over only by an editor that loaded its document intact and may be edited.
  const accepting = useRef(false)

  const editor = useEditor(
    {
      extensions,
      content: buffer.getState().doc,
      enableContentCheck: true,
      editable: editable && contentError === null,
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      autofocus: false,
      editorProps: {
        attributes: {
          class: 'note-prose',
          'aria-label': text.note.editorLabel(title),
          'aria-multiline': 'true',
          spellcheck: 'true',
        },
        handleKeyDown: (_view, event) => {
          if (event.altKey && event.key === 'F10') {
            event.preventDefault()
            // The bar appears a moment after the selection changes; wait for it once.
            if (!focusToolbar(root.current)) {
              setTimeout(() => {
                focusToolbar(root.current)
              }, 200)
            }
            return true
          }
          return false
        },
      },
      onContentError: ({ editor: failed, error }) => {
        // The editor fell back to an empty document: never let it be edited or saved.
        accepting.current = false
        failed.setEditable(false, false)
        setContentError(error)
      },
      onCreate: ({ editor: created }) => {
        const last = selection.current
        if (last !== null && editable) {
          const size = created.state.doc.content.size
          created.commands.setTextSelection({
            from: Math.min(last.from, size),
            to: Math.min(last.to, size),
          })
        }
      },
      onSelectionUpdate: ({ editor: current }) => {
        selection.current = { from: current.state.selection.from, to: current.state.selection.to }
      },
      onUpdate: ({ editor: current, transaction, appendedTransactions }) => {
        const changed = transaction.docChanged || appendedTransactions.some((tr) => tr.docChanged)
        if (!changed || !accepting.current) return
        buffer.edit(current.getJSON())
      },
    },
    [buffer, view.revision],
  )

  useEffect(() => {
    accepting.current = contentError === null && editable
    editor.setEditable(editable && contentError === null, false)
  }, [editor, editable, contentError])

  useEffect(() => {
    onEditor?.(editor)
    return () => {
      onEditor?.(null)
    }
  }, [editor, onEditor])

  useEffect(() => {
    if (autoFocus && editable) editor.commands.focus('end', { scrollIntoView: false })
  }, [editor, autoFocus, editable])

  if (contentError !== null) {
    return (
      <div className="note-readonly">
        <p className="note-readonly-notice" role="status">
          {text.note.contentError}
        </p>
        <pre className="note-readonly-source">{buffer.getState().note.body}</pre>
      </div>
    )
  }

  return (
    <div ref={root} className="note-editor">
      <BubbleMenu
        editor={editor}
        pluginKey="noteFormattingBar"
        updateDelay={120}
        options={{ placement: 'top', offset: 8, flip: true, shift: { padding: 8 } }}
        shouldShow={({ editor: current, state, view: pmView }) => {
          const { selection: sel } = state
          if (!current.isEditable || sel.empty || sel instanceof NodeSelection) return false
          if (current.isActive('codeBlock')) return false
          const inBar = root.current?.querySelector('.note-bar')?.contains(document.activeElement)
          return pmView.hasFocus() || inBar === true
        }}
      >
        <FormattingBar editor={editor} apple={context.apple} />
      </BubbleMenu>
      <BubbleMenu
        editor={editor}
        pluginKey="noteTableBar"
        updateDelay={120}
        options={{ placement: 'top-start', offset: 8, flip: true, shift: { padding: 8 } }}
        getReferencedVirtualElement={() => {
          const table = tableElement(editor)
          return table === null
            ? null
            : { getBoundingClientRect: () => table.getBoundingClientRect() }
        }}
        shouldShow={({ editor: current, state, view: pmView }) => {
          if (!current.isEditable || !state.selection.empty) return false
          if (!current.isActive('table')) return false
          const inBar = root.current?.querySelector('.note-bar')?.contains(document.activeElement)
          return pmView.hasFocus() || inBar === true
        }}
      >
        <TableBar editor={editor} />
      </BubbleMenu>
      <EditorContent editor={editor} />
    </div>
  )
}
