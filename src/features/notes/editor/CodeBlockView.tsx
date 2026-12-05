import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Code2 } from 'lucide-react'
import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { notesStrings } from '@/features/notes/strings'
import type { FencedBlockRenderers, FencedBlockSource, NoteEditorContext } from './context'
import { FENCED_RENDER_ATTRIBUTE } from './fenced'
import { CODE_LANGUAGES, languageEntry } from './highlight'
import { RunButton, ScriptOutput, runnableLang, useScriptRun } from './ScriptRun'

const text = notesStrings.editor.code

function LanguagePicker({
  language,
  editable,
  onChange,
}: {
  language: string | null
  editable: boolean
  onChange: (language: string | null) => void
}) {
  const entry = languageEntry(language)
  const value = language ?? ''
  return (
    <select
      className="note-code-language"
      aria-label={text.language}
      value={value}
      disabled={!editable}
      onChange={(event) => {
        const next = event.currentTarget.value
        onChange(next === '' ? null : next)
      }}
    >
      <option value="">{text.none}</option>
      {language !== null && entry === null ? <option value={language}>{language}</option> : null}
      {CODE_LANGUAGES.map((option) => (
        <option key={option.id} value={entry?.id === option.id ? value : option.id}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

/** A component that fails to draw a block shows the block's code instead of breaking the note. */
class RenderBoundary extends Component<
  { source: string; children: ReactNode },
  { failed: string | null }
> {
  override state: { failed: string | null } = { failed: null }

  static getDerivedStateFromError(): { failed: string } {
    return { failed: 'failed' }
  }

  override componentDidUpdate(previous: { source: string }) {
    if (previous.source !== this.props.source && this.state.failed !== null) {
      this.setState({ failed: null })
    }
  }

  override render() {
    if (this.state.failed === null) return this.props.children
    return (
      <div className="note-code-render-failed">
        <p>{text.renderFailed}</p>
        <pre>{this.props.source}</pre>
      </div>
    )
  }
}

/** The blocks before `pos` whose language has a component, and whether `pos` is at the top. */
function surroundings(
  doc: ProseMirrorNode,
  pos: number,
  blocks: FencedBlockRenderers,
): { earlier: FencedBlockSource[]; topLevel: boolean } {
  const earlier: FencedBlockSource[] = []
  doc.nodesBetween(0, Math.min(pos, doc.content.size), (node, at) => {
    if (at >= pos) return false
    if (node.type.name !== 'codeBlock') return true
    const language: unknown = node.attrs['language']
    if (typeof language === 'string' && Object.hasOwn(blocks, language)) {
      earlier.push({ language, source: node.textContent })
    }
    return false
  })
  const topLevel = doc.resolve(Math.min(pos, doc.content.size)).depth === 0
  return { earlier, topLevel }
}

/** Whether the editor has the keyboard and its selection is inside the node at `pos`. */
function useCaretInside(editor: Editor, getPos: () => number | undefined, size: number): boolean {
  const [inside, setInside] = useState(false)
  useEffect(() => {
    const check = () => {
      const pos = getPos()
      if (pos === undefined || !editor.isFocused) {
        setInside(false)
        return
      }
      const { from, to } = editor.state.selection
      setInside(from > pos && to < pos + size)
    }
    check()
    editor.on('selectionUpdate', check)
    editor.on('focus', check)
    editor.on('blur', check)
    return () => {
      editor.off('selectionUpdate', check)
      editor.off('focus', check)
      editor.off('blur', check)
    }
  }, [editor, getPos, size])
  return inside
}

/**
 * A fenced block whose language has a registered component: the component, with a toggle that
 * shows the code for editing. The code also shows while the caret is in it (moved there with the
 * keyboard), so nothing is ever typed into a hidden block.
 */
function RenderedBlock({
  node,
  editor,
  getPos,
  updateAttributes,
  context,
  language,
}: ReactNodeViewProps & { context: NoteEditorContext; language: string }) {
  const blocks = context.blocks ?? {}
  const Renderer = blocks[language]
  const [wanted, setWanted] = useState(false)
  const caretInside = useCaretInside(editor, getPos, node.nodeSize)
  const showSource = wanted || caretInside
  const source = node.textContent
  const pos = getPos()
  const { earlier, topLevel } =
    pos === undefined
      ? { earlier: [], topLevel: true }
      : surroundings(editor.state.doc, pos, blocks)

  const toggle = () => {
    if (showSource && caretInside) {
      // Hiding the code moves the caret out of it; the document stays as it is.
      const at = getPos()
      if (at !== undefined) {
        editor.commands.setTextSelection(
          Math.min(at + node.nodeSize, editor.state.doc.content.size),
        )
      }
    }
    setWanted(!showSource)
  }

  return (
    <NodeViewWrapper
      className="note-code"
      data-language={language}
      data-rendered={showSource ? undefined : ''}
    >
      <div className="note-code-bar" contentEditable={false}>
        {showSource ? (
          <LanguagePicker
            language={language}
            editable={editor.isEditable}
            onChange={(next) => {
              updateAttributes({ language: next })
            }}
          />
        ) : null}
        <button
          type="button"
          className="note-code-source"
          aria-pressed={showSource}
          title={showSource ? text.hideSource : text.showSource}
          onClick={toggle}
        >
          <Code2 aria-hidden="true" />
          <span>{showSource ? text.hideSource : text.showSource}</span>
        </button>
      </div>
      {showSource || Renderer === undefined ? null : (
        <div
          className="note-code-render"
          contentEditable={false}
          {...{ [FENCED_RENDER_ATTRIBUTE]: '' }}
        >
          <RenderBoundary source={source}>
            <Suspense fallback={<p className="note-code-render-loading">{text.rendering}</p>}>
              <Renderer
                language={language}
                source={source}
                path={context.path()}
                topLevel={topLevel}
                earlier={earlier}
                {...(editor.isEditable
                  ? {
                      replaceSource: (next: string) => {
                        const at = getPos()
                        if (at === undefined || editor.isDestroyed) return
                        const current = editor.state.doc.nodeAt(at)
                        if (current?.type.name !== 'codeBlock') return
                        // The block's text only, as one step of the editor's undo history.
                        const from = at + 1
                        const to = at + current.nodeSize - 1
                        const tr = editor.state.tr
                        if (next === '') tr.delete(from, to)
                        else tr.replaceWith(from, to, editor.state.schema.text(next))
                        editor.view.dispatch(tr)
                      },
                    }
                  : {})}
              />
            </Suspense>
          </RenderBoundary>
        </div>
      )}
      {/* Hidden from sight, not from layout: the editor can still place its caret there the
          moment a block is inserted, before this view shows the source. */}
      <pre
        spellCheck={false}
        data-source-hidden={showSource ? undefined : ''}
        aria-hidden={showSource ? undefined : true}
      >
        <NodeViewContent<'code'> as="code" />
      </pre>
    </NodeViewWrapper>
  )
}

/**
 * A code block with its language picker. The picker writes the fence's language name; a name the
 * picker does not offer stays as written and is listed as its own option. A block whose language
 * has a component given by the app is drawn by it (see RenderedBlock).
 */
export function CodeBlockView(props: ReactNodeViewProps & { context: NoteEditorContext }) {
  const { node, context } = props
  const language = typeof node.attrs['language'] === 'string' ? node.attrs['language'] : null
  if (
    language !== null &&
    context.blocks !== undefined &&
    Object.hasOwn(context.blocks, language)
  ) {
    return <RenderedBlock {...props} language={language} />
  }
  return <PlainBlock {...props} language={language} />
}

/** A code block shown as code; one in JavaScript, TypeScript or Python can also run. */
function PlainBlock({
  node,
  updateAttributes,
  editor,
  language,
}: ReactNodeViewProps & { language: string | null }) {
  const entry = languageEntry(language)
  const lang = runnableLang(language)
  // The block's text when "Executar" is pressed, not when the view was drawn.
  const latest = useRef(node)
  useLayoutEffect(() => {
    latest.current = node
  })
  const code = useCallback(() => latest.current.textContent, [])
  const { view, run, stop, clear } = useScriptRun(lang, code)

  return (
    <NodeViewWrapper className="note-code" data-language={entry?.id ?? language ?? ''}>
      <div className="note-code-bar" contentEditable={false}>
        <LanguagePicker
          language={language}
          editable={editor.isEditable}
          onChange={(next) => {
            updateAttributes({ language: next })
          }}
        />
        {lang === null ? null : (
          <RunButton
            view={view}
            onRun={() => {
              void run()
            }}
            onStop={stop}
          />
        )}
      </div>
      <pre spellCheck={false}>
        <NodeViewContent<'code'> as="code" />
      </pre>
      {lang === null ? null : <ScriptOutput view={view} onClear={clear} />}
    </NodeViewWrapper>
  )
}
