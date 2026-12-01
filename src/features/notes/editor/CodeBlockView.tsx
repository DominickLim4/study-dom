import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { notesStrings } from '@/features/notes/strings'
import { CODE_LANGUAGES, languageEntry } from './highlight'

const text = notesStrings.editor.code

/**
 * A code block with its language picker. The picker writes the fence's language name; a name the
 * picker does not offer stays as written and is listed as its own option.
 */
export function CodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const language = typeof node.attrs['language'] === 'string' ? node.attrs['language'] : null
  const entry = languageEntry(language)
  const value = language ?? ''

  return (
    <NodeViewWrapper className="note-code" data-language={entry?.id ?? language ?? ''}>
      <div className="note-code-bar" contentEditable={false}>
        <select
          className="note-code-language"
          aria-label={text.language}
          value={value}
          disabled={!editor.isEditable}
          onChange={(event) => {
            const next = event.currentTarget.value
            updateAttributes({ language: next === '' ? null : next })
          }}
        >
          <option value="">{text.none}</option>
          {language !== null && entry === null ? (
            <option value={language}>{language}</option>
          ) : null}
          {CODE_LANGUAGES.map((option) => (
            <option key={option.id} value={entry?.id === option.id ? value : option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <pre spellCheck={false}>
        <NodeViewContent<'code'> as="code" />
      </pre>
    </NodeViewWrapper>
  )
}
