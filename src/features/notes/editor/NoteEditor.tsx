import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { EditorContent, useEditor } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { notesStrings } from '@/features/notes/strings'
import type { NoteBuffer } from '@/features/notes/buffer/note-buffer'
import type { NoteFaceControls } from '@/features/notes/faces'
import type { NoteEditorContext } from './context'
import { noteEditorExtensions } from './extensions'
import { taskPosition } from './task-position'
import { revealPosition, type RevealTarget } from './reveal-position'
import { FormattingBar } from './FormattingBar'
import { TableBar } from './TableBar'
import { focusToolbar } from './Toolbar'

const text = notesStrings

export interface NoteEditorProps {
  buffer: NoteBuffer
  context: NoteEditorContext
  title: string
  /**
   * Takes the keyboard focus once made: at the end of the note, or on the task written at a line
   * of the body (scrolled into view).
   */
  autoFocus?: boolean | { taskLine: number } | { reveal: RevealTarget }
  /** The editor instance, whenever a new one is made (for tests and focus). */
  onEditor?: (editor: Editor | null) => void
  /** The note's faces, offered in the selection's bar. */
  faces?: NoteFaceControls
  /**
   * The formatting bar over a selection. Off where a fixed toolbar does its work (the writer), so
   * the two never offer the same buttons at once; the table's bar stays (it is only there).
   */
  selectionBar?: boolean
  /** Where Alt+F10 takes the keyboard: a fixed toolbar outside the editor; else the bubble's. */
  toolbar?: RefObject<HTMLElement | null>
}

/** Below this width of the text (a narrow pane, a phone) the bar's menus show icons. */
const COMPACT_BAR_WIDTH = 560

