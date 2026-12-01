import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Columns2,
  Rows2,
  Trash2,
} from 'lucide-react'
import { notesStrings } from '@/features/notes/strings'
import { Toolbar, ToolButton } from './Toolbar'

const text = notesStrings.editor.table

/** Row and column actions for the table the cursor is in. The header row stays: Markdown needs it. */
export function TableBar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      inHeader: current.isActive('tableHeader'),
      canAddRowBefore: current.can().addRowBefore(),
      canDeleteRow: current.can().deleteRow(),
      canDeleteColumn: current.can().deleteColumn(),
    }),
  })
  const run = (action: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => {
    action(editor.chain().focus()).run()
  }

  return (
    <Toolbar editor={editor} label={text.label} className="note-bar">
      <ToolButton
        label={text.rowAbove}
        icon={<BetweenHorizontalStart />}
        disabled={state.inHeader || !state.canAddRowBefore}
        onClick={() => {
          run((chain) => chain.addRowBefore())
        }}
      />
      <ToolButton
        label={text.rowBelow}
        icon={<BetweenHorizontalEnd />}
        onClick={() => {
          run((chain) => chain.addRowAfter())
        }}
      />
      <ToolButton
        label={text.columnBefore}
        icon={<BetweenVerticalStart />}
        onClick={() => {
          run((chain) => chain.addColumnBefore())
        }}
      />
      <ToolButton
        label={text.columnAfter}
        icon={<BetweenVerticalEnd />}
        onClick={() => {
          run((chain) => chain.addColumnAfter())
        }}
      />
      <span className="note-toolbar-divider" aria-hidden="true" />
      <ToolButton
        label={text.deleteRow}
        icon={<Rows2 />}
        disabled={state.inHeader || !state.canDeleteRow}
        onClick={() => {
          run((chain) => chain.deleteRow())
        }}
      />
      <ToolButton
        label={text.deleteColumn}
        icon={<Columns2 />}
        disabled={!state.canDeleteColumn}
        onClick={() => {
          run((chain) => chain.deleteColumn())
        }}
      />
      <ToolButton
        label={text.deleteTable}
        icon={<Trash2 />}
        onClick={() => {
          run((chain) => chain.deleteTable())
        }}
      />
    </Toolbar>
  )
}
