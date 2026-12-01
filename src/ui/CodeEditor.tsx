import { autocompletion, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language'
import { EditorState, Prec, type Extension } from '@codemirror/state'
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { useEffect, useLayoutEffect, useRef } from 'react'
import './code-editor.css'

// The app's code editor: CodeMirror 6. Never exported from '@/ui': it is heavy, so each screen that
// shows one loads this module on demand. Colours come from the app's tokens (CSS variables), so the
// light and dark themes follow the app without reconfiguring the editor. The text belongs to the
// caller: the editor reports each change and takes a new text only when `revision` changes.

/** The languages the editor highlights. */
export type CodeLang = 'js' | 'ts' | 'py'

/** Syntax colours by role; each is a CSS variable set per theme in problems.css. */
const highlight = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword],
    color: 'var(--code-keyword)',
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--code-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--code-number)' },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    color: 'var(--code-comment)',
    fontStyle: 'italic',
  },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.definition(tags.function(tags.variableName)),
    ],
    color: 'var(--code-function)',
  },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--code-type)' },
  { tag: [tags.definitionKeyword, tags.self], color: 'var(--code-keyword)' },
  { tag: tags.invalid, color: 'var(--negative)' },
])

const theme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--sheet)',
    color: 'var(--text)',
    fontSize: '13px',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-code)',
    // Every character as typed: '===' stays three characters when reading code.
    fontVariantLigatures: 'none',
    lineHeight: '20px',
    overflow: 'auto',
  },
  '.cm-content': { caretColor: 'var(--text)', padding: '8px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
    { backgroundColor: 'var(--code-selection)' },
  '.cm-gutters': {
    backgroundColor: 'var(--sheet)',
    color: 'var(--muted)',
    border: 'none',
    paddingLeft: '4px',
  },
  '.cm-activeLine': { backgroundColor: 'var(--code-active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
    backgroundColor: 'var(--code-bracket)',
    outline: 'none',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--raised)',
    color: 'var(--text)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--highlight)',
    color: 'var(--text)',
  },
})

function language(lang: CodeLang): Extension {
  switch (lang) {
    case 'js':
      return javascript()
    case 'ts':
      return javascript({ typescript: true })
    case 'py':
      return python()
  }
}

export interface CodeEditorProps {
  /** The text to show; taken again only when `revision` changes. */
  value: string
  revision: number
  lang: CodeLang
  label: string
  onChange: (text: string) => void
  /** Mod+Enter in the editor. */
  onRun: () => void
  className?: string
  /** Line numbers in the gutter (on by default). */
  lineNumbers?: boolean
}

export default function CodeEditor({
  value,
  revision,
  lang,
  label,
  onChange,
  onRun,
  className,
  lineNumbers: numbered = true,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  // The latest callbacks, read by the editor's listeners (made once).
  const handlers = useRef({ onChange, onRun })
  useLayoutEffect(() => {
    handlers.current = { onChange, onRun }
  })
  const replacing = useRef(false)

  useEffect(() => {
    const parent = host.current
    if (parent === null) return
    const editor = new EditorView({
      parent,
      state: EditorState.create({
        doc: value,
        extensions: [
          numbered ? [lineNumbers(), highlightActiveLineGutter()] : [],
          highlightActiveLine(),
          history(),
          drawSelection(),
          indentOnInput(),
          indentUnit.of(lang === 'py' ? '    ' : '  '),
          EditorState.tabSize.of(lang === 'py' ? 4 : 2),
          bracketMatching(),
          closeBrackets(),
          autocompletion({ activateOnTyping: false }),
          syntaxHighlighting(highlight),
          language(lang),
          theme,
          EditorView.contentAttributes.of({ 'aria-label': label }),
          Prec.highest(
            // Mod+Enter as the app announces it on every platform (Ctrl or ⌘), whichever
            // modifier the editor itself calls Mod.
            keymap.of(
              ['Mod-Enter', 'Ctrl-Enter', 'Meta-Enter'].map((key) => ({
                key,
                preventDefault: true,
                run: () => {
                  handlers.current.onRun()
                  return true
                },
              })),
            ),
          ),
          // Tab indents; Escape then Tab leaves the editor (CodeMirror's own escape hatch).
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !replacing.current) {
              handlers.current.onChange(update.state.doc.toString())
            }
          }),
        ],
      }),
    })
    view.current = editor
    return () => {
      editor.destroy()
      view.current = null
    }
    // Made once per mount: callers remount the editor for another file or language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The buffer was replaced from the file (another version taken, a recovered draft): show it,
  // keeping the cursor where it was as far as the new text allows.
  useEffect(() => {
    const editor = view.current
    if (editor === null) return
    const current = editor.state.doc.toString()
    if (current === value) return
    const head = Math.min(editor.state.selection.main.head, value.length)
    replacing.current = true
    try {
      editor.dispatch({
        changes: { from: 0, to: current.length, insert: value },
        selection: { anchor: head },
      })
    } finally {
      replacing.current = false
    }
    // Only a new revision brings a new text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision])

  return <div ref={host} className={['ui-code-editor', className].filter(Boolean).join(' ')} />
}
