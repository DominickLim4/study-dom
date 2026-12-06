import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import {
  Bold,
  Check,
  ChevronDown,
  Code,
  Heading,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  Link2Off,
  Pilcrow,
  SquareStack,
  Strikethrough,
} from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import {
  faceFamily,
  faceInfo,
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '@/ui'
import { FaceChoices } from '@/features/notes/FaceChoices'
import type { FacePart, NoteFaceControls } from '@/features/notes/faces'
import { notesStrings } from '@/features/notes/strings'
import { cardFromSelection, turnIntoCard, type CardRefusal } from './card-from-selection'
import { Toolbar, ToolButton } from './Toolbar'

const text = notesStrings.editor.bar

/** The sizes a block of the selection can have: text, or one of the three title levels. */
export const BLOCK_SIZES = ['paragraph', 'h1', 'h2', 'h3'] as const
export type BlockSize = (typeof BLOCK_SIZES)[number]

const SIZE_ICONS: Record<BlockSize, ReactNode> = {
  paragraph: <Pilcrow />,
  h1: <Heading1 />,
  h2: <Heading2 />,
  h3: <Heading3 />,
}

function sizeOf(name: string, level: unknown): BlockSize | null {
  if (name === 'paragraph') return 'paragraph'
  if (name !== 'heading') return null
  if (level === 1) return 'h1'
  if (level === 2) return 'h2'
  if (level === 3) return 'h3'
  return null
}

/**
 * The size of the blocks the selection touches, when they all have the same one of the four;
 * null when they differ or one is something else (a deeper heading, a code block).
 */
export function selectionSize(editor: Editor): BlockSize | null {
  const { from, to } = editor.state.selection
  let size: BlockSize | null | undefined
  editor.state.doc.nodesBetween(from, to, (node) => {
    if (size === null) return false
    if (!node.isTextblock) return true
    const level = node.attrs['level'] as unknown
    const own = sizeOf(node.type.name, level)
    size = size === undefined || size === own ? own : null
    return false
  })
  return size ?? null
}

/** Which part of the note the selection starts in: a title (levels 1 to 3) or the text. */
export function selectionPart(editor: Editor): FacePart {
  const { $from } = editor.state.selection
  const level = $from.parent.attrs['level'] as unknown
  return $from.parent.type.name === 'heading' && typeof level === 'number' && level <= 3
    ? 'title'
    : 'text'
}

/** Gives the blocks of the selection `size`; the slash menu's commands, on the selection. */
export function setBlockSize(editor: Editor, size: BlockSize): boolean {
  const chain = editor.chain()
  if (size === 'paragraph') return chain.setNode('paragraph').run()
  return chain.setNode('heading', { level: Number(size.slice(1)) }).run()
}

function canSetBlockSize(editor: Editor, size: BlockSize): boolean {
  const can = editor.can()
  if (size === 'paragraph') return can.setNode('paragraph')
  return can.setNode('heading', { level: Number(size.slice(1)) })
}

/**
 * A menu button of the bar: it opens inside the bar (so the bar knows the focus is still its
 * own) above the selection when there is room.
 */
function BarMenu({
  container,
  label,
  className,
  trigger,
  onCloseAutoFocus,
  children,
}: {
  container: HTMLElement | null
  label: string
  className?: string
  trigger: ReactNode
  onCloseAutoFocus: (event: Event) => void
  children: ReactNode
}) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" className="note-tool note-tool-menu" aria-label={label} title={label}>
          {trigger}
          <ChevronDown className="note-tool-chevron" aria-hidden="true" />
        </button>
      </MenuTrigger>
      <MenuContent
        container={container}
        side="top"
        {...(className === undefined ? {} : { className })}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {children}
      </MenuContent>
    </Menu>
  )
}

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

export interface FormattingBarProps {
  editor: Editor
  apple: boolean
  /** The note's faces; without them the bar offers no font. */
  faces?: NoteFaceControls
  /** Narrow pane or phone: the menu buttons show an icon instead of their current value. */
  compact?: boolean
  /** Says what "Virar cartão" did, or why it could not. */
  announce?: (message: string, tone?: 'positive' | 'negative') => void
}

/**
 * Turns the selection into a review card (see card-from-selection.ts) in one transaction, so one
 * undo takes it back; the keys stay in the text. Returns why it could not, or null.
 */
export function turnSelectionIntoCard(editor: Editor): CardRefusal | null {
  const card = cardFromSelection(editor.state)
  if (!card.ok) return card.reason
  const tr = turnIntoCard(editor.state)
  if (tr === null) return 'long'
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.focus()
  return null
}

