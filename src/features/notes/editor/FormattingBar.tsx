import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { Bold, Check, Code, Italic, Link2, Link2Off, Strikethrough } from 'lucide-react'
import { useId, useState } from 'react'
import { notesStrings } from '@/features/notes/strings'
import { Toolbar, ToolButton } from './Toolbar'

const text = notesStrings.editor.bar

export function shortcutLabel(shortcut: string, apple: boolean): string {
  const parts = shortcut.split('+')
  const key = parts.pop() ?? ''
  if (apple) {
    const symbols: Record<string, string> = { Mod: '⌘', Shift: '⇧', Alt: '⌥' }
    return parts.map((part) => symbols[part] ?? part).join('') + key
  }
  return [...parts.map((part) => (part === 'Mod' ? 'Ctrl' : part)), key].join('+')
}

/**
 * Points the link at the selection to `address` (an empty address removes it). The new address
 * is written as an ordinary link: how the old one was written (a reference to a definition, a
 * bare address) no longer applies, so `reference` and `autolink` are cleared.
 */
export function setLinkAddress(editor: Editor, address: string): void {
  const href = address.trim()
  const chain = editor.chain().focus().extendMarkRange('link')
  if (href === '') chain.unsetLink().run()
  else chain.setLink({ href, autolink: null, reference: null } as { href: string }).run()
}

/**
 * Bold, italic, strike, code and link for the selected text. Editing a link's address forgets how
 * it was written (reference or bare address), so it is saved as an ordinary link to the new address.
 */
export function FormattingBar({ editor, apple }: { editor: Editor; apple: boolean }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      strike: current.isActive('strike'),
      code: current.isActive('code'),
      link: current.isActive('link'),
      href: current.getAttributes('link')['href'] as string | undefined,
    }),
  })
  const [editingLink, setEditingLink] = useState(false)
  const [address, setAddress] = useState('')
  const inputId = useId()

  const applyLink = () => {
    setLinkAddress(editor, address)
    setEditingLink(false)
  }

  if (editingLink) {
    return (
      <Toolbar editor={editor} label={text.label} className="note-bar">
        <label className="ui-visually-hidden" htmlFor={inputId}>
          {text.linkAddress}
        </label>
        <input
          id={inputId}
          className="note-link-input"
          type="url"
          inputMode="url"
          placeholder="https://"
          value={address}
          autoFocus
          onChange={(event) => {
            setAddress(event.currentTarget.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              applyLink()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              setEditingLink(false)
              editor.commands.focus()
            }
          }}
        />
        <ToolButton label={text.linkApply} icon={<Check />} onClick={applyLink} />
        {state.link ? (
          <ToolButton
            label={text.linkRemove}
            icon={<Link2Off />}
            onClick={() => {
              editor.chain().focus().extendMarkRange('link').unsetLink().run()
              setEditingLink(false)
            }}
          />
        ) : null}
      </Toolbar>
    )
  }

  return (
    <Toolbar editor={editor} label={text.label} className="note-bar">
      <ToolButton
        label={text.bold}
        shortcut={shortcutLabel('Mod+B', apple)}
        icon={<Bold />}
        active={state.bold}
        onClick={() => editor.chain().focus().toggleBold().run()}
      />
      <ToolButton
        label={text.italic}
        shortcut={shortcutLabel('Mod+I', apple)}
        icon={<Italic />}
        active={state.italic}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      />
      <ToolButton
        label={text.strike}
        shortcut={shortcutLabel('Mod+Shift+S', apple)}
        icon={<Strikethrough />}
        active={state.strike}
        onClick={() => editor.chain().focus().toggleStrike().run()}
      />
      <ToolButton
        label={text.code}
        shortcut={shortcutLabel('Mod+E', apple)}
        icon={<Code />}
        active={state.code}
        onClick={() => editor.chain().focus().toggleCode().run()}
      />
      <span className="note-toolbar-divider" aria-hidden="true" />
      <ToolButton
        label={text.link}
        icon={<Link2 />}
        active={state.link}
        onClick={() => {
          setAddress(state.href ?? '')
          setEditingLink(true)
        }}
      />
    </Toolbar>
  )
}