function useCompact(ref: RefObject<HTMLElement | null>): boolean {
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    const measure = () => {
      const width = element.getBoundingClientRect().width
      if (width > 0) setCompact(width < COMPACT_BAR_WIDTH)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [ref])
  return compact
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
 * to the buffer; selection, focus and decorations are not changes. It stays editable whatever the
 * save state (a conflict or a missing file only stops saving), so no keystroke is refused. When
 * the buffer replaces its document from the file (a reload, "take theirs"), a new editor is made,
 * keeping the cursor where it was when it still fits, and the keyboard focus if it had it.
 */
export function NoteEditor({
  buffer,
  context,
  title,
  autoFocus = false,
  onEditor,
  faces,
  selectionBar = true,
  toolbar,
}: NoteEditorProps) {
  const view = useSyncExternalStore(buffer.subscribe, buffer.getView)
  // A document the editor could not load, for the revision it came with: a later version of the
  // file gets a fresh try.
  const [contentError, setContentError] = useState<{ revision: number; error: Error } | null>(null)
  const failed = contentError !== null && contentError.revision === view.revision
  const editable = !failed
  const root = useRef<HTMLDivElement>(null)
  const compact = useCompact(root)
  const readonly = useRef<HTMLPreElement>(null)
  const selection = useRef<{ from: number; to: number } | null>(null)
  // Whether the editor holds the keyboard focus. A replaced editor's DOM leaves without a blur, so
  // this still says so when the next one is made.
  const focused = useRef(false)
  const extensions = useMemo(() => noteEditorExtensions(context), [context])
  // Edits are handed over only by an editor that loaded its document intact.
  const accepting = useRef(false)

  const editor = useEditor(
    {
      extensions,
      content: buffer.getState().doc,
      enableContentCheck: true,
      // Pasted Markdown is read by the codec (markdown-paste.ts); the marks' own paste rules
      // would turn asterisks in literal text into emphasis. Only links between notes keep one.
      enablePasteRules: ['wikiLinkRules'],
      editable,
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
        // Under a fixed toolbar, the caret is kept in sight below it, not behind it.
        ...(toolbar === undefined
          ? {}
          : {
              scrollMargin: { top: 80, bottom: 24, left: 5, right: 5 },
              scrollThreshold: { top: 80, bottom: 24, left: 0, right: 0 },
            }),
        handleKeyDown: (_view, event) => {
          if (event.altKey && event.key === 'F10') {
            event.preventDefault()
            if (toolbar !== undefined) {
              toolbar.current
                ?.querySelector<HTMLElement>('[role="toolbar"] [tabindex="0"]')
                ?.focus()
              return true
            }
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
      onContentError: ({ editor: broken, error }) => {
        // The editor fell back to an empty document: never let it be edited or saved.
        accepting.current = false
        broken.setEditable(false, false)
        setContentError({ revision: view.revision, error })
      },
      onCreate: ({ editor: created }) => {
        if (!created.isEditable) return
        const last = selection.current
        if (last !== null) {
          const size = created.state.doc.content.size
          created.commands.setTextSelection({
            from: Math.min(last.from, size),
            to: Math.min(last.to, size),
          })
        }
        // Typing goes on in the new document; the keys are not left to fall on the page.
        if (focused.current && created.view.dom.isConnected) created.view.focus()
      },
      onFocus: () => {
        focused.current = true
      },
      onBlur: () => {
        focused.current = false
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
    accepting.current = editable
    editor.setEditable(editable, false)
  }, [editor, editable])

  // The editor's options are read when it is made (a new one only for a new document), so its
  // name follows the note's title here: a typed note's title can arrive after the editor.
  const label = text.note.editorLabel(title)
  useEffect(() => {
    if (editor.isDestroyed) return
    const props = editor.options.editorProps
    if (props.attributes instanceof Function) return
    if (props.attributes?.['aria-label'] === label) return
    editor.setOptions({
      editorProps: { ...props, attributes: { ...props.attributes, 'aria-label': label } },
    })
  }, [editor, label])

  // An editor that had the focus and could not load the new version hands it to the read-only
  // text in its place, not to the page.
  useEffect(() => {
    if (failed && focused.current) readonly.current?.focus()
  }, [failed])

  useEffect(() => {
    onEditor?.(editor)
    return () => {
      onEditor?.(null)
    }
  }, [editor, onEditor])

  useEffect(() => {
    if (autoFocus === false || !editable) return
    if (typeof autoFocus === 'object' && 'reveal' in autoFocus) {
      // A place the vault's health pointed at: the link or the card block, selected and centred.
      const found = revealPosition(editor.state.doc, buffer.mine(), autoFocus.reveal)
      if (found === null) {
        editor.commands.focus('start', { scrollIntoView: false })
        return
      }
      editor.chain().setNodeSelection(found).focus(null, { scrollIntoView: false }).run()
      const dom = editor.view.nodeDOM(found)
      const element = dom instanceof Element ? dom : (dom?.parentElement ?? null)
      element?.scrollIntoView({ block: 'center' })
      return
    }
    const at =
      autoFocus === true ? null : taskPosition(editor.state.doc, buffer.mine(), autoFocus.taskLine)
    if (at === null) {
      editor.commands.focus('end', { scrollIntoView: false })
      return
    }
    editor.chain().setTextSelection(at).focus(null, { scrollIntoView: false }).run()
    const { node } = editor.view.domAtPos(at)
    const element = node instanceof Element ? node : node.parentElement
    element?.scrollIntoView({ block: 'center' })
  }, [editor, autoFocus, editable, buffer])

  if (failed) {
    return (
      <div className="note-readonly">
        <p className="note-readonly-notice" role="status">
          {text.note.contentError}
        </p>
        <pre
          ref={readonly}
          className="note-readonly-source"
          tabIndex={0}
          aria-label={text.note.editorLabel(title)}
          aria-readonly="true"
          onFocus={() => {
            focused.current = true
          }}
          onBlur={() => {
            focused.current = false
          }}
        >
          {buffer.getState().note.body}
        </pre>
      </div>
    )
  }

  return (
    <div ref={root} className="note-editor">
      {selectionBar ? (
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
          <FormattingBar
            editor={editor}
            apple={context.apple}
            compact={compact}
            announce={(message, tone) => {
              context.announce(message, tone)
            }}
            {...(faces === undefined ? {} : { faces })}
          />
        </BubbleMenu>
      ) : null}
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
