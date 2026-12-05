import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { useEditorState } from '@tiptap/react'
import {
  Bold,
  Check,
  ChevronDown,
  Code,
  Ellipsis,
  Heading,
  Heading1,
  Heading2,
  Heading3,
  Image,
  Italic,
  Link2,
  Link2Off,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Table,
  Undo2,
  X,
} from 'lucide-react'
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '@/ui'
import {
  BLOCK_SIZES,
  selectionSize,
  setBlockSize,
  setLinkAddress,
  shortcutLabel,
  type BlockSize,
} from '@/features/notes/editor/FormattingBar'
import { writerStrings } from './strings'

const text = writerStrings

/** What a tool added by the app (an activity) can do with the text, and how it should look. */
export interface WriterControls {
  /** Puts a fenced block of `language` with `source` at the caret, as one edit. */
  insertBlock: (language: string, source: string) => void
  /** Gives the keyboard back to the text. */
  focusText: () => void
  /** The bar is narrow: show an icon with the name, not the name. */
  compact: boolean
  /** Spread on the tool's button: it joins the bar's arrow-key order. */
  toolProps: { 'data-tool': string }
}

const SIZE_ICONS: Record<BlockSize, ReactNode> = {
  paragraph: <Pilcrow />,
  h1: <Heading1 />,
  h2: <Heading2 />,
  h3: <Heading3 />,
}

/** Which tools fold into "Mais" first as the bar narrows: 3 first, then 2, then 1; 0 never. */
interface Tool {
  id: string
  label: string
  icon: ReactNode
  shortcut?: string
  /** Pressed state; undefined for a plain action. */
  active?: boolean | undefined
  disabled?: boolean | undefined
  fold: 0 | 1 | 2 | 3
  /** A divider goes before it in the bar. */
  group?: boolean
  run: () => void
}

/** Widths the bar is laid out with (each tool is 32px plus its gap). */
const TOOL = 34
const DIVIDER = 9
const MORE = 34
const LEVEL = { wide: 104, compact: 52 }
const SLOT = { wide: 100, compact: 52 }
/** Below this width the menus of the bar show an icon. */
const COMPACT_WIDTH = 560

function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    const measure = () => {
      setWidth(Math.round(element.getBoundingClientRect().width))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [ref])
  return width
}

/** The fold level the bar needs at `width`: tools with a fold at or above it go into "Mais". */
export function foldLevel(tools: readonly Tool[], width: number, compact: boolean, slot: boolean) {
  const fixed =
    (compact ? LEVEL.compact : LEVEL.wide) + (slot ? (compact ? SLOT.compact : SLOT.wide) : 0) + 16
  for (const level of [4, 3, 2, 1] as const) {
    const shown = tools.filter((tool) => tool.fold === 0 || tool.fold < level)
    const dividers = shown.filter((tool) => tool.group === true).length
    const needed =
      fixed + shown.length * TOOL + dividers * DIVIDER + (shown.length < tools.length ? MORE : 0)
    if (width === 0 || needed <= width) return level
  }
  return 1
}

/**
 * Gives the text the keyboard with its caret in place, at once. Tiptap's focus() focuses Safari's
 * editor at once but puts the caret back a frame later; after a menu changed the line (a heading),
 * keys typed in that frame went where the browser had left the caret: after the line, in a new
 * paragraph. ProseMirror's own focus() does both together.
 */
export function focusText(editor: Editor): void {
  if (!editor.isDestroyed) editor.view.focus()
}