/**
 * Bold, italic, strike, code and link for the selected text, then the size of the selected blocks
 * (text or a title level) and the font of the part of the note the selection is in (titles or
 * text, for the whole note). Editing a link's address forgets how it was written (reference or bare
 * address), so it is saved as an ordinary link to the new address.
 */
export function FormattingBar({
  editor,
  apple,
  faces,
  compact = false,
  announce,
}: FormattingBarProps) {
  const [bar, setBar] = useState<HTMLDivElement | null>(null)
  // After a choice in one of the bar's menus the keys go back to the text; after Escape, to the
  // menu's button.
  const chose = useRef(false)
  const backToText = (event: Event) => {
    if (!chose.current) return
    chose.current = false
    event.preventDefault()
    editor.commands.focus()
  }
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      size: selectionSize(current),
      part: selectionPart(current),
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      strike: current.isActive('strike'),
      code: current.isActive('code'),
      link: current.isActive('link'),
      href: current.getAttributes('link')['href'] as string | undefined,
      // Only while the bar is shown, so typing never pays for it.
      cardRefusal: current.state.selection.empty
        ? ('empty' as const)
        : ((result) => (result.ok ? null : result.reason))(cardFromSelection(current.state)),
    }),
  })
  const [editingLink, setEditingLink] = useState(false)
  const [address, setAddress] = useState('')
  const inputId = useId()
  const cardReasonId = useId()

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

  const sizeName = state.size === null ? text.sizeMixed : text.sizes[state.size]
  const part = state.part
  const face = faces === undefined ? null : (faces.chosen[part] ?? faces.defaults[part])

  return (
    <Toolbar editor={editor} label={text.label} className="note-bar" ref={setBar}>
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
      <span className="note-toolbar-divider" aria-hidden="true" />
      <BarMenu
        container={bar}
        label={text.size(sizeName)}
        onCloseAutoFocus={backToText}
        trigger={
          compact ? (
            state.size === null ? (
              <Heading />
            ) : (
              SIZE_ICONS[state.size]
            )
          ) : (
            <span className="note-tool-value">{sizeName}</span>
          )
        }
      >
        <MenuRadioGroup<BlockSize | ''>
          value={state.size ?? ''}
          values={BLOCK_SIZES}
          onValueChange={(size) => {
            if (size === '') return
            chose.current = true
            setBlockSize(editor, size)
          }}
        >
          {BLOCK_SIZES.map((size) => (
            <MenuRadioItem
              key={size}
              value={size}
              // The current size is a choice too (it changes nothing); another the block cannot
              // take (a list item's first line cannot be a title) is not offered.
              disabled={size !== state.size && !canSetBlockSize(editor, size)}
            >
              <span className="note-size-option" data-size={size}>
                {text.sizes[size]}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </BarMenu>
      {faces === undefined || face === null ? null : (
        <BarMenu
          container={bar}
          className="note-faces-menu"
          label={notesStrings.faces.trigger[part](faceInfo(face).name)}
          onCloseAutoFocus={backToText}
          trigger={
            <span className="note-tool-value" style={{ fontFamily: faceFamily(face) }}>
              {compact ? 'Aa' : faceInfo(face).name}
            </span>
          }
        >
          <FaceChoices
            part={part}
            controls={{
              ...faces,
              pick: (which, picked) => {
                chose.current = true
                faces.pick(which, picked)
              },
            }}
          />
        </BarMenu>
      )}
      <span className="note-toolbar-divider" aria-hidden="true" />
      <button
        type="button"
        className="note-tool note-tool-card"
        data-compact={compact || undefined}
        aria-label={text.card}
        // Refused, the button stays reachable (by the arrows, by a screen reader) and says why.
        aria-disabled={state.cardRefusal === null ? undefined : true}
        aria-describedby={state.cardRefusal === null ? undefined : cardReasonId}
        title={state.cardRefusal === null ? text.card : text.cardRefused[state.cardRefusal]}
        onClick={() => {
          const refusal = turnSelectionIntoCard(editor)
          if (refusal === null) announce?.(text.cardMade, 'positive')
          else announce?.(text.cardRefused[refusal], 'negative')
        }}
      >
        <SquareStack aria-hidden="true" />
        {compact ? null : <span className="note-tool-value">{text.card}</span>}
      </button>
      {state.cardRefusal === null ? null : (
        <span id={cardReasonId} className="ui-visually-hidden">
          {text.cardRefused[state.cardRefusal]}
        </span>
      )}
    </Toolbar>
  )
}