function isLinkAddress(value: string): boolean {
  const href = value.trim()
  if (href === '') return true
  if (/^mailto:[^\s@]+@[^\s@]+$/iu.test(href)) return true
  try {
    const url = new URL(href)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export interface WriterToolbarProps {
  editor: Editor
  apple: boolean
  /** "Imagem": opens the image dialog (to insert one, or describe the one selected). */
  onImage: (editing: boolean) => void
  /** Tools the app adds (an activity), drawn after the insert group. */
  tools?: (controls: WriterControls) => ReactNode
  insertBlock: (language: string, source: string) => void
}

/**
 * The writer's fixed toolbar (ARIA toolbar): one tab stop, ←/→ move between its controls,
 * Home/End to the ends, Escape back to the text. Every control acts on the text's selection, which
 * stays in the editor. As the bar narrows, the least used tools fold into "Mais".
 */
export function WriterToolbar({ editor, apple, onImage, tools, insertBlock }: WriterToolbarProps) {
  const root = useRef<HTMLDivElement>(null)
  const width = useWidth(root)
  const compact = width > 0 && width < COMPACT_WIDTH
  const [editingLink, setEditingLink] = useState(false)
  const [address, setAddress] = useState('')
  const [linkError, setLinkError] = useState(false)
  const inputId = useId()
  const errorId = useId()
  // The control that holds the bar's tab stop, by its data-tool name.
  const current = useRef<string | null>(null)

  const state = useEditorState({
    editor,
    selector: ({ editor: now }) => {
      const selection = now.state.selection
      const image =
        selection instanceof NodeSelection &&
        selection.node.type.name === 'wikiLink' &&
        selection.node.attrs['embed'] === true
      return {
        size: selectionSize(now),
        bold: now.isActive('bold'),
        italic: now.isActive('italic'),
        strike: now.isActive('strike'),
        code: now.isActive('code'),
        quote: now.isActive('blockquote'),
        bullets: now.isActive('bulletList'),
        numbers: now.isActive('orderedList'),
        codeBlock: now.isActive('codeBlock'),
        table: now.isActive('table'),
        link: now.isActive('link'),
        href: now.getAttributes('link')['href'] as string | undefined,
        image,
        canUndo: now.can().undo(),
        canRedo: now.can().redo(),
      }
    },
  })

  const chain = () => editor.chain().focus()
  const toolList: Tool[] = [
    {
      id: 'bold',
      label: text.bold,
      shortcut: shortcutLabel('Mod+B', apple),
      icon: <Bold />,
      active: state.bold,
      fold: 0,
      group: true,
      run: () => chain().toggleBold().run(),
    },
    {
      id: 'italic',
      label: text.italic,
      shortcut: shortcutLabel('Mod+I', apple),
      icon: <Italic />,
      active: state.italic,
      fold: 0,
      run: () => chain().toggleItalic().run(),
    },
    {
      id: 'strike',
      label: text.strike,
      shortcut: shortcutLabel('Mod+Shift+S', apple),
      icon: <Strikethrough />,
      active: state.strike,
      fold: 3,
      run: () => chain().toggleStrike().run(),
    },
    {
      id: 'code',
      label: text.code,
      shortcut: shortcutLabel('Mod+E', apple),
      icon: <Code />,
      active: state.code,
      fold: 1,
      run: () => chain().toggleCode().run(),
    },
    {
      id: 'bullets',
      label: text.bullets,
      icon: <List />,
      active: state.bullets,
      fold: 1,
      group: true,
      run: () => chain().toggleBulletList().run(),
    },
    {
      id: 'numbers',
      label: text.numbers,
      icon: <ListOrdered />,
      active: state.numbers,
      fold: 2,
      run: () => chain().toggleOrderedList().run(),
    },
    {
      id: 'quote',
      label: text.quote,
      icon: <Quote />,
      active: state.quote,
      fold: 3,
      run: () => chain().toggleBlockquote().run(),
    },
    {
      id: 'link',
      label: text.link,
      icon: <Link2 />,
      active: state.link,
      fold: 0,
      group: true,
      run: () => {
        setAddress(state.href ?? '')
        setLinkError(false)
        setEditingLink(true)
      },
    },
    {
      id: 'image',
      label: state.image ? text.editImage : text.image,
      icon: <Image />,
      active: state.image ? true : undefined,
      fold: 0,
      run: () => {
        onImage(state.image)
      },
    },
    {
      id: 'codeBlock',
      label: text.codeBlock,
      icon: <SquareCode />,
      active: state.codeBlock,
      fold: 2,
      run: () => chain().toggleCodeBlock().run(),
    },
    {
      id: 'table',
      label: text.table,
      icon: <Table />,
      disabled: state.table,
      fold: 3,
      run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      id: 'divider',
      label: text.divider,
      icon: <Minus />,
      fold: 3,
      run: () => chain().setHorizontalRule().run(),
    },
    {
      id: 'undo',
      label: text.undo,
      shortcut: shortcutLabel('Mod+Z', apple),
      icon: <Undo2 />,
      disabled: !state.canUndo,
      fold: 3,
      group: true,
      run: () => chain().undo().run(),
    },
    {
      id: 'redo',
      label: text.redo,
      shortcut: shortcutLabel(apple ? 'Mod+Shift+Z' : 'Mod+Y', apple),
      icon: <Redo2 />,
      disabled: !state.canRedo,
      fold: 3,
      run: () => chain().redo().run(),
    },
  ]
  const level = foldLevel(toolList, width, compact, tools !== undefined)
  const folded = (tool: Tool) => tool.fold !== 0 && tool.fold >= level
  const shown = toolList.filter((tool) => !folded(tool))
  const hidden = toolList.filter(folded)

  // One tab stop: the control last used (or the first); every other one is out of the Tab order.
  useLayoutEffect(() => {
    const bar = root.current
    if (bar === null) return
    const controls = Array.from(bar.querySelectorAll<HTMLElement>('[data-tool]'))
    const usable = controls.filter((control) => !(control as HTMLButtonElement).disabled)
    const stop =
      usable.find((control) => control.dataset['tool'] === current.current) ?? usable[0] ?? null
    for (const control of controls) control.tabIndex = control === stop ? 0 : -1
  })

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A menu opened from the bar handles its own keys (Escape closes it, back to its button).
    if (event.target instanceof Element && event.target.closest('[role="menu"]') !== null) return
    if (event.target instanceof HTMLInputElement) return
    if (event.key === 'Escape') {
      event.preventDefault()
      focusText(editor)
      return
    }
    const controls = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[data-tool]'),
    ).filter((control) => !(control as HTMLButtonElement).disabled)
    const at = controls.indexOf(event.target as HTMLElement)
    if (at === -1) return
    let next: number | null = null
    if (event.key === 'ArrowRight') next = (at + 1) % controls.length
    else if (event.key === 'ArrowLeft') next = (at - 1 + controls.length) % controls.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = controls.length - 1
    if (next === null) return
    event.preventDefault()
    const target = controls[next]
    if (target === undefined) return
    current.current = target.dataset['tool'] ?? null
    for (const control of controls) control.tabIndex = control === target ? 0 : -1
    target.focus()
  }

  const applyLink = () => {
    if (!isLinkAddress(address)) {
      setLinkError(true)
      return
    }
    const href = address.trim()
    const { empty } = editor.state.selection
    if (empty && !state.link && href !== '') {
      // Nothing selected: the address itself becomes the linked text.
      chain()
        .insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] })
        .run()
    } else {
      setLinkAddress(editor, href)
    }
    setEditingLink(false)
  }

  if (editingLink) {
    return (
      <div
        ref={root}
        role="toolbar"
        aria-label={text.toolbar}
        aria-orientation="horizontal"
        className="note-writer-toolbar"
        data-mode="link"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            setEditingLink(false)
            focusText(editor)
          }
        }}
      >
        <label className="note-writer-link-label" htmlFor={inputId}>
          {text.linkAddress}
        </label>
        <input
          id={inputId}
          className="note-link-input note-writer-link-input"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder={text.linkPlaceholder}
          value={address}
          autoFocus
          aria-invalid={linkError ? true : undefined}
          aria-describedby={linkError ? errorId : undefined}
          onChange={(event) => {
            setAddress(event.currentTarget.value)
            setLinkError(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              applyLink()
            }
          }}
        />
        <button
          type="button"
          className="note-tool"
          data-tool="link-apply"
          aria-label={text.linkApply}
          title={text.linkApply}
          onClick={applyLink}
        >
          <Check aria-hidden="true" />
        </button>
        {state.link ? (
          <button
            type="button"
            className="note-tool"
            data-tool="link-remove"
            aria-label={text.linkRemove}
            title={text.linkRemove}
            onClick={() => {
              chain().extendMarkRange('link').unsetLink().run()
              setEditingLink(false)
            }}
          >
            <Link2Off aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          className="note-tool"
          data-tool="link-cancel"
          aria-label={text.linkCancel}
          title={text.linkCancel}
          onClick={() => {
            setEditingLink(false)
            focusText(editor)
          }}
        >
          <X aria-hidden="true" />
        </button>
        {linkError ? (
          <p id={errorId} className="note-writer-link-error" role="alert">
            {text.linkInvalid}
          </p>
        ) : null}
      </div>
    )
  }

  const sizeName = state.size === null ? text.levelMixed : text.levels[state.size]
  const controls: WriterControls = {
    insertBlock,
    focusText: () => {
      focusText(editor)
    },
    compact,
    toolProps: { 'data-tool': 'app-tool' },
  }

  return (
    <div
      ref={root}
      role="toolbar"
      aria-label={text.toolbar}
      aria-orientation="horizontal"
      className="note-writer-toolbar"
      data-compact={compact ? '' : undefined}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const name = (event.target as HTMLElement).dataset['tool']
        if (name !== undefined) current.current = name
      }}
      onMouseDown={(event) => {
        // The buttons act on the selection: it stays in the editor.
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
      }}
    >
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            className="note-tool note-tool-menu note-writer-level"
            data-tool="level"
            aria-label={text.level(sizeName)}
            title={text.level(sizeName)}
          >
            {compact ? (
              state.size === null ? (
                <Heading aria-hidden="true" />
              ) : (
                SIZE_ICONS[state.size]
              )
            ) : (
              <span className="note-tool-value">{sizeName}</span>
            )}
            <ChevronDown className="note-tool-chevron" aria-hidden="true" />
          </button>
        </MenuTrigger>
        <MenuContent
          align="start"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            focusText(editor)
          }}
        >
          <MenuRadioGroup<BlockSize | ''>
            value={state.size ?? ''}
            values={BLOCK_SIZES}
            onValueChange={(size) => {
              if (size !== '') setBlockSize(editor, size)
            }}
          >
            {BLOCK_SIZES.map((size) => (
              <MenuRadioItem key={size} value={size}>
                <span className="note-size-option" data-size={size}>
                  {text.levels[size]}
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      {shown.map((tool) => (
        <ToolControl key={tool.id} tool={tool} />
      ))}
      {tools === undefined ? null : (
        <>
          <span className="note-toolbar-divider" aria-hidden="true" />
          {tools(controls)}
        </>
      )}
      {hidden.length === 0 ? null : (
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              className="note-tool"
              data-tool="more"
              aria-label={text.more}
              title={text.more}
            >
              <Ellipsis aria-hidden="true" />
            </button>
          </MenuTrigger>
          <MenuContent
            align="end"
            onCloseAutoFocus={(event) => {
              // The folded tools act on the text: the keyboard goes back there, caret in place.
              event.preventDefault()
              focusText(editor)
            }}
          >
            {hidden.map((tool) => (
              <MenuItem
                key={tool.id}
                icon={tool.icon}
                disabled={tool.disabled === true}
                onSelect={() => {
                  tool.run()
                }}
              >
                {tool.label}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      )}
    </div>
  )
}

function ToolControl({ tool }: { tool: Tool }) {
  return (
    <>
      {tool.group === true ? <span className="note-toolbar-divider" aria-hidden="true" /> : null}
      <button
        type="button"
        className="note-tool"
        data-tool={tool.id}
        aria-label={tool.label}
        title={tool.shortcut === undefined ? tool.label : `${tool.label} (${tool.shortcut})`}
        aria-pressed={tool.active}
        disabled={tool.disabled}
        onClick={tool.run}
      >
        {tool.icon}
      </button>
    </>
  )
}
